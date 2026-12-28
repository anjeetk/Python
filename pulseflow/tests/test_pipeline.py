import asyncio
import sqlite3
import tempfile
import unittest
from collections.abc import AsyncIterator
from contextlib import closing
from pathlib import Path

from pulseflow.engine import Config, Pipeline
from pulseflow.model import MAX_LINE, Event, Record, read_jsonl
from pulseflow.resilience import Breaker, CircuitOpen, Delivery, Policy, Temporary
from pulseflow.storage import SQLiteStore
from pulseflow.telemetry import trace_id

GOOD = b'{"event_id":"station","samples":[-3,4]}'
FAST = Policy(attempts=2, base=0.001, cap=0.002, threshold=5)


async def stream(*items: bytes) -> AsyncIterator[Record]:
    for index, raw in enumerate(items):
        yield Record(f"r-{index}", raw)


class FaultStore(SQLiteStore):
    """Inject failures at opposite sides of a real SQLite commit."""

    mode = "ready"
    calls = 0

    async def write(self, record: Record, event: Event, score: int) -> str:
        self.calls += 1
        if self.mode == "offline":
            raise Temporary
        if self.mode == "fatal":
            raise OSError("disk unavailable")
        status = await super().write(record, event, score)
        if self.mode == "ack_lost":
            raise TimeoutError
        return status


class PipelineTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.store = FaultStore(self.root / "test.db")
        self.store.initialize()

    def rows(self, query: str) -> list[tuple[object, ...]]:
        with closing(sqlite3.connect(self.store.path)) as db:
            return db.execute(query).fetchall()

    async def ingest(self, *items: bytes) -> dict[str, int]:
        pipeline = Pipeline(self.store, Config(2, 1, 1), FAST)
        async with asyncio.timeout(5):
            return await pipeline.run(stream(*items), asyncio.Event())

    async def test_schema_and_duplicate(self) -> None:
        result = await self.ingest(GOOD, GOOD, b'{"event_id":"x","samples":["2"]}', b"x")
        self.assertEqual(result["invalid"], 2)
        self.assertEqual(result["duplicate"], 1)
        self.assertEqual(self.rows("SELECT energy FROM events"), [(25,)])
        self.assertEqual(self.rows("SELECT count(*) FROM dlq"), [(2,)])
        self.assertEqual(self.store.calls, 2)

    async def test_conflict_never_overwrites(self) -> None:
        await self.ingest(GOOD)
        result = await self.ingest(GOOD, GOOD.replace(b"4", b"7"))
        self.assertEqual(result["conflicting_id"], 1)
        self.assertEqual(self.rows("SELECT energy FROM events"), [(25,)])

    async def test_post_commit_timeout_cannot_demote_success(self) -> None:
        self.store.mode = "ack_lost"
        result = await self.ingest(GOOD)
        self.assertEqual(result["retries"], 1)
        self.assertEqual(result["duplicate"], 1)
        self.assertEqual(self.rows("SELECT count(*) FROM events"), [(1,)])
        self.assertEqual(self.rows("SELECT count(*) FROM dlq"), [(0,)])

    async def test_replay_clears_transient_dlq(self) -> None:
        self.store.mode = "offline"
        result = await self.ingest(GOOD)
        self.assertEqual(result["exhausted"], 1)
        self.assertEqual(self.rows("SELECT reason FROM dlq"), [("exhausted",)])
        self.store.mode = "ready"
        await self.ingest(GOOD)
        self.assertEqual(self.rows("SELECT count(*) FROM dlq"), [(0,)])

    async def test_fatal_worker_interrupts_full_queue(self) -> None:
        self.store.mode = "fatal"
        with self.assertRaises(ExceptionGroup) as caught:
            await self.ingest(*([GOOD] * 40))
        self.assertIsNotNone(caught.exception.subgroup(OSError))
        self.assertEqual(self.rows("SELECT count(*) FROM outcomes"), [(0,)])

    async def test_dlq_failure_is_fatal(self) -> None:
        with closing(self.store.connect()) as db:
            db.execute("DROP TABLE outcomes")
        with self.assertRaises(ExceptionGroup) as caught:
            await self.ingest(b"broken")
        self.assertIsNotNone(caught.exception.subgroup(sqlite3.OperationalError))

    async def test_oversize_input_is_not_split(self) -> None:
        path = self.root / "oversized"
        path.write_bytes(b"x" * (MAX_LINE + 1))
        with self.assertRaises(ValueError):
            await anext(read_jsonl(path, asyncio.Event()))

    async def test_backpressure_and_stop(self) -> None:
        entered, release, stop = asyncio.Event(), asyncio.Event(), asyncio.Event()
        seen: list[str] = []
        produced: list[int] = []

        class Slow(FaultStore):
            async def write(self, record: Record, event: Event, score: int) -> str:
                seen.append(trace_id.get())
                entered.set()
                await release.wait()
                return await super().write(record, event, score)

        async def many() -> AsyncIterator[Record]:
            for i in range(100):
                produced.append(i)
                yield Record(str(i), GOOD)

        pipe = Pipeline(Slow(self.store.path), Config(1, 1, 1))
        async with asyncio.timeout(5):
            task = asyncio.create_task(pipe.run(many(), stop))
            await entered.wait()
            while len(produced) < 3:
                await asyncio.sleep(0)
            self.assertEqual(len(produced), 3)  # worker + queue + blocked producer
            stop.set()
            release.set()
            stats = await task
        self.assertEqual(stats["admitted"], 3)
        self.assertEqual(stats["peak_queue"], 1)
        self.assertEqual(seen, ["0", "1", "2"])
        self.assertEqual(trace_id.get(), "-")

    async def test_breaker_routes_without_more_calls(self) -> None:
        self.store.mode = "offline"
        pipe = Pipeline(self.store, Config(1, 2, 1), Policy(threshold=1, cooldown=60))
        stats = await pipe.run(stream(GOOD, GOOD), asyncio.Event())
        self.assertEqual(stats["circuit_open"], 2)
        self.assertEqual(self.store.calls, 1)

    async def test_cancelled_probe_reopens(self) -> None:
        now = [0.0]
        delivery = Delivery(1, Policy(threshold=1, cooldown=1))
        delivery.breaker = Breaker(delivery.policy, lambda: now[0])
        breaker = delivery.breaker
        breaker.finish(breaker.admit(), False)
        now[0] = 2.0
        entered = asyncio.Event()

        async def hang() -> str:
            entered.set()
            await asyncio.Event().wait()
            raise AssertionError

        async with asyncio.timeout(3):
            job = asyncio.create_task(delivery.send(hang))
            await entered.wait()
            job.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await job
        self.assertEqual(breaker.state, "open")

    async def test_single_probe_and_late_success(self) -> None:
        now = [0.0]
        breaker = Breaker(Policy(threshold=1, cooldown=1), lambda: now[0])
        older, failure = breaker.admit(), breaker.admit()
        breaker.finish(failure, False)
        breaker.finish(older, True)
        with self.assertRaises(CircuitOpen):
            breaker.admit()
        now[0] = 1.0
        ticket = breaker.admit()
        with self.assertRaises(CircuitOpen):
            breaker.admit()
        breaker.finish(ticket, True)
        self.assertEqual(breaker.state, "closed")

    async def test_backoff_outside_permit(self) -> None:
        delays: list[float] = []

        async def pause(delay: float) -> None:
            self.assertFalse(sender.slots.locked())
            delays.append(delay)

        async def unavailable() -> str:
            raise Temporary

        sender = Delivery(1, Policy(attempts=4, base=0.1, cap=0.15),
                          sleep=pause, jitter=lambda low, high: high)
        with self.assertRaises(Temporary):
            await sender.send(unavailable)
        self.assertEqual(delays, [0.1, 0.15, 0.15])
