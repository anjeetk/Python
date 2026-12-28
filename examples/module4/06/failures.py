from collections.abc import Iterable

class BatchError(Exception):
    def __init__(self, record_id: int) -> None:
        self.record_id = record_id
        super().__init__(f"record {record_id}")

class Rejected(BatchError):
    pass

class RetryableRead(BatchError):
    pass

def decode(record_id: int, payload: bytes | None) -> int:
    if payload is None:
        raise RetryableRead(record_id)
    try:
        count = int(payload)
        if count < 0:
            raise ValueError("negative count")
        return count
    except ValueError as cause:
        raise Rejected(record_id) from cause

def inspect_batch(rows: Iterable[tuple[int, bytes | None]]) -> int:
    failures: list[BatchError] = []
    total = 0
    for key, value in rows:
        try:
            total += decode(key, value)
        except BatchError as failure:
            failures.append(failure)
    if failures:
        raise ExceptionGroup("batch incomplete", failures)
    return total

def ids(group: BaseExceptionGroup[BaseException]) -> list[int]:
    result: list[int] = []
    for failure in group.exceptions:
        if isinstance(failure, BaseExceptionGroup):
            result.extend(ids(failure))
        elif isinstance(failure, BatchError):
            result.append(failure.record_id)
    return result

invalid: list[int] = []
retry: list[int] = []
try:
    inspect_batch([(10, b"15"), (11, b"-1"), (12, None)])
except* Rejected as bad:
    invalid.extend(ids(bad))
except* RetryableRead as transient:
    retry.extend(ids(transient))
assert invalid == [11] and retry == [12]
assert inspect_batch([(10, b"15")]) == 15
print(invalid, retry)
