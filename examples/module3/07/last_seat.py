from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Lock

def exercise(protected: bool) -> tuple[int, int]:
    remaining = 1
    both = Barrier(2, timeout=5)
    lock = Lock()

    def reserve() -> bool:
        nonlocal remaining
        if protected:
            both.wait()
            with lock:
                if remaining <= 0:
                    return False
                remaining -= 1
                return True
        observed = remaining
        both.wait()  # both callers have observed the last seat
        if observed <= 0:
            return False
        remaining = observed - 1
        return True

    with ThreadPoolExecutor(2) as pool:
        futures = [pool.submit(reserve) for _ in range(2)]
        accepted = sum(job.result(timeout=8) for job in futures)
    return accepted, remaining

broken = exercise(False)
fixed = exercise(True)
assert broken == (2, 0) and fixed == (1, 0)
print("accepted, left", broken, fixed)
