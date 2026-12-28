from collections.abc import Callable
from dataclasses import dataclass
import gc
import tracemalloc as tm
import weakref

@dataclass(slots=True, weakref_slot=True)
class Session:
    buffer: bytearray
    peer: "Session | None" = None

    def size(self) -> int:
        return len(self.buffer)

listeners: list[Callable[[], int]] = []

def attach() -> weakref.ReferenceType[Session]:
    session = Session(bytearray(32_768))
    session.peer = session
    listeners.append(session.size)
    return weakref.ref(session)

def run() -> None:
    tm.start(8)
    try:
        gc.collect()
        start = tm.take_snapshot()
        probes = [attach() for _ in range(128)]
        gc.collect()
        retained = tm.take_snapshot()
        assert all(ref() is not None for ref in probes)
        for stat in retained.compare_to(start, "lineno")[:3]:
            print(stat)
        print("before cleanup", tm.get_traced_memory())
        listeners.clear()
        gc.collect()
        assert all(ref() is None for ref in probes)
        print("after cleanup", tm.get_traced_memory())
    finally:
        listeners.clear()
        tm.stop()

if __name__ == "__main__":
    run()
