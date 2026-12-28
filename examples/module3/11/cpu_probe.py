from collections import Counter
from cProfile import Profile
from pstats import SortKey, Stats
from time import perf_counter_ns, process_time_ns, sleep

def normalize(value: str) -> str:
    return value.strip().casefold()

def aggregate(rows: list[str]) -> Counter[str]:
    return Counter(normalize(row) for row in rows)

def workload(rows: list[str]) -> Counter[str]:
    sleep(0.020)  # controlled waiting interval
    return aggregate(rows)

if __name__ == "__main__":
    rows = [" East ", "WEST", "east", " North"] * 40_000
    expected = Counter(east=80_000, west=40_000, north=40_000)
    wall, cpu = perf_counter_ns(), process_time_ns()
    actual = workload(rows)
    elapsed = (perf_counter_ns() - wall) / 1e6
    used = (process_time_ns() - cpu) / 1e6
    assert actual == expected
    print(f"wall={elapsed:.2f}ms cpu={used:.2f}ms")
    profile = Profile()
    measured = profile.runcall(workload, rows)
    assert measured == actual
    stats = Stats(profile).strip_dirs()
    stats.sort_stats(SortKey.CUMULATIVE).print_stats(6)
    stats.sort_stats(SortKey.TIME).print_stats(6)
