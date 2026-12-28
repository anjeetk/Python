/* Python Field Guide · Module 2 · CPython 3.13
   Independent examples. Only the optional record benchmark needs attrs.
   Reading map: https://docs.python.org/3.13/reference/datamodel.html
   https://docs.python.org/3.13/howto/descriptor.html
   https://docs.python.org/3.13/library/typing.html
   https://typing.python.org/en/latest/spec/generics.html
   https://www.attrs.org/en/stable/examples.html */
(() => {
  "use strict";
  const lesson = (...sections) => ({sections});
  const py = (caption,code) => ({caption,lang:"python",code:code.trim()});
  const capture = (caption,code) => ({caption,lang:"text",code:code.trim()});
  const table = (...rows) => ({table:rows});
  const ask = (question,...answer) => ({question,answer});
  const note = text => ({note:text});
  const h = heading => ({heading});

  PythonGuide.register(2, [
    // 1. Decorators
    lesson([
      "A decorator chooses what a name will refer to after a definition executes. It can return a wrapper, record the original in a registry or replace a class. The distinction matters because registration happens while the module loads, whereas a wrapper usually does work on each call.",
      "For an endpoint, preserve three contracts separately. Callers care about accepted arguments and results. Tooling cares about the visible signature. Operators care about which portion of the operation is measured. A wrapper can preserve any two and still break the third."
    ],[
      "For stacked decorators, Python evaluates decorator expressions from top to bottom, creates the function and applies the resulting callables from bottom to top. With @measure above @retry, a single timing includes retries and sleeps. Reverse the order to time each attempt.",
      "An ordinary wrapper is a function object. Its __get__ binds the instance when accessed through a class member. A callable wrapper object without equivalent descriptor behavior can lose self. When stacking with @classmethod, normally decorate the underlying function first and put @classmethod outside.",
      table(["Mechanism","What it preserves","Where it stops"],
        ["functools.wraps","Metadata such as __qualname__, annotations, type parameters and the __wrapped__ chain","The wrapper retains its own code object and calling convention."],
        ["inspect.signature","By default follows __wrapped__ to expose the original parameters","Use follow_wrapped=False to inspect the actual wrapper."],
        ["ParamSpec and return type","Static relationship between the input and returned callable, including keyword parameters","No argument validation occurs at runtime."],
        ["Class decorator","Receives a constructed class after creation hooks","Returning a replacement can invalidate earlier registry entries."]),
      "The PEP 695 notation **P introduces a ParamSpec. P.args and P.kwargs are the two halves of the same argument list. A decorator injecting a leading dependency needs a different contract, often Callable[Concatenate[Context, P], R]."
    ],[
      py("latency.py · preserve a synchronous endpoint contract",`
from collections import deque
from collections.abc import Callable
from functools import wraps
from inspect import signature
from time import perf_counter_ns

samples: deque[tuple[str, bool, int]] = deque(maxlen=1024)

def timed[**P, R](operation: str) -> Callable[[Callable[P, R]], Callable[P, R]]:
    def decorate(fn: Callable[P, R]) -> Callable[P, R]:
        @wraps(fn)
        def invoke(*args: P.args, **kwargs: P.kwargs) -> R:
            start = perf_counter_ns()
            ok = False
            try:
                result = fn(*args, **kwargs)
                ok = True
                return result
            finally:
                samples.append((operation, ok, perf_counter_ns() - start))
        return invoke
    return decorate

@timed("quote")
def quote(cents: int, *, quantity: int = 1) -> int:
    if quantity < 1:
        raise ValueError("invalid quantity")
    return cents * quantity

assert quote(125, quantity=4) == 500
try:
    quote(125, quantity=0)
except ValueError:
    pass
assert [ok for _, ok, _ in samples] == [True, False]
print(signature(quote))
print(signature(quote, follow_wrapped=False))
`),
      "The bounded deque keeps recent observations without unbounded growth. A real exporter should drain outside the hot path. The finally block records exceptions without turning a failure into a successful return.",
      py("catalog.py · register the final class and preserve its type",`
catalog: dict[str, type[object]] = {}

def published[T](cls: type[T]) -> type[T]:
    key = f"{cls.__module__}.{cls.__qualname__}"
    if key in catalog:
        raise ValueError(f"duplicate class: {key}")
    catalog[key] = cls
    return cls

@published
class InvoiceCreated:
    version = 2

assert list(catalog.values()) == [InvoiceCreated]
`)
    ],[
      "Calling an async function returns a coroutine. The synchronous wrapper above would record success before the body runs. Use an async wrapper that awaits the operation inside try/finally. Generator functions similarly need measurement around consumption and close.",
      "A failing exporter in finally can mask the application exception. Contain exporter failures at the telemetry boundary. Avoid recording raw arguments, which can expose secrets and keep entire request graphs alive. Define a duplicate policy for registration under hot reload."
    ],[
      ask("A cached endpoint reports 8 ms average but most users see under 1 ms. Which order would you inspect?",
        "A timer inside the cache sees misses only. Put a request timer outside the cache, keep a second timer around actual computation and tag hits with bounded labels. Compare distributions using a shared request population."),
      ask("A framework injects a parameter twice after a decorator change. Why might wraps make this worse?",
        "The wrapper may change its public contract while inspection still exposes the original dependency. Specify the accepted signature deliberately or move injection to a separate adapter. Verify both inspect.signature and actual framework dispatch.")
    ]),

    // 2. Iterators and generators
    lesson([
      "An iterable supplies an iterator. An iterator is a cursor with irreversible progress. A generator packages that cursor with suspended execution state. The distinction determines whether a retry can start over, resume at a checkpoint or silently read no data.",
      "Pull-based processing limits how far producers advance when consumers slow down. The memory budget still includes the largest record, in-flight batches and any state retained by suspended stages."
    ],[
      "iter(source) normally calls __iter__. An iterator returns itself from __iter__ and advances through __next__ until StopIteration. Once exhausted it should stay exhausted. A generator call creates a generator object. Its resumable frame keeps locals, instruction state and pending cleanup regions through YIELD_VALUE and RESUME.",
      table(["Operation","Control transfer"],
        ["next(g) / g.send(None)","Start or resume. Sending a non-None value before the first suspension raises TypeError."],
        ["g.send(value)","The suspended yield expression evaluates to value. The caller receives the next yielded item."],
        ["g.throw(error)","Raise an exception at the suspension point. The generator can handle it and yield again."],
        ["g.close()","Inject GeneratorExit into a suspended generator. Yielding during close raises RuntimeError."],
        ["result = yield from child","Delegate iteration and supported control operations. A normal child return supplies result through StopIteration.value."]),
      "A plain for loop forwarding values loses the delegate’s return value and does not automatically forward send, throw or close. Python 3.13 also allows close() to return the generator’s return value if it returns while handling GeneratorExit. Keep essential persistence independent of that result."
    ],[
      py("delivery.py · let a consumer acknowledge or retry the current record",`
from collections.abc import Generator, Iterable
from contextlib import closing
from typing import Literal

type Decision = Literal["ack", "retry"]
type Feed = Generator[bytes, Decision | None, int]

class TemporaryFailure(Exception):
    pass

def records(source: Iterable[bytes]) -> Feed:
    committed = 0
    for payload in source:
        for attempt in range(3):
            try:
                decision = yield payload
            except TemporaryFailure:
                decision = "retry"
            if decision == "ack":
                committed += 1
                break
            if decision != "retry":
                raise ValueError("explicit acknowledgement required")
        else:
            raise RuntimeError("attempt budget exhausted")
    return committed

def stream(source: Iterable[bytes], audit: list[str]) -> Feed:
    try:
        count = yield from records(source)
        audit.append(f"acknowledged={count}")
        return count
    finally:
        audit.append("closed")

audit: list[str] = []
with closing(stream([b"A", b"B"], audit)) as feed:
    assert next(feed) == b"A"
    assert feed.throw(TemporaryFailure()) == b"A"
    assert feed.send("ack") == b"B"
    assert feed.send("retry") == b"B"
    try:
        feed.send("ack")
    except StopIteration as end:
        assert end.value == 2
assert audit == ["acknowledged=2", "closed"]
print(audit)
`),
      "The example limits delivery attempts and never advances on a missing acknowledgement. Explicit closing handles early exits. In a durable consumer, persist an offset only after a successful idempotent write. The local counter demonstrates delegation and cannot survive a restart."
    ],[
      "An uncaught StopIteration raised inside a generator body becomes RuntimeError under PEP 479. Use return for normal completion and next(iterator, sentinel) for an expected short read. Keep the sentinel distinct from valid payloads.",
      "A suspended generator retains local references, including buffers from the previous yield. A generator over a closed file fails when consumed later. Make resource ownership explicit and test early break, exceptions, empty input and attempt exhaustion."
    ],[
      ask("A retry logs success after processing zero records. How can a healthy data source produce this?",
        "The first attempt exhausted the iterator. Accept a factory that creates a fresh iterator from a durable offset, or explicitly require a replayable source. Count records read and committed separately."),
      ask("A streaming pipeline runs out of memory after adding a second analytics consumer. What changed?",
        "itertools.tee must buffer items until the slow branch advances. Bound the lag with queues, combine both calculations in a single pass or spool to durable storage. Measure the gap between consumer positions.")
    ]),

    // 3. Closures
    lesson([
      "A closure preserves access to a binding after the defining call returns. The binding can change. If several callbacks share it, every callback observes the value present when it runs. This is useful for coordinated state and dangerous when each callback should own a separate configuration.",
      "Choose explicitly between a live binding, a snapshot of a reference and a snapshot of a value. A default argument captures a reference when the function is created. Later mutation of that referenced object is still visible."
    ],[
      "When nested code references an enclosing local, the compiler can allocate a cell. The outer code lists that name in co_cellvars. The inner code lists it in co_freevars. Function.__closure__ holds the corresponding tuple of cells, or None. Different invocations of the outer function normally produce different cells.",
      "LOAD_DEREF reads through a cell. STORE_DEREF can update it. nonlocal resolves a binding in an enclosing function scope and allows rebinding it. Mutating an already captured list does not rebind the list name. A module global instead follows global lookup and need not appear in __closure__.",
      capture("CPython 3.13.5 · inner predicate returning cost <= limit",`
COPY_FREE_VARS    1
RESUME            0
LOAD_FAST         0 (cost)
LOAD_DEREF        1 (limit)
COMPARE_OP       42 (<=)
RETURN_VALUE
`),
      "The free-variable slot follows the argument slot in this example. Use co_freevars to pair names with cells. The bytecode operand indexes interpreter storage and is not itself an index into __closure__."
    ],[
      py("budgets.py · independent per-tenant counters with shared inspection",`
from collections.abc import Callable
from threading import Lock
from types import FunctionType
import dis

type Budget = tuple[Callable[[int], bool], Callable[[], int]]

def budget(capacity: int) -> Budget:
    if capacity < 0:
        raise ValueError("negative capacity")
    remaining = capacity
    lock = Lock()

    def spend(cost: int) -> bool:
        nonlocal remaining
        if cost <= 0:
            raise ValueError("nonpositive cost")
        with lock:
            if cost > remaining:
                return False
            remaining -= cost
            return True

    def balance() -> int:
        with lock:
            return remaining

    return spend, balance

east, read_east = budget(10)
west, read_west = budget(10)
assert east(7) and not east(4)
assert read_east() == 3 and read_west() == 10
assert isinstance(east, FunctionType)
print(east.__code__.co_freevars)
print([op.opname for op in dis.get_instructions(east)
       if "DEREF" in op.opname])
`),
      py("callbacks.py · reproduce and repair late binding",`
from collections.abc import Callable

def callbacks(regions: list[str]) -> list[Callable[[], str]]:
    return [lambda: region for region in regions]

def capture(region: str) -> Callable[[], str]:
    return lambda: region

names = ["north", "south"]
assert [f() for f in callbacks(names)] == ["south", "south"]
assert [f() for f in map(capture, names)] == names
print([f() for f in [lambda r=r: r for r in names]])
`),
      "A factory gives each call its own binding without exposing an override parameter. The default-argument variation makes the binding visible in the signature and allows callers to override it."
    ],[
      "A long-lived callback that closes over self can retain the entire service graph. Inspect cell names and types in a controlled diagnostic. Avoid logging contents. Capture small immutable identifiers, unregister callbacks on shutdown or use WeakMethod when ownership is elsewhere.",
      "A closure is not an isolation boundary. Threads share cells and separate processes typically do not share subsequent mutations. Nested functions also lack a stable import path for ordinary pickle. Use a module-level callable with serializable configuration for spawned workers."
    ],[
      ask("Every delayed alert went to the last tenant in a loop. Why did immediate tests pass?",
        "The tests invoked the callbacks before the next rebinding. Build the full callback list first and execute it later in shuffled order. Bind each tenant ID through a factory or functools.partial."),
      ask("When would you replace the budget closure with a class?",
        "Choose a class when the state needs explicit lifecycle methods, persistence, several related operations or a stable debugging representation. Preserve the same atomicity boundary and test the public contract rather than cell contents.")
    ]),

    // 4. Context managers
    lesson([
      "A context manager defines a time interval during which a resource or policy is valid. The manager can return a different object from __enter__. The exit operation still belongs to the original manager. This separates the capability handed to application code from the authority to release it.",
      "Nested contexts express a dependency order. Acquire the database before the transaction and close the transaction before the connection. ExitStack generalizes the same rule when the number of resources is known only at runtime."
    ],[
      "The with machinery looks up special methods on the manager’s type. After successful entry, the exit handler is responsible for normal return, early control flow and exceptions, including failure while assigning the as target. When __enter__ itself fails, that manager’s __exit__ is not called.",
      table(["Exit path","Arguments or consequence"],
        ["Normal completion, return or break","__exit__(None, None, None). Its truth value has no suppression role."],
        ["Exception in the body","__exit__(type, value, traceback). A truthy result suppresses the active exception."],
        ["Exit raises","The new failure propagates with the earlier exception normally recorded as context."],
        ["@contextmanager","Advance to exactly one yield on entry. On exceptional exit the exception is thrown back at that point."],
        ["AsyncExitStack","Mix synchronous cleanup with awaited exits. Unwind in reverse registration order using async with or aclose()."]),
      "ExitStack.callback receives the arguments you register and cannot suppress errors by returning True. push registers an exit-style handler that can suppress. Outer handlers see the exception state left by inner handlers. pop_all transfers ownership to a new stack without running callbacks."
    ],[
      py("partitions.py · release earlier acquisitions if a later open fails",`
from collections.abc import Iterator, Sequence
from contextlib import ExitStack, contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import BinaryIO

@contextmanager
def partitions(paths: Sequence[Path]) -> Iterator[list[BinaryIO]]:
    with ExitStack() as stack:
        handles = [stack.enter_context(p.open("rb")) for p in paths]
        yield handles

with TemporaryDirectory() as root:
    path = Path(root) / "segment"
    path.write_bytes(b"records")
    with partitions([path]) as opened:
        assert opened[0].read() == b"records"
    assert opened[0].closed
    try:
        with partitions([path, path.with_name("missing")]):
            raise AssertionError("entry should fail")
    except FileNotFoundError:
        print("partial acquisition unwound")
`),
      py("leases.py · verify reverse cleanup on an asynchronous failure",`
import asyncio
from collections.abc import AsyncIterator
from contextlib import AsyncExitStack, asynccontextmanager

@asynccontextmanager
async def lease(name: str, events: list[str]) -> AsyncIterator[str]:
    await asyncio.sleep(0)
    events.append("open " + name)
    try:
        yield name
    finally:
        await asyncio.sleep(0)
        events.append("close " + name)

async def run() -> None:
    events: list[str] = []
    try:
        async with AsyncExitStack() as stack:
            for name in ("connection", "cursor"):
                await stack.enter_async_context(lease(name, events))
            raise TimeoutError("query deadline")
    except TimeoutError:
        assert events[-2:] == ["close cursor", "close connection"]
    print(events)

asyncio.run(run())
`),
      "The zero-duration awaits expose suspension points without network dependencies. Production leases need real release operations with time limits and an owner that observes any unfinished cleanup."
    ],[
      "A generator context manager that catches an exception merely to log it and then falls off the end suppresses that exception. Re-raise unless recovery is intentional. Returning a truthy object from __exit__ by accident has the same effect.",
      "Repeated cancellation can interrupt asynchronous cleanup. Design idempotent release, bound cleanup duration and retain a task reference when shielding is necessary. Shielding the inner task does not guarantee the outer caller waits for it. Do not depend on garbage collection to close an ExitStack."
    ],[
      ask("A migration opens 20 shards and shard 17 fails. Where should rollback live?",
        "Register each successful acquisition immediately inside a stack owned by the acquisition routine. The failing manager must clean its own partial state. A stack unwinds resources but cannot reverse committed writes without explicit compensating actions."),
      ask("A transaction manager logs a constraint violation yet the caller reports success. Which tests catch it?",
        "Inject a known failure after entry and assert that the caller receives the original exception, rollback runs once and commit is skipped. Also test rollback failure and inspect exception chaining.")
    ]),


    // 5. Descriptors
    lesson([
      "A descriptor is a class attribute that participates in another object’s attribute access. It lets one reusable object implement a field policy across many instances. The descriptor usually owns the policy and the instance owns the value.",
      "The decisive question is which class attribute Python finds first. Inheritance selects one candidate. Descriptor precedence decides how that candidate competes with the instance dictionary. A data descriptor far down the MRO cannot leap over a nearer class attribute with the same name."
    ],[
      "For ordinary obj.limit, object.__getattribute__ searches type(obj).__mro__ for the first class dictionary containing limit. CPython looks for descriptor hooks on the candidate’s type. A readable descriptor with __set__ or __delete__ is a data descriptor. A descriptor providing only __get__ is non-data.",
      table(["Default read order","Effect"],
        ["1 · Data descriptor with a getter","Call candidate.__get__(obj, type(obj)). A property is a data descriptor even without a user-defined setter."],
        ["2 · Instance storage","A matching key in the instance dictionary shadows an ordinary class value or a non-data descriptor."],
        ["3 · Non-data descriptor","Invoke its getter. Functions use this mechanism to create bound methods."],
        ["4 · Plain class entry","Return the candidate unchanged if it has no getter."],
        ["5 · Missing attribute","AttributeError escaping normal lookup allows __getattr__ to supply a fallback when defined."]),
      "A class read such as Account.limit typically calls __get__(None, Account) for a descriptor in Account’s MRO. The implementation can return itself for inspection. type.__new__ calls __set_name__(owner, name) for eligible entries in the new class namespace. Assignment after construction requires explicit initialization.",
      "A property stores getter, setter and deleter callables. Its descriptor type implements assignment even when the setter is absent, in which case assignment raises AttributeError. A cached_property instead writes into the instance dictionary so later reads bypass its non-data getter.",
      {lab:"lookup"}
    ],[
      py("fields.py · per-instance validation with precise class access",`
from __future__ import annotations
from typing import Self, overload
import inspect

class Positive:
    def __set_name__(self, owner: type[object], name: str) -> None:
        if hasattr(self, "_key"):
            raise TypeError("allocate one descriptor per declaration")
        self._key = "_" + name

    @overload
    def __get__(self, obj: None, owner: type[object]) -> Self: ...
    @overload
    def __get__(self, obj: Account, owner: type[object]) -> int: ...

    def __get__(self, obj: Account | None, owner: type[object]) -> Self | int:
        if obj is None:
            return self
        try:
            return obj._values[self._key]
        except KeyError as error:
            raise AttributeError(self._key) from error

    def __set__(self, obj: Account, value: int) -> None:
        if type(value) is not int or value <= 0:
            raise ValueError("expected a positive integer")
        obj._values[self._key] = value

class Account:
    limit = Positive()

    def __init__(self, amount: int) -> None:
        self._values: dict[str, int] = {}
        self.limit = amount

a, b = Account(10), Account(90)
vars(a)["limit"] = -1
assert (a.limit, b.limit) == (10, 90)
assert inspect.getattr_static(a, "limit") is Account.limit
try:
    a.limit = 0
except ValueError:
    assert a.limit == 10
print(a.limit, b.limit)
`),
      "The overloads describe two valid access modes for a type checker. The single runtime implementation handles both. inspect.getattr_static retrieves the raw descriptor without running its getter. The direct dictionary write cannot override this data descriptor, though direct modification of _values would bypass validation."
    ],[
      "Storing the current value on the descriptor shares it among all instances. A descriptor-side dictionary keyed by instances can retain them indefinitely. Prefer instance storage, or reason about weak references, hashability and object lifetimes before using an external map.",
      "A getter that accidentally raises AttributeError internally can trigger __getattr__ and conceal the original defect. Keep missing-state detection narrow. A custom __getattribute__ that reads self.__dict__ through itself can recurse indefinitely. Delegate to super() whenever possible."
    ],[
      ask("How can a read-only base property suddenly accept assignments in a subclass?",
        "The subclass may have replaced the attribute with a class constant. MRO search stops there. Check vars on successive classes or use inspect.getattr_static, then restore the descriptor or use an explicit extension point."),
      ask("A cached_property runs twice during concurrent first reads. Is the cache corrupted?",
        "Since 3.12 cached_property does not provide its old per-property lock. Multiple initial computations can occur. Keep the computation idempotent or add per-instance synchronization with a second cache check when duplicate work is unacceptable.")
    ]),

    // 6. Metaclasses
    lesson([
      "A class definition is executable code that produces a class object. Its metaclass controls how that object is constructed. Most classes are instances of type. Choose a metaclass when the policy genuinely needs access to class construction, such as observing a declaration before a second assignment erases it.",
      "Select the latest hook that still has the required information. A class decorator can transform one finished class. __init_subclass__ can validate descendants. Neither can reconstruct a duplicate assignment already overwritten in a normal class namespace."
    ],[
      table(["Stage","Available information"],
        ["Resolve bases and metaclass","Non-type bases can supply __mro_entries__. A compatible metaclass must satisfy the metaclass constraints of all bases."],
        ["__prepare__","The metaclass supplies a mapping before the class suite executes. The default ordered dict already preserves declaration order."],
        ["Execute suite","Class-local assignments populate the mapping. Decorated methods are stored as their resulting objects."],
        ["Metaclass __new__","Inspect or transform entries and delegate to type.__new__. Preserve a compiler-supplied __classcell__."],
        ["Inside type.__new__","Descriptors receive __set_name__, then the parent __init_subclass__ chain runs."],
        ["Finish construction","Metaclass initialization completes before class decorators apply from the bottom upward."]),
      h("C3 and cooperative inheritance"),
      "C3 begins with the new class, then merges the linearizations of the bases with the direct base list. Choose a head that appears in no other remaining tail. Remove it from the heads and repeat. If no valid head exists, class creation fails. This preserves local precedence and monotonicity.",
      "For Service(Audit, Retry) with both bases inheriting Base, the usual order is Service, Audit, Retry, Base, object. super() advances along this actual order. A hard-coded Base.method(self) can skip Retry. Every cooperative hook must consume its own keywords and forward the rest."
    ],[
      py("declarations.py · reject duplicate wire fields before they disappear",`
from typing import Any

class Namespace(dict[str, Any]):
    def __setitem__(self, key: str, value: Any) -> None:
        if key.startswith("wire_") and key in self:
            raise TypeError(f"duplicate declaration: {key}")
        super().__setitem__(key, value)

class SchemaMeta(type):
    @classmethod
    def __prepare__(mcls, name: str, bases: tuple[type, ...],
                    **options: Any) -> Namespace:
        return Namespace()

    def __new__(mcls, name: str, bases: tuple[type, ...],
                namespace: dict[str, Any], **options: Any) -> "SchemaMeta":
        fields = tuple(k for k in namespace if k.startswith("wire_"))
        namespace["declared_fields"] = fields
        return super().__new__(mcls, name, bases, namespace, **options)

class Schema(metaclass=SchemaMeta):
    declared_fields: tuple[str, ...]

class Order(Schema):
    wire_id = 1
    wire_total = 2

assert Order.declared_fields == ("wire_id", "wire_total")
try:
    class Invalid(Schema):
        wire_id = 1
        wire_id = 2
except TypeError as failure:
    print(failure)
else:
    raise AssertionError("duplicate accepted")
`),
      "The repeated assignment is a deliberate runtime failure test. The mapping checks assigned names with the wire_ prefix, not annotation-only declarations or inherited fields. Restricting the rule avoids blocking ordinary property setter definitions that rebind a name.",
      py("versions.py · enforce a finished-class rule without a metaclass",`
class Versioned:
    version: int

    def __init_subclass__(cls, *, version: int, **kwargs: object) -> None:
        super().__init_subclass__(**kwargs)
        if version < 1:
            raise ValueError("invalid protocol version")
        cls.version = version

class Payment(Versioned, version=3):
    pass

assert Payment.version == 3
print(Payment.__mro__)
`)
    ],[
      "Replacing the namespace and dropping __classcell__ can break zero-argument super() or __class__ references. Preserve unknown compiler entries. An ordinary dict already preserves insertion order, so declaration ordering alone rarely justifies __prepare__.",
      "A metaclass shared across a plugin ecosystem becomes part of its compatibility surface. Two unrelated metaclasses can conflict even when the methods look compatible. Keep import-time hooks deterministic and avoid opening sockets or accessing configuration services."
    ],[
      ask("A registration hook sees a class different from the exported slotted dataclass. Why?",
        "dataclass(slots=True) creates a replacement class. Construction hooks can run more than once. Register the final decorated class with an outer decorator, and test object identity as well as name."),
      ask("Two mixins each work alone but one disappears when combined. What evidence do you need?",
        "Inspect the concrete MRO and trace each cooperative call. Look for a direct base invocation, a missing super call or incompatible keyword handling. Define one forwarding convention across the hierarchy.")
    ]),

    // 7. Abstract base classes
    lesson([
      "An abstract base class is a nominal contract that can also supply implementation. It works well when the owner of a framework controls a common algorithm but delegates selected steps. A virtual subclass receives recognition without inheriting that algorithm.",
      "Decide whether the consumer needs inherited behavior, an isinstance category or merely a compatible shape. These obligations differ. A structural Protocol is often simpler for a consumer that only calls one method."
    ],[
      "abc.ABC uses ABCMeta. During class construction the metaclass determines unresolved abstract members from __isabstractmethod__ markers and inherited obligations. An ordinary concrete subclass must resolve them before instantiation. Marking a method abstract does not stop it from containing useful code callable via super().",
      table(["Mechanism","Effect"],
        ["@abstractmethod","Place it closest to the function under @classmethod, @staticmethod or @property so the outer descriptor can expose the marker."],
        ["Direct inheritance","Provides the base MRO, implementations and abstract-instantiation rules."],
        ["ABC.register(Foreign)","Makes subclass checks recognize Foreign and descendants. It adds no methods and does not validate signatures."],
        ["__subclasshook__","Can recognize classes by a custom rule. Return NotImplemented when ordinary resolution should continue."],
        ["abc.update_abstractmethods","Recompute abstract status after dynamically adding implementations. Update affected subclasses separately."]),
      "The accelerated _abc implementation uses registries and positive and negative caches. abc.get_cache_token() lets an external dispatch cache notice virtual subclass registrations. It is an opaque invalidation token, not a count of methods or an interface version."
    ],[
      py("exporters.py · keep virtual recognition separate from inherited behavior",`
from abc import ABC, abstractmethod, get_cache_token

class Encoder(ABC):
    @abstractmethod
    def encode(self, event: str) -> bytes:
        raise NotImplementedError

    def framed(self, event: str) -> bytes:
        body = self.encode(event)
        return len(body).to_bytes(4) + body

class UTF8(Encoder):
    def encode(self, event: str) -> bytes:
        return event.encode("utf-8")

class Legacy:
    def encode(self, event: str) -> bytes:
        return event.encode("ascii")

class Adapter(Encoder):
    def __init__(self, source: Legacy) -> None:
        self.source = source

    def encode(self, event: str) -> bytes:
        return self.source.encode(event)

before = get_cache_token()
Encoder.register(Legacy)
assert get_cache_token() != before
legacy = Legacy()
assert isinstance(legacy, Encoder)
assert Encoder not in Legacy.__mro__
assert not hasattr(legacy, "framed")
assert Adapter(legacy).framed("ok") == UTF8().framed("ok")
print(Adapter(legacy).framed("ok").hex())
`),
      "This deliberately unsafe registration demonstrates a mismatch. The legacy exporter passes isinstance yet lacks framed. In production omit that registration and require the adapter at the boundary. Decide whether non-ASCII events are rejected or supported before treating the encoders as interchangeable."
    ],[
      "ABCMeta can accept a concrete replacement with a wrong signature or even a non-callable attribute. Add static checking and behavior tests. Adding an abstract method to an established plugin API can make existing concrete implementations uninstantiable on upgrade.",
      "Do not mutate global ABC registrations casually in tests. Registration affects the running process and lacks a public per-class unregister operation. Use a local test ABC or isolate the test process."
    ],[
      ask("A vendor wants its client recognized as an exporter without changing its base class. Would you register it?",
        "Only if the category accurately represents every operation and invariant consumers expect. Prefer a small adapter when semantics differ or shared framing is required. Registration cannot supply missing behavior."),
      ask("How do you add batch export without breaking 40 existing implementations?",
        "Provide a compatible default that iterates the existing single-record method, or define a separate batch capability. Specify partial-failure behavior before adopting a native batch path. Apply contract tests to both implementations.")
    ]),

    // 8. Dataclasses
    lesson([
      "A dataclass derives operations from annotated fields. Selecting fields defines what equality, representation and often hashing mean to callers. A field representing an incidental cache should rarely decide whether two business records are equal.",
      "Choose construction and update rules before optimizing storage. Keyword-only parameters reduce positional ambiguity. Frozen records encourage replacement. Slots constrain layout. None of these options validates arbitrary external input."
    ],[
      "The decorator inspects annotations, combines inherited fields and generates methods. __post_init__ runs through the generated __init__, including InitVar arguments. A hand-written initializer must invoke any required validation itself. ClassVar and InitVar do not become ordinary stored fields.",
      "A frozen generated initializer uses object.__setattr__ to assign fields. This adds some construction work. With eq=True and frozen=True, a hash is normally generated. It can still fail if participating members are unhashable. slots=True returns a replacement type and can avoid a per-instance dictionary.",
      table(["Representation","Semantics","Performance question"],
        ["Slotted dataclass","Named fields, same-type equality by default, optional freezing and keyword-only initialization","How much memory do the references and actual field values occupy?"],
        ["NamedTuple","Tuple storage, positional unpacking and tuple-style equality even across compatible record types","Does tuple interoperability help or silently equate unrelated records?"],
        ["attrs.define","External dependency offering generated methods, converters and validators with slots by default","What do converters, validation and assignment hooks cost for this workload?"]),
      "Use field(default_factory=list) for independent mutable defaults in mutable records. asdict recursively converts nested records and deep-copies many other values. An explicit projection often costs less and avoids publishing internal fields."
    ],[
      py("invoice.py · derive totals and recompute them on replacement",`
from dataclasses import dataclass, field, replace

@dataclass(slots=True, frozen=True, kw_only=True)
class InvoiceLine:
    sku: str
    unit_cents: int
    quantity: int
    total_cents: int = field(init=False, compare=False)
    trace: str = field(default="", compare=False, repr=False)

    def __post_init__(self) -> None:
        if type(self.quantity) is not int or self.quantity < 1:
            raise ValueError("invalid quantity")
        if type(self.unit_cents) is not int or self.unit_cents < 0:
            raise ValueError("invalid price")
        object.__setattr__(self, "total_cents", self.unit_cents * self.quantity)

line = InvoiceLine(sku="IO-7", unit_cents=125, quantity=2)
updated = replace(line, quantity=3)
assert (line.total_cents, updated.total_cents) == (250, 375)
assert line == replace(line, trace="req-42")
assert not hasattr(line, "__dict__")
print(updated)
`),
      py("records_bench.py · optional comparison with attrs installed",`
from dataclasses import dataclass
from statistics import median
from timeit import repeat
from typing import NamedTuple
from attrs import define

@dataclass(frozen=True, slots=True)
class DataRow:
    key: int
    count: int

class TupleRow(NamedTuple):
    key: int
    count: int

@define(frozen=True, slots=True, weakref_slot=False)
class AttrRow:
    key: int
    count: int

for cls in (DataRow, TupleRow, AttrRow):
    row = cls(10, 20)
    for expr in ("cls(10, 20)", "row.count"):
        times = repeat(expr, globals={"cls": cls, "row": row},
                       number=100_000, repeat=7)
        print(cls.__name__, expr, round(median(times) * 10_000, 1), "ns/op")
`),
      table(["One local run · CPython 3.13.5, attrs 25.3.0","Construct · ns/op","Read count · ns/op"],
        ["Slotted frozen dataclass","268.4","19.8"],
        ["NamedTuple","183.4","22.8"],
        ["Slotted frozen attrs class","205.0","17.8"]),
      "In this run the tuple was cheapest to construct, while the attrs field was fastest to read. Repeating the experiment changed the ordering of the two slotted classes on reads. Treat small gaps as noise until they survive repeated runs across fresh processes.",
      "The benchmark compares positional construction and reads separately, with identical fields and no validators. The factor converts seconds for 100,000 operations to nanoseconds per operation. Compare the medians on your target build. Validate end-to-end throughput and peak graph memory before changing representations."
    ],[
      "frozen=True prevents ordinary field reassignment. It does not protect a nested list or mutable object. unsafe_hash=True can corrupt key lookup if equality-relevant state changes. Normalize collections at the input boundary.",
      "Avoid zero-argument super() in methods affected by the slotted replacement-class issue on 3.13. Use explicit two-argument super where needed. Required __init_subclass__ keywords can also fail when the replacement is constructed. Test decorated subclasses, pickling and weak references."
    ],[
      ask("An object used as a dictionary key later receives a tracing ID. Should it change equality?",
        "Exclude operational metadata from equality and hashing when it does not identify the business record. Preserve consistency between the selected hash and comparison fields. Test stable lookup across metadata-only replacements."),
      ask("A team proposes NamedTuple because a microbenchmark is faster. What could break?",
        "Check tuple-compatible equality, positional callers, serialization and schema evolution. Adding a field changes unpacking. Compare actual parsing and validation costs against any measured savings before committing to tuple semantics.")
    ]),


    // 9. Type hints
    lesson([
      "Type hints express what a caller may rely on after a boundary has been checked. An annotation can tell a checker that a mode is one of two strings. Only executable validation establishes that a value from a message actually belongs to that set.",
      "Gradual typing lets checked and unchecked modules coexist. Use object for unknown input that must be narrowed before use. Any permits almost arbitrary operations and spreads through expressions, making it easy for an untyped dependency to undermine a carefully annotated service."
    ],[
      "In CPython 3.13, ordinary function annotations are generally evaluated at definition time unless postponed with the annotations future import. The PEP 695 type statement instead creates a TypeAliasType with a lazily evaluated value. Inspect runtime metadata with care across Python versions.",
      table(["Construct","Contract","Common misuse"],
        ["TypeAlias / type","The older explicit marker and the newer type statement both name types. New aliases can have their own type parameters.","An alias for int does not distinguish tenant IDs from invoice IDs. Consider NewType for a static distinction."],
        ["Annotated[T, metadata]","Tools can attach rules or documentation while type checkers generally treat the value as T.","The metadata itself performs no validation."],
        ["Self","Tie a method’s return type to the actual receiver class.","A hard-coded base-class constructor violates the promise for subclasses."],
        ["Literal","Constrain values to an explicit finite set for narrowing and dispatch.","A string read from the environment needs a runtime check."],
        ["Never","Bottom type with no possible values. Useful for impossible branches and functions that always raise.","A function returning None normally does return and is not Never."]),
      "typing.get_type_hints resolves forward references and usually removes Annotated metadata unless include_extras=True. Resolving annotations may evaluate code and fail for imports hidden under TYPE_CHECKING. Perform introspection on trusted definitions outside the hot path."
    ],[
      py("modes.py · validate at the boundary and dispatch exhaustively",`
from dataclasses import dataclass
from typing import Annotated, Literal, Never, Self, TypeAlias, assert_never
from typing import get_type_hints

Tenant: TypeAlias = str
type Mode = Literal["live", "replay"]

def reject(reason: str) -> Never:
    raise ValueError(reason)

def parse_mode(value: object) -> Mode:
    if isinstance(value, str):
        if value == "live":
            return "live"
        if value == "replay":
            return "replay"
    reject("unsupported mode")

@dataclass(frozen=True, slots=True)
class Request:
    tenant: Annotated[Tenant, "nonempty"]
    mode: Mode

    @classmethod
    def parse(cls, tenant: object, mode: object) -> Self:
        if not isinstance(tenant, str) or not tenant.strip():
            reject("missing tenant")
        return cls(tenant.strip(), parse_mode(mode))

def destination(mode: Mode) -> str:
    match mode:
        case "live":
            return "events"
        case "replay":
            return "audit"
        case _:
            assert_never(mode)

request = Request.parse(" north ", "replay")
assert destination(request.mode) == "audit"
print(get_type_hints(Request, include_extras=True)["tenant"])
try:
    Request.parse("north", "silent")
except ValueError as exc:
    print(exc)
else:
    raise AssertionError("unknown mode accepted")
`),
      "Add a third mode to the alias and parser in a working copy. A checker supporting exhaustive narrowing should now flag the call to assert_never until dispatch covers the new case. At runtime assert_never raises if reached. The public parse method validates inputs. Calling the generated constructor directly bypasses those checks."
    ],[
      "cast changes a checker’s view of a value. It does not coerce data. A JSON string claiming to be an integer stays a string. An isinstance check against list[int] also fails because the parameterized generic is unsuitable for that runtime check. Validate the container and elements separately.",
      "Avoid blanket ignore directives around an entire integration. Write a typed façade for the operations you actually consume, permit Any only at the narrow boundary and exercise the façade with representative malformed data. Treat checker configuration and target Python version as versioned project inputs."
    ],[
      ask("A typed queue accepts a new mode in staging but production sends it to the wrong sink. What should the release gate enforce?",
        "Validate external values before constructing the typed record. Use a Literal union with exhaustive dispatch, type-check every consumer and exercise unknown-value behavior against an older consumer. Plan deployment order or version the envelope."),
      ask("A plugin scanner fails when reading hints even though the plugin imports successfully. Why?",
        "Deferred annotations may depend on names absent at runtime. Inspect namespace availability and TYPE_CHECKING imports. Define a stable runtime metadata interface for plugins, and avoid evaluating untrusted annotations during discovery.")
    ]),

    // 10. Generics
    lesson([
      "A type parameter expresses a relationship. A first-item function should return the element type provided by its caller. A transformation should preserve the input type until a supplied callable converts it to the output type. Replacing both with object loses those relationships.",
      "Variance asks whether an abstraction over one type can safely substitute for the same abstraction over a related type. Follow the direction of data. Read-only producers and write-only consumers permit different substitutions."
    ],[
      "PEP 695 introduces locally scoped parameters using class Box[T], def transform[T, U] and type Batch[T]. A checker infers ordinary class parameter variance from the interface. A bound such as T: Event permits subtypes and can retain their specificity. Constraints such as T: (str, bytes) select one of the listed alternatives.",
      table(["Interface","If Payment is an Event","Safety argument"],
        ["Covariant Source[T]","Source[Payment] can supply a Source[Event] consumer.","Every Payment produced is an Event."],
        ["Contravariant Sink[T]","Sink[Event] can be used where Sink[Payment] is required.","It accepts every Payment, plus other events."],
        ["Invariant Buffer[T]","A mutable Buffer[Payment] generally cannot substitute for Buffer[Event].","A caller might insert a Refund into storage promising only Payment values."],
        ["Variadic tuple[*Ts]","One type parameter pack can retain the individual types and order of a heterogeneous tuple.","A method must preserve the actual positional relationship, not merely return a union."]),
      "Runtime specialization produces typing metadata. Calling a user-defined generic alias normally creates an instance of the origin class, with ordinary shared methods. CPython does not generate a specialized machine-code class for each type argument. Use get_origin and get_args on the alias for inspection, never as proof about live contents."
    ],[
      py("dispatch.py · model input and output variance through protocol boundaries",`
from dataclasses import dataclass
from typing import Protocol, get_args, get_origin

@dataclass(frozen=True)
class Event:
    key: str

@dataclass(frozen=True)
class Payment(Event):
    cents: int

class Source[T](Protocol):
    def read(self) -> T: ...

class Sink[T](Protocol):
    def write(self, value: T, /) -> None: ...

class Payments:
    def read(self) -> Payment:
        return Payment("p-42", 500)

class Ledger:
    def __init__(self) -> None:
        self.items: list[Event] = []

    def write(self, value: Event, /) -> None:
        self.items.append(value)

def transfer[T](source: Source[T], sink: Sink[T]) -> T:
    event = source.read()
    sink.write(event)
    return event

ledger = Ledger()
payments: Source[Payment] = Payments()
events: Source[Event] = payments
all_events: Sink[Event] = ledger
payment_sink: Sink[Payment] = all_events
assert transfer(payments, payment_sink).key == "p-42"
assert ledger.items == [Payment("p-42", 500)]
print(get_origin(Source[Payment]), get_args(Source[Payment]))
`),
      py("envelope.py · preserve heterogeneous column types with a TypeVarTuple",`
from typing import TypeVarTuple

Columns = TypeVarTuple("Columns")

def tag(stream: str, row: tuple[*Columns]) -> tuple[str, *Columns]:
    return (stream, *row)

def untag[*Ts](record: tuple[str, *Ts]) -> tuple[*Ts]:
    return record[1:]

entry: tuple[str, int, bytes, bool] = tag("audit", (42, b"ok", True))
restored: tuple[int, bytes, bool] = untag(entry)
assert restored == (42, b"ok", True)
print(entry)
`),
      "The first function spells out TypeVarTuple and the second uses the inline PEP 695 pack syntax. Both manipulate tuple shape. A ParamSpec instead transports a callable’s parameter list, including keyword behavior. Tuple expansion constructs a new tuple while sharing the elements."
    ],[
      "A publicly writable value attribute can turn a seemingly read-only type into an invariant one. Use a property or a producer protocol if callers should only read. Audit every exposed mutation path before widening a collection type.",
      "A type parameter used once often adds no relationship. If code merely logs an Event and returns None, accept Event. Prefer the narrowest useful bound and avoid multiplying generic parameters that callers cannot infer. ParamSpec and TypeVarTuple have their own variance rules and are treated as invariant in PEP 695 class inference."
    ],[
      ask("A bulk API accepts list[Event] and will only read it. Why reject a caller’s list[Payment]?",
        "The annotation currently permits the implementation to append any Event. Change the input to Sequence[Event] for ordered read-only access, or Iterable[Event] for a single pass. Copy to a private list if internal mutation is needed."),
      ask("A runtime check against Source[Payment] raises TypeError. How should a plugin validate its input?",
        "A parameterized protocol is a static relationship. Validate the plugin boundary separately and decode or inspect each produced record with a concrete schema. A runtime protocol check alone cannot establish its type argument.")
    ]),

    // 11. Protocols
    lesson([
      "A Protocol describes what the consumer needs. A type checker can accept an unrelated class that provides compatible members without inheriting the protocol. This makes it possible to type existing duck-typed integrations without imposing a shared base class on every adapter.",
      "Shape is only part of the agreement. A writer that returns after buffering and a writer that returns after a durable commit can expose the same signature. Specify observable guarantees through documentation and a reusable contract suite."
    ],[
      "Structural checking includes parameter kinds, accepted inputs and returned types. Parameter names matter when the caller can pass a keyword. A positional-only slash deliberately removes that name requirement. Writable protocol attributes usually require invariant types because consumers may assign through them.",
      "A runtime_checkable protocol enables a limited isinstance check. Since Python 3.12 these checks use inspect.getattr_static and the required member set is frozen when the protocol class is created. Dynamic __getattr__ providers may be missed. A property that would fail when invoked can still appear present.",
      table(["Question","Appropriate evidence"],
        ["Does this adapter type-check at the call site?","Structural comparison by a configured static checker."],
        ["Are names visible for a coarse plugin diagnostic?","An unparameterized @runtime_checkable check with documented limitations."],
        ["Can the operation tolerate retries and conflicting writes?","Behavior tests with explicit return values and failure injection."],
        ["Does the framework need inherited algorithm steps?","An ABC, composition or a concrete helper. Implicit protocol conformance supplies no implementation."]),
      "An issubclass check against a runtime protocol containing data members is restricted. Protocol checks can also be much more expensive than nominal checks. Inspect once at the integration boundary instead of checking every item in a large batch."
    ],[
      py("contracts.py · distinguish method presence from idempotency",`
from typing import Protocol, runtime_checkable

@runtime_checkable
class PutOnce(Protocol):
    def put(self, key: str, value: bytes, /) -> bool: ...

class MemoryStore:
    def __init__(self) -> None:
        self._data: dict[str, bytes] = {}

    def put(self, name: str, body: bytes, /) -> bool:
        if name in self._data:
            if self._data[name] != body:
                raise ValueError("conflicting replay")
            return False
        self._data[name] = body
        return True

class WrongShape:
    def put(self) -> int:
        return 1

def verify(store: PutOnce) -> None:
    assert store.put("evt-7", b"first") is True
    assert store.put("evt-7", b"first") is False
    try:
        store.put("evt-7", b"conflict")
    except ValueError:
        assert store.put("evt-7", b"first") is False
    else:
        raise AssertionError("accepted conflicting payload")

verify(MemoryStore())
candidate: object = WrongShape()
print("method detected", isinstance(candidate, PutOnce))
assert isinstance(candidate, PutOnce)
`),
      "The final assertion passes despite the incompatible signature. A static checker should reject verify(WrongShape()). The in-memory implementation demonstrates single-threaded behavior only. A shared store needs an atomic conditional write and a way to distinguish duplicate data from conflict."
    ],[
      "A giant protocol that mirrors an entire vendor SDK makes every fake expensive to maintain and couples business logic to irrelevant API changes. Define one consumer operation at a time. Combine small protocols only where a caller needs the combined capability.",
      "A read-only protocol property does not impose immutability on the underlying object. A client that needs a stable view during an asynchronous operation should capture a snapshot or use an explicit version token."
    ],[
      ask("A plugin passes isinstance but fails on the first keyword call. What changed?",
        "The runtime protocol checked member presence only. Compare keyword names and parameter kinds. Use a positional-only contract when names are intentionally irrelevant, or normalize the SDK behind a tested adapter."),
      ask("How would you validate a database adapter against the same contract as MemoryStore?",
        "Run the common suite against a fresh isolated namespace, then add concurrent duplicate writes, connection failure after commit and restart tests. Verify the final persisted payload directly. A memory fake cannot prove durability or isolation.")
    ]),

    // 12. Dependency injection
    lesson([
      "Dependency injection moves object construction to a place that knows deployment policy. A service receives capabilities such as a clock, a repository or a transaction factory. Its business method can then describe the use case without selecting drivers or reading process-wide configuration.",
      "Choose ownership and scope before choosing a framework. A connection pool may live for a process. A transaction normally belongs to one operation. A clock is often stateless. Injecting a transaction into a process-wide singleton accidentally stretches its lifetime across requests."
    ],[
      "Constructor injection is ordinary Python reference binding. A stored dependency stays alive while its owner does. A stored bound method also retains the receiver. Protocols impose no proxy or lookup layer by themselves. A container that discovers providers through signatures and annotations adds runtime resolution and error modes.",
      table(["Construction strategy","Best fit","Lifetime risk"],
        ["Constructor parameter","Stable collaborator needed for every operation","A singleton can retain a shorter-lived object."],
        ["Factory returning a context manager","Fresh resource required for each call","The caller must enter and exit it even on failure."],
        ["Composition root","One explicit startup function joining configuration, adapters and services","Hidden work at import time makes tests and worker startup fragile."],
        ["Dependency container","Large application with repeated scoped wiring, overrides and lifecycle hooks","Implicit resolution, circular graphs and unclear cleanup can outweigh convenience."]),
      "Bind external configuration once at startup. Pass values or narrowly scoped providers into the graph. Separate construction from resolution. A method that receives the entire container and looks up arbitrary services still hides its true dependencies."
    ],[
      py("booking.py · inject a transaction factory and verify rollback with SQLite",`
from collections.abc import Callable, Iterator
from contextlib import AbstractContextManager, closing, contextmanager
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
from typing import Protocol

class Stock(Protocol):
    def reserve(self, sku: str) -> None: ...

type Transaction = Callable[[], AbstractContextManager[Stock]]

class SqlStock:
    def __init__(self, db: sqlite3.Connection) -> None:
        self.db = db

    def reserve(self, sku: str) -> None:
        cursor = self.db.execute(
            "UPDATE stock SET qty=qty-1 WHERE sku=? AND qty>0", (sku,)
        )
        if cursor.rowcount != 1:
            raise LookupError(sku)

class Checkout:
    def __init__(self, begin: Transaction) -> None:
        self.begin = begin

    def reserve_order(self, skus: tuple[str, ...]) -> None:
        with self.begin() as stock:
            for sku in skus:
                stock.reserve(sku)

def build(path: Path) -> Checkout:
    @contextmanager
    def begin() -> Iterator[Stock]:
        with closing(sqlite3.connect(path, autocommit=False)) as db:
            with db:
                yield SqlStock(db)
    return Checkout(begin)

with TemporaryDirectory() as directory:
    path = Path(directory) / "stock.db"
    with closing(sqlite3.connect(path)) as db:
        db.execute("CREATE TABLE stock(sku TEXT PRIMARY KEY, qty INTEGER)")
        db.execute("INSERT INTO stock VALUES ('A', 2)")
        db.commit()
        service = build(path)
        try:
            service.reserve_order(("A", "missing"))
        except LookupError:
            pass
        else:
            raise AssertionError("expected failure")
        assert db.execute("SELECT qty FROM stock").fetchone() == (2,)
        service.reserve_order(("A",))
        assert db.execute("SELECT qty FROM stock").fetchone() == (1,)
        print("rollback and commit verified")
`),
      "The outer closing owns the connection. The inner SQLite context owns transaction completion. Raising on the second line rolls back the first reservation. The composition root retains a path, not a connection. In a server, a pool-backed factory could preserve the same service contract."
    ],[
      "Do not hold the database transaction across unrelated remote calls. A payment request can time out after a successful charge. Combine local state with a durable outbox and idempotent downstream consumption when a single transaction cannot span both systems.",
      "A factory returning the same exhausted generator context manager on every call will fail on reuse. Construct a new manager per scope. If you adopt a framework, test startup validation, missing providers, concurrent scope isolation and reverse shutdown. Keep the domain independent of container APIs."
    ],[
      ask("Which dependency should a batch job inject when each batch must commit independently?",
        "Inject a unit-of-work factory and open a fresh scope per batch. Persist a replay checkpoint with the changes if possible. Reuse the long-lived pool, never the active transaction. Test a crash between adjacent batches."),
      ask("When does a DI framework justify its cost?",
        "When repeated composition across entry points and nested scopes creates measurable maintenance problems. Require explicit lifetimes, startup graph validation and predictable teardown. Compare it with a small factory implementation on a representative service first.")
    ]),

    // 13. Functional programming
    lesson([
      "A pure transformation produces its result from explicit inputs without observable side effects. Keep parsing, validation and calculations deterministic. Place clocks, persistence and retries at a visible edge. This makes replay possible and reduces the number of dependencies needed to test the core.",
      "Functional style does not require eliminating every local mutation. A private accumulator that cannot escape can be faster and easier to reason about than repeatedly copying immutable collections. The important boundary is what callers can observe."
    ],[
      "itertools constructs stateful iterators that advance when pulled. Many are implemented in C, but a Python callback can still allocate and dispatch once per element. functools.partial binds arguments and retains references. lru_cache uses hashable call arguments as keys and holds results until eviction or invalidation.",
      table(["Operation","Space behavior and constraint"],
        ["chain.from_iterable","Consumes inner sources in order without flattening them into one list."],
        ["batched(source, n)","Builds one tuple of at most n items at a time. strict=True in 3.13 rejects an incomplete final batch."],
        ["groupby","Groups consecutive equal keys only. Group iterators share the underlying cursor."],
        ["accumulate","Yields intermediate totals. Retaining them all turns a streaming calculation into linear storage."],
        ["tee","Buffers the distance between consumers. A stalled branch can retain the rest of a stream."],
        ["reduce","Folds to one result. Choose an initial value for empty input and document order sensitivity."]),
      "Immutability makes sharing easier when the entire relevant graph is stable. A frozen record containing a list remains vulnerable to external mutation. An unbounded cache converts a pure computation into a potentially unbounded memory commitment."
    ],[
      py("revenue.py · summarize a tenant-sorted stream in bounded batches",String.raw`
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from functools import lru_cache, partial
from itertools import batched, groupby
from operator import attrgetter

@dataclass(frozen=True, slots=True)
class Sale:
    tenant: str
    cents: int

@lru_cache(maxsize=256)
def normalize(code: str) -> str:
    return code.strip().casefold()

def parse(line: str, *, delimiter: str) -> Sale:
    code, amount = line.rstrip("\n").split(delimiter)
    tenant = normalize(code)
    cents = int(amount)
    if not tenant or cents < 0:
        raise ValueError("invalid sale")
    return Sale(tenant, cents)

def totals(lines: Iterable[str]) -> Iterator[tuple[str, int]]:
    decode = partial(parse, delimiter="|")
    previous: str | None = None
    for tenant, group in groupby(map(decode, lines), key=attrgetter("tenant")):
        if previous is not None and tenant < previous:
            raise ValueError("expected normalized tenant order")
        previous = tenant
        yield tenant, sum(sale.cents for sale in group)

data = ["A|125", "a|75", "b|10", "c|9"]
pages = list(batched(totals(data), 2))
assert pages == [(("a", 200), ("b", 10)), (("c", 9),)]
print(pages, normalize.cache_info())
`),
      "The example uses a simple two-column format without quoting. Production input must be sorted by the normalized key using compatible ordering. Each group is fully reduced before advancing. Only the tiny test materializes all pages. A production sink should consume one page at a time.",
      "For n records, the streaming stage makes one pass. Excluding input storage, it retains the current group cursor, aggregate, bounded cache and output batch. Bound line length and numeric size at ingress too. Sorting the whole input in Python would change both the time and memory budgets."
    ],[
      "Late validation can fail after earlier pages have been emitted. Choose a transactional staging area or idempotent page identifiers if partial publication is unacceptable. groupby cannot recover earlier groups when an unsorted key reappears.",
      "lru_cache keeps its internal data structure coherent under concurrent use but duplicate work on simultaneous misses can occur. It is inappropriate for side effects, coroutine objects or one-shot generators. Inspect cache_info under real key distributions and remove caching when misses dominate.",
      "Deep recursion is a poor fit for unbounded streams because CPython does not eliminate tail calls. Repeated tuple concatenation can copy a growing prefix on every iteration. Prefer an iterative fold, a local list followed by tuple conversion or a specialized numerical kernel when profiling warrants it."
    ],[
      ask("A parallel rewrite produces different totals for the same records. Which assumptions would you verify?",
        "Check whether each group can span partitions and whether the merge operation is associative with an appropriate identity. Floating-point addition changes with order. Define rounding and use integer minor units where the currency contract allows. Compare partitioned output against a sequential reference."),
      ask("How would you process data too large to sort in memory when tenant order is not guaranteed?",
        "Choose an external merge sort, database aggregation or stable partitioning into bounded work units. Account for skew and disk limits. Checkpoint each partition and ensure replay cannot duplicate committed totals.")
    ])
  ]);
})();

