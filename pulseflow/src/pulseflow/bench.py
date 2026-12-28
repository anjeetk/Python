import argparse
import asyncio
import json
import statistics
import tempfile
import time
import tracemalloc
from collections import deque
from collections.abc import AsyncIterator
from pathlib import Path

from .engine import Config, Pipeline
from .model import Record
from .storage import SQLiteStore


async def source(n: int, width: int) -> AsyncIterator[Record]:
    values = ",".join(["12"] * width)
    for index in range(n):
        body = f'{{"event_id":"b{index}","samples":[{values}]}}'
        yield Record(f"bench:{index}", body.encode())


async def watch(lags: deque[float], done: asyncio.Event) -> None:
    loop = asyncio.get_running_loop()
    due = loop.time() + 0.01
    while not done.is_set():
        await asyncio.sleep(max(0.0, due - loop.time()))
        now = loop.time()
        lags.append(max(0.0, now - due) * 1000)
        due = max(due + 0.01, now)


async def trial(path: Path, args: argparse.Namespace) -> None:
    store = SQLiteStore(path)
    store.initialize()
    pipeline = Pipeline(store, Config(args.workers, args.capacity, args.concurrency))
    done = asyncio.Event()
    lags: deque[float] = deque(maxlen=10_000)
    sampler = asyncio.create_task(watch(lags, done))
    await asyncio.sleep(0)
    if args.trace:
        tracemalloc.start(5)
    try:
        start = time.perf_counter()
        stats = await pipeline.run(source(args.count, args.width), asyncio.Event())
        elapsed = time.perf_counter() - start
        peak = tracemalloc.get_traced_memory()[1] if args.trace else None
    finally:
        if args.trace:
            tracemalloc.stop()
        done.set()
        await sampler
    if stats.get("stored") != args.count:
        raise RuntimeError(f"incomplete benchmark: {stats}")
    p95 = statistics.quantiles(lags, n=100, method="inclusive")[94] if len(lags) >= 20 else None
    print(json.dumps({
        **stats, "seconds": elapsed, "rows_per_s": args.count / elapsed,
        "peak_traced_bytes": peak, "lag_samples": len(lags),
        "lag_p95_ms": p95, "lag_max_ms": max(lags, default=0.0),
    }, sort_keys=True))


def main() -> None:
    parser = argparse.ArgumentParser(description="Profile synthetic events in a fresh SQLite file")
    parser.add_argument("--count", type=int, default=1000)
    parser.add_argument("--width", type=int, default=32)
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--concurrency", type=int, default=2)
    parser.add_argument("--capacity", type=int, default=64)
    parser.add_argument("--trace", action="store_true")
    args = parser.parse_args()
    if args.count < 1 or not 1 <= args.width <= 4096:
        parser.error("expected count > 0 and 1 <= width <= 4096")
    with tempfile.TemporaryDirectory() as directory:
        asyncio.run(trial(Path(directory) / "bench.sqlite3", args))


if __name__ == "__main__":
    main()
