"""Operations for batch counters."""

from collections.abc import Iterable


def total(counts: Iterable[int], *, limit: int = 10_000) -> int:
    if limit < 1:
        raise ValueError("limit must be positive")
    result = 0
    for index, value in enumerate(counts):
        if index >= limit:
            raise ValueError("batch too large")
        if type(value) is not int or value < 0:
            raise ValueError("expected a nonnegative integer")
        result += value
    return result
