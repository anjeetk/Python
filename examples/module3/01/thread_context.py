from concurrent.futures import Future, ThreadPoolExecutor
from contextvars import ContextVar, copy_context
from threading import local
from time import sleep

trace = ContextVar[str]("trace", default="unbound")
worker = local()

def read_partition(key: str) -> tuple[str, str, int]:
    worker.calls = getattr(worker, "calls", 0) + 1
    sleep(0.002)  # stand-in for a blocking storage read
    return trace.get(), key, worker.calls

def submit(pool: ThreadPoolExecutor, key: str,
           request_id: str) -> Future[tuple[str, str, int]]:
    token = trace.set(request_id)
    try:
        return pool.submit(copy_context().run, read_partition, key)
    finally:
        trace.reset(token)

with ThreadPoolExecutor(max_workers=1, thread_name_prefix="storage") as pool:
    jobs = [submit(pool, "invoices", name) for name in ("r1", "r2")]
    rows = [job.result(timeout=5) for job in jobs]
    assert pool.submit(trace.get).result(timeout=5) == "unbound"
assert rows == [("r1", "invoices", 1), ("r2", "invoices", 2)]
assert trace.get() == "unbound"
print(rows)
