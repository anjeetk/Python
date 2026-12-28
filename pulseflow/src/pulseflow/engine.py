import asyncio
from collections import Counter
from collections.abc import AsyncIterable
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass

from pydantic import ValidationError

from .model import MAX_LINE, Event, Record, energy
from .resilience import CircuitOpen, Delivery, Policy, Temporary
from .storage import Store
from .telemetry import emit, trace_id


@dataclass(frozen=True, slots=True)
class Config:
    workers: int = 4
    capacity: int = 64
    concurrency: int = 2

    def __post_init__(self) -> None:
        if not 1 <= self.concurrency <= self.workers <= 256:
            raise ValueError("require 1 <= concurrency <= workers <= 256")
        if not 1 <= self.capacity <= 100_000:
            raise ValueError("invalid queue capacity")


class Pipeline:
    """A single-run pipeline. The caller owns any supplied CPU executor."""

    def __init__(
        self,
        store: Store,
        config: Config = Config(),
        policy: Policy = Policy(),
        cpu: ProcessPoolExecutor | None = None,
    ):
        self.store = store
        self.config = config
        self.cpu = cpu
        self.delivery = Delivery(config.concurrency, policy)
        self.queue: asyncio.Queue[Record | None] = asyncio.Queue(config.capacity)
        self.counts: Counter[str] = Counter()
        self.peak = 0
        self.started = False

    async def process(self, record: Record) -> str:
        try:
            event = Event.model_validate_json(record.raw, strict=True)
        except ValidationError:
            return await self.store.reject(record, "invalid")
        if self.cpu is None:
            score = energy(event.samples)
        else:
            score = await asyncio.get_running_loop().run_in_executor(
                self.cpu, energy, event.samples
            )
        try:
            return await self.delivery.send(lambda: self.store.write(record, event, score))
        except CircuitOpen:
            return await self.store.reject(record, "circuit_open")
        except Temporary:
            return await self.store.reject(record, "exhausted")

    async def worker(self) -> None:
        while True:
            item = await self.queue.get()
            try:
                if item is None:
                    return
                token = trace_id.set(item.key)
                try:
                    status = await self.process(item)
                    self.counts[status] += 1
                    emit("record.outcome", status=status)
                except asyncio.CancelledError:
                    current = asyncio.current_task()
                    if current is not None and current.cancelling() == 0:
                        raise RuntimeError("dependency cancelled independently") from None
                    raise
                finally:
                    trace_id.reset(token)
            finally:
                self.queue.task_done()

    async def run(
        self, records: AsyncIterable[Record], stop: asyncio.Event
    ) -> dict[str, int]:
        if self.started:
            raise RuntimeError("create a new pipeline for each run")
        self.started = True
        async with asyncio.TaskGroup() as group:
            for i in range(self.config.workers):
                group.create_task(self.worker(), name=f"worker-{i}")
            async for record in records:
                if stop.is_set():
                    break
                if len(record.raw) > MAX_LINE:
                    raise ValueError("oversized record")
                await self.queue.put(record)
                self.counts["admitted"] += 1
                self.peak = max(self.peak, self.queue.qsize())
            await self.queue.join()
            for _ in range(self.config.workers):
                await self.queue.put(None)
        return dict(self.counts, retries=self.delivery.retries, peak_queue=self.peak)
