from concurrent.futures import ProcessPoolExecutor
from multiprocessing import get_context
from multiprocessing.shared_memory import SharedMemory

def subtotal(name: str, start: int, stop: int) -> int:
    region = SharedMemory(name=name)
    try:
        with region.buf[start:stop] as view:
            return sum(view)
    finally:
        region.close()

def main() -> None:
    data = bytes(range(256)) * 4096
    region = SharedMemory(create=True, size=len(data))
    try:
        region.buf[:len(data)] = data
        mid = len(data) // 2
        with ProcessPoolExecutor(max_workers=2,
                                 mp_context=get_context("spawn")) as pool:
            jobs = [pool.submit(subtotal, region.name, lo, hi)
                    for lo, hi in ((0, mid), (mid, len(data)))]
            total = sum(job.result(timeout=20) for job in jobs)
        assert total == sum(data)
        print(len(data), total)
    finally:
        try:
            region.close()
        finally:
            region.unlink()

if __name__ == "__main__":
    main()
