from collections.abc import Iterator
from contextlib import contextmanager
from threading import Condition

class ByteBudget:
    def __init__(self, capacity: int) -> None:
        if capacity <= 0:
            raise ValueError("invalid capacity")
        self.capacity = capacity
        self.free = capacity
        self.changed = Condition()

    @contextmanager
    def hold(self, size: int, timeout: float) -> Iterator[None]:
        if not 0 < size <= self.capacity:
            raise ValueError("invalid size")
        with self.changed:
            if not self.changed.wait_for(lambda: self.free >= size, timeout):
                raise TimeoutError("admission deadline")
            self.free -= size
        try:
            yield
        finally:
            with self.changed:
                self.free += size
                self.changed.notify_all()

budget = ByteBudget(1024)
with budget.hold(800, 1):
    try:
        with budget.hold(300, 0):
            raise AssertionError("overcommitted")
    except TimeoutError:
        assert budget.free == 224
with budget.hold(1024, 1):
    assert budget.free == 0
assert budget.free == 1024
print("budget restored")
