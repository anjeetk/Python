from collections.abc import Callable, Iterable, Iterator
from concurrent.futures import Executor, FIRST_COMPLETED, Future
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor, wait
from contextlib import closing
from multiprocessing import get_context

def window[T, R](pool: Executor, fn: Callable[[T], R],
                 items: Iterable[T], limit: int) -> Iterator[R]:
    if limit < 1:
        raise ValueError("empty admission window")
    source = iter(items)
    pending: set[Future[R]] = set()
    try:
        while True:
            while len(pending) < limit:
                try:
                    item = next(source)
                except StopIteration:
                    break
                pending.add(pool.submit(fn, item))
            if not pending:
                return
            ready, _ = wait(pending, return_when=FIRST_COMPLETED)
            for job in ready:
                pending.remove(job)
                yield job.result()
    finally:
        for job in pending:
            job.cancel()

def count_flags(mask: int) -> int:
    if mask < 0:
        raise ValueError("invalid mask")
    return mask.bit_count()

def verify(pool: Executor) -> None:
    results = window(pool, count_flags, range(100), 6)
    assert sum(results) == sum(i.bit_count() for i in range(100))
    try:
        with closing(window(pool, count_flags, [1, -1, 7], 2)) as stream:
            list(stream)
    except ValueError as failure:
        print(type(pool).__name__, failure)
    else:
        raise AssertionError("worker failure was lost")

if __name__ == "__main__":
    with ThreadPoolExecutor(2) as threads:
        verify(threads)
    with ProcessPoolExecutor(2, mp_context=get_context("spawn")) as processes:
        verify(processes)
