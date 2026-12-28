from collections.abc import Callable
import objgraph

class Subscriber:
    def refresh(self) -> None:
        return None

registry: list[Callable[[], None]] = []
registry.append(Subscriber().refresh)
target = getattr(registry[0], "__self__")
chain = objgraph.find_backref_chain(target, lambda obj: obj is registry,
                                    max_depth=5)
print([type(obj).__name__ for obj in chain])
assert chain[0] is registry and chain[-1] is target
registry.clear()
del target, chain
