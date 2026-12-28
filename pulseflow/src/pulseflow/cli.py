import argparse
import asyncio
import json
import math
import signal
import sqlite3
from collections.abc import Iterator
from concurrent.futures import ProcessPoolExecutor
from contextlib import contextmanager, nullcontext
from multiprocessing import get_context
from pathlib import Path
from types import FrameType

from .engine import Config, Pipeline
from .model import read_jsonl
from .storage import SQLiteStore
from .telemetry import configure, emit


@contextmanager
def signals(stop: asyncio.Event) -> Iterator[None]:
    loop = asyncio.get_running_loop()

    def request_stop(signum: int, frame: FrameType | None) -> None:
        loop.call_soon_threadsafe(stop.set)

    previous = {sig: signal.getsignal(sig) for sig in (signal.SIGINT, signal.SIGTERM)}
    try:
        for sig in previous:
            signal.signal(sig, request_stop)
        yield
    finally:
        for sig, handler in previous.items():
            signal.signal(sig, handler if handler is not None else signal.SIG_DFL)


async def supervise(
    pipeline: Pipeline, source: Path, stop: asyncio.Event, grace: float
) -> dict[str, int]:
    job = asyncio.create_task(pipeline.run(read_jsonl(source, stop), stop))
    requested = asyncio.create_task(stop.wait())
    try:
        done, _ = await asyncio.wait({job, requested}, return_when=asyncio.FIRST_COMPLETED)
        if requested in done:
            emit("shutdown.drain", warning=True, seconds=grace)
            async with asyncio.timeout(grace):
                return await job
        return await job
    finally:
        for task in (requested, job):
            if not task.done():
                task.cancel()
        await asyncio.gather(requested, job, return_exceptions=True)


async def execute(args: argparse.Namespace, cpu: ProcessPoolExecutor | None) -> int:
    stop = asyncio.Event()
    config = Config(args.workers, args.capacity, args.concurrency)
    store = SQLiteStore(args.db)
    pipeline = Pipeline(store, config, cpu=cpu)
    with signals(stop):
        await asyncio.to_thread(store.initialize)
        emit("pipeline.ready")
        stats = await supervise(pipeline, args.source, stop, args.grace)
    print(json.dumps({**stats, "stopped": stop.is_set()}, sort_keys=True))
    if stop.is_set():
        return 130
    if any(stats.get(k, 0) for k in ("invalid", "conflicting_id", "exhausted", "circuit_open")):
        return 2
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Ingest an immutable JSONL file")
    parser.add_argument("source", type=Path)
    parser.add_argument("--db", type=Path, default=Path("pulseflow.sqlite3"))
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--capacity", type=int, default=64)
    parser.add_argument("--concurrency", type=int, default=2)
    parser.add_argument("--processes", type=int, default=0)
    parser.add_argument("--grace", type=float, default=15.0)
    parser.add_argument("--verbose", action="store_true")
    args = parser.parse_args()
    if not math.isfinite(args.grace) or args.grace <= 0 or not 0 <= args.processes <= 32:
        parser.error("invalid grace period or process count")
    if not args.source.is_file() or args.source.resolve() == args.db.resolve():
        parser.error("provide a regular source file separate from the database")
    configure(args.verbose)
    with (
        ProcessPoolExecutor(args.processes, mp_context=get_context("spawn"))
        if args.processes
        else nullcontext()
    ) as cpu:
        try:
            return asyncio.run(execute(args, cpu))
        except (ExceptionGroup, OSError, sqlite3.Error, ValueError) as exc:
            emit("pipeline.failed", warning=True, kind=type(exc).__name__)
            return 1


if __name__ == "__main__":
    raise SystemExit(main())
