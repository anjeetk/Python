from math import isclose
from time import perf_counter
from collections.abc import Callable
import numpy as np
from numpy.typing import NDArray
from numba import njit
from energy_reference import energy as reference
from energy_ext import energy as compiled

type Samples = NDArray[np.float64]

@njit(nogil=True, cache=True)
def jit_energy(values: Samples, cap: float) -> float:
    if not np.isfinite(cap) or cap <= 0:
        raise ValueError("invalid cap")
    total = 0.0
    for i in range(values.size):
        v = abs(values[i])
        if not np.isfinite(v):
            raise ValueError("invalid sample")
        if v > cap:
            v = cap
        total += v * v
    return total

def check(kernel: Callable[[Samples, float], float], values: Samples) -> None:
    expected = reference(values, 2.0)
    start = perf_counter()
    actual = kernel(values, 2.0)
    first = perf_counter() - start
    assert isclose(actual, expected, rel_tol=1e-10, abs_tol=1e-12)
    assert kernel(values[:0], 2.0) == 0.0
    try:
        kernel(np.array([np.nan]), 2.0)
    except ValueError:
        pass
    else:
        raise AssertionError("NaN accepted")
    start = perf_counter()
    for _ in range(20):
        kernel(values, 2.0)
    print("first s", first, "warm mean s", (perf_counter() - start) / 20)

if __name__ == "__main__":
    x = np.ascontiguousarray(np.random.default_rng(4).normal(size=100_000))
    for fn in (compiled, jit_energy):
        check(fn, x)
