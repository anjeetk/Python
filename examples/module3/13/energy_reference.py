from collections.abc import Iterable
from math import fsum, isfinite

def energy(values: Iterable[float], cap: float) -> float:
    if not isfinite(cap) or cap <= 0:
        raise ValueError("invalid cap")

    def terms() -> Iterable[float]:
        for value in values:
            if not isfinite(value):
                raise ValueError("invalid sample")
            amplitude = min(abs(value), cap)
            yield amplitude * amplitude

    return fsum(terms())

if __name__ == "__main__":
    assert energy([], 2.0) == 0.0
    assert energy([-3.0, 1.0, 4.0], 2.0) == 9.0
    try:
        energy([float("nan")], 2.0)
    except ValueError:
        print("nonfinite value rejected")
    else:
        raise AssertionError("invalid sample accepted")
