/* Python Field Guide · Module 2 · CPython 3.13
   Independent examples. Only the optional record benchmark needs attrs.
   Reading map: https://docs.python.org/3.13/reference/datamodel.html
   https://docs.python.org/3.13/howto/descriptor.html
   https://docs.python.org/3.13/library/typing.html
   https://typing.python.org/en/latest/spec/generics.html
   https://www.attrs.org/en/stable/examples.html */
(() => {
  "use strict";
  const py = (caption, code) => ({caption, code:code.trim(), lang:"python"});
  const output = (caption, code) => ({caption, code:code.trim(), lang:"text"});
  const table = (...rows) => ({table:rows});
  const ask = (question,...answer) => ({question,answer});
  const note = text => ({note:text});
  const h = heading => ({heading});
  const list = (...items) => ({list:items});
  const steps = (...items) => ({steps:items});
  const takeaway = (...items) => ({takeaway:items.length===1?items[0]:items});
  const glossary = (...pairs) => ({glossary:pairs});
  const ex = (number, title, difficulty, prompt, hint, solution) => ({exercise:{number,title,difficulty,prompt,hint,solution}});
  const quiz = (...items) => ({quiz:items});
  const mcq = (question, options, answer, explanation) => ({question, options, answer, explanation});
  const lesson = (...sections) => ({sections});

  PythonGuide.register(2, [
    // ================================================================
    // 1. Decorators
    // ================================================================
    lesson(
      // Section 1: Core mental model
      [
        "A **decorator** is a callable that receives a function or class right after Python finishes defining it and decides what object the original name will point to from then on. It can wrap the original in a new function, log it inside a registry and return it unchanged, or replace the class altogether.",
        "Think of a decorator like a **shipping label and protective sleeve** applied at the factory before a product leaves the building. A **registration decorator** sticks a barcode on the box and records it in a catalog — work happens once when the module loads. A **wrapping decorator** places the function inside an outer sleeve that intercepts every future call to time it, log it, or retry it.",
        "For a real endpoint or service function, keep **three separate contracts** in mind: **callers** care about accepted arguments and return values, **tooling** (like docs, IDEs, and web frameworks) cares about the visible signature, and **operators** care about which part of the operation is actually being measured. A careless wrapper can preserve two of these and silently break the third.",
        glossary(
          ["decorator", "A callable applied via `@expr` syntax immediately after a `def` or `class` statement; `name = expr(name)`."],
          ["wrapper", "A new function returned by a decorator that calls the original function while adding work before, after, or around it."],
          ["registry decorator", "A decorator that records a function or class in a shared collection (such as a `dict`) and returns the original object untouched."],
          ["functools.wraps", "A helper decorator applied to a wrapper so it copies metadata (`__name__`, `__qualname__`, `__annotations__`, type parameters) and links `__wrapped__` back to the original."],
          ["ParamSpec", "A typing parameter (`**P` in PEP 695 syntax) that captures a callable's full positional and keyword argument signature so wrappers preserve static types."],
          ["descriptor", "An object whose `__get__` method customizes attribute access; normal Python functions are descriptors so methods automatically receive `self`."]
        ),
        note("**Python 3.13 / PEP 695 note:** You can write generic decorators concisely using inline type parameter syntax such as `def timed[**P, R](...)` instead of declaring module-level `ParamSpec` and `TypeVar` objects. `functools.wraps` in modern Python also copies `__type_params__` automatically.")
      ],
      // Section 2: Under the hood
      [
        h("Evaluation order for stacked decorators"),
        "When several decorators are stacked above a function, Python does **not** run them in a single top-to-bottom or bottom-to-top pass. It splits evaluation into two phases:",
        steps(
          "**Evaluate decorator expressions top to bottom.** Any factory calls like `@timed(\"quote\")` or `@retry(3)` run first from the top line downward to produce callable decorator objects.",
          "**Execute the `def` or `class` statement** to build the original function or class object.",
          "**Apply the decorators bottom to top.** The innermost decorator (closest to `def`) wraps the original first, and each decorator above it receives the result of the one below."
        ),
        "With `@measure` above `@retry`, `measure` wraps the retrying wrapper, so a single timing covers all retries and sleeps. Swap them (`@retry` above `@measure`) and each individual attempt gets its own timing sample.",
        h("Methods, descriptors, and @classmethod"),
        "An ordinary wrapper created with `def invoke(...)` is a Python **function object**, which automatically defines `__get__`. That means when it lives on a class, accessing `obj.method` binds `self` just like an undecorated method. If you instead return a custom callable class instance (defining `__call__` without `__get__`), calling it as a method can lose `self`.",
        "When stacking with `@classmethod` (or `@staticmethod`), put your custom decorator **below** `@classmethod` so it wraps the underlying function first, and let `@classmethod` sit on the outside to expose the class-binding descriptor.",
        h("What each decorator mechanism preserves"),
        table(
          ["Mechanism", "What it preserves", "Where it stops"],
          ["`functools.wraps`", "Metadata such as `__qualname__`, annotations, type parameters, and the `__wrapped__` chain", "The wrapper retains its own code object and calling convention."],
          ["`inspect.signature`", "By default follows `__wrapped__` to expose the original parameters", "Use `follow_wrapped=False` to inspect the actual wrapper."],
          ["`ParamSpec` and return type", "Static relationship between the input and returned callable, including keyword parameters", "No argument validation occurs at runtime."],
          ["Class decorator", "Receives a constructed class after creation hooks", "Returning a replacement can invalidate earlier registry entries."]
        ),
        h("Typing wrappers with PEP 695"),
        "The PEP 695 notation `**P` introduces a `ParamSpec`. Inside the wrapper signature, `P.args` and `P.kwargs` represent the two halves of the exact same argument list — you must always use them together. If your decorator **adds** or **removes** a leading parameter (for example, injecting a `Context` object), plain `ParamSpec` is not enough; you typically need `Callable[Concatenate[Context, P], R]`."
      ],
      // Section 3: Worked example & walkthrough
      [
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
        h("How latency.py works step by step"),
        steps(
          "**Bounded storage:** `deque(maxlen=1024)` keeps only the most recent 1,024 measurements so memory stays flat even in a long-running service. In production, a background exporter drains samples outside the request hot path.",
          "**Decorator factory:** `timed(\"quote\")` returns `decorate`, which receives `quote` as `fn`. The PEP 695 `[**P, R]` signature tells static type checkers that the returned function accepts the exact same arguments and returns the same type as `fn`.",
          "**Exception-safe timing:** `ok` starts as `False` and flips to `True` only if `fn(...)` returns normally. The `finally` block records duration and outcome whether `quote` succeeds or raises `ValueError`, without swallowing the error.",
          "**Inspectable signature:** Because of `@wraps(fn)`, `signature(quote)` prints `(cents: int, *, quantity: int = 1) -> int`, matching the original function. Passing `follow_wrapped=False` reveals the wrapper's actual `(*args, **kwargs)` signature."
        ),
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
`),
        "In `catalog.py`, `published` does **no wrapping** at all. It validates that the fully qualified name is not already registered, inserts `InvoiceCreated` into `catalog`, and returns `cls` untouched. The generic parameter `[T]` ensures callers and type checkers still see the exact `InvoiceCreated` type rather than a generic `type[object]`."
      ],
      // Section 4: Common pitfalls & trade-offs
      [
        h("Mistakes that break callers or telemetry"),
        list(
          "**Wrapping `async def` with a synchronous wrapper:** Calling a coroutine function returns a coroutine object immediately without running its body. A synchronous `try`/`finally` records \"success\" in microseconds before the awaited work even starts. Use an `async def` wrapper that `await`s the call inside `try`/`finally`.",
          "**Timing generator functions at call time:** Calling a generator function only returns the generator object. To measure real work, you must wrap iteration, consumption, and closing.",
          "**Letting the `finally` block mask real errors:** If your metrics exporter raises inside `finally`, Python discards the original application exception and replaces it with the exporter failure. Catch and contain telemetry errors at the boundary.",
          "**Recording raw arguments in telemetry or logs:** Storing `args` and `kwargs` can leak secrets (passwords, tokens) and keep huge request objects pinned in memory long after the call finishes.",
          "**Ignoring duplicate registrations during hot reload:** Reloading a module re-executes decorators. Without an explicit policy (reject, overwrite, or deduplicate), registries either crash unexpectedly or accumulate stale entries."
        ),
        h("Design trade-offs"),
        list(
          "**`@wraps` vs. signature accuracy:** If a wrapper genuinely alters the accepted arguments (for example, adding a `timeout` keyword or stripping a dependency), blindly copying metadata with `@wraps` can mislead frameworks that inspect signatures.",
          "**Function wrappers vs. callable classes:** Function wrappers bind `self` automatically on classes via descriptor protocol. Callable classes are handy for complex state, but you must implement `__get__` if they are ever used as methods."
        )
      ],
      // Section 5: Key takeaways & checkpoints
      [
        takeaway(
          "Decorators run once at **definition time**; wrappers run on **every call**. Separate registration from per-call interception.",
          "Stacked decorators evaluate expressions **top to bottom** and apply the resulting callables **bottom to top** — ordering changes what gets timed, cached, or retried.",
          "Use `@wraps` and PEP 695 `[**P, R]` to preserve both runtime metadata and static type signatures, and always handle async functions and generators with matching wrappers.",
          "Keep `finally` blocks safe: never let telemetry failures mask real errors, and avoid holding raw argument graphs in memory."
        ),
        h("Check your understanding"),
        ask("A cached endpoint reports 8 ms average but most users see under 1 ms. Which order would you inspect?",
          "A timer placed **inside** the cache (`@cache` above `@timed`) only runs on cache misses, so it reports slow computation time while completely hiding fast cache hits.",
          "Put a request timer **outside** the cache to measure what users experience, keep a second timer around the actual computation, and tag hits vs. misses with bounded labels. Compare both distributions over the same request population."
        ),
        ask("A framework injects a parameter twice after a decorator change. Why might wraps make this worse?",
          "The wrapper may already consume or transform the dependency parameter, yet `@wraps` sets `__wrapped__` so `inspect.signature` still reports the original function's full signature.",
          "The framework reads the forwarded signature, assumes the parameter is still needed, and injects it a second time. Expose the true accepted signature deliberately (or separate injection into an explicit adapter) and verify both `inspect.signature` and actual dispatch."
        )
      ],
      // Section 6: Practice exercises
      [
        ex(1, "Stacking Order Explorer", "Easy",
          "Write two simple decorators, `@outer` and `@inner`, that print a message **when applied** (at definition time) and **before/after** each call. Stack them on a function `greet(name)` and predict the exact order of lines printed when the module loads and when `greet(\"Ada\")` runs.",
          "Remember the two-phase rule: decorator expressions evaluate top to bottom, the function is created, and decorators are applied bottom to top. At call time, the outermost wrapper runs first.",
          [
            py("stacking_order.py",`
def make_logger(label: str):
    print(f"1. evaluate factory: {label}")
    def decorate(fn):
        print(f"2. apply decorator: {label}")
        def wrapper(*args, **kwargs):
            print(f"3. enter: {label}")
            result = fn(*args, **kwargs)
            print(f"4. exit: {label}")
            return result
        return wrapper
    return decorate

@make_logger("outer")
@make_logger("inner")
def greet(name: str) -> str:
    print(f"   body: hi {name}")
    return f"hi {name}"

print("--- calling ---")
greet("Ada")
`),
            "Factory evaluation runs top to bottom (`outer`, then `inner`). Application runs bottom to top (`inner`, then `outer`). At call time, execution enters `outer`, enters `inner`, runs the body, exits `inner`, and finally exits `outer`."
          ]
        ),
        ex(2, "Typed Retry Decorator with Call Counter", "Medium",
          "Write a PEP 695-typed decorator factory `retry[**P, R](attempts: int)` that retries a synchronous function up to `attempts` times when it raises `RuntimeError`, re-raises the final error if all attempts fail, and preserves the wrapped function's signature with `@wraps`. Test it with a flaky function that fails twice before succeeding.",
          "Validate `attempts >= 1` up front in the factory. Inside the wrapper, loop `for attempt in range(1, attempts + 1)` and re-raise only when `attempt == attempts`.",
          [
            py("retry_decorator.py",`
from collections.abc import Callable
from functools import wraps
from inspect import signature

def retry[**P, R](attempts: int) -> Callable[[Callable[P, R]], Callable[P, R]]:
    if attempts < 1:
        raise ValueError("attempts must be >= 1")
    def decorate(fn: Callable[P, R]) -> Callable[P, R]:
        @wraps(fn)
        def wrapper(*args: P.args, **kwargs: P.kwargs) -> R:
            for attempt in range(1, attempts + 1):
                try:
                    return fn(*args, **kwargs)
                except RuntimeError:
                    if attempt == attempts:
                        raise
            raise AssertionError("unreachable")
        return wrapper
    return decorate

calls = 0

@retry(3)
def fetch(item: str) -> str:
    global calls
    calls += 1
    if calls < 3:
        raise RuntimeError("transient outage")
    return f"ok:{item}"

assert fetch("widget") == "ok:widget"
assert calls == 3
assert str(signature(fetch)) == "(item: str) -> str"
`),
            "The decorator factory checks `attempts >= 1` once at decoration time. Each call gets up to 3 tries on `RuntimeError` while letting unrelated exceptions (like `ValueError`) propagate immediately. `@wraps` keeps `signature(fetch)` identical to the original."
          ]
        ),
        ex(3, "Async Timing Decorator with Safe Exporter", "Challenging",
          "Adapt the `timed` decorator from `latency.py` so it correctly times `async def` functions **including awaited suspension time**, records `(operation, ok, elapsed_ns)` using an injected `record` callback, and ensures an exception thrown by `record` never hides the real application exception.",
          "Return an `async def invoke` wrapper that uses `await fn(*args, **kwargs)` inside `try`/`finally`. Inside `finally`, wrap the call to `record(...)` in its own `try`/`except Exception` block.",
          [
            py("async_timed.py",`
import asyncio
from collections.abc import Awaitable, Callable
from functools import wraps
from time import perf_counter_ns

type Recorder = Callable[[str, bool, int], None]

def async_timed[**P, R](
    operation: str,
    record: Recorder,
) -> Callable[[Callable[P, Awaitable[R]]], Callable[P, Awaitable[R]]]:
    def decorate(fn: Callable[P, Awaitable[R]]) -> Callable[P, Awaitable[R]]:
        @wraps(fn)
        async def invoke(*args: P.args, **kwargs: P.kwargs) -> R:
            start = perf_counter_ns()
            ok = False
            try:
                result = await fn(*args, **kwargs)
                ok = True
                return result
            finally:
                elapsed = perf_counter_ns() - start
                try:
                    record(operation, ok, elapsed)
                except Exception:
                    pass  # Never mask the application's exception
        return invoke
    return decorate

events: list[tuple[str, bool, int]] = []

def flaky_recorder(op: str, ok: bool, ns: int) -> None:
    events.append((op, ok, ns))
    raise OSError("exporter down")

@async_timed("load_user", flaky_recorder)
async def load_user(user_id: int) -> str:
    await asyncio.sleep(0.01)
    if user_id < 0:
        raise ValueError("bad id")
    return f"user-{user_id}"

async def main() -> None:
    assert await load_user(7) == "user-7"
    try:
        await load_user(-1)
    except ValueError as err:
        assert str(err) == "bad id"
    else:
        raise AssertionError("ValueError was masked")
    assert [ok for _, ok, _ in events] == [True, False]
    assert events[0][2] >= 5_000_000  # Measured real await time

asyncio.run(main())
`),
            "Because `invoke` is `async def` and awaits `fn`, the timer spans the entire coroutine execution including `await asyncio.sleep(0.01)`. Isolating the `record` call inside its own `try`/`except` guarantees the caller still receives the original `ValueError` even when the exporter fails."
          ]
        )
      ],
      // Section 7: Multiple-choice questions
      [
        quiz(
          mcq("You stack `@timed` above `@retry` on a flaky function `fetch`. What does a single sample recorded by `@timed` measure?",
            [
              "Only the final successful call to `fetch`, excluding failed attempts",
              "The total duration of the call including all retries and any sleeps between them",
              "Each retry attempt as a separate sample",
              "Only the time spent inside `@retry`'s decorator factory at import time"
            ],
            1,
            "Decorators apply bottom to top, so `@retry` wraps `fetch` first and `@timed` wraps the retrying function. One call enters `@timed`, runs all retry attempts and sleeps inside `@retry`, and then exits `@timed`."
          ),
          mcq("A developer calls `inspect.signature(quote)` on a function decorated with `@wraps(fn)`. Why does it show `(cents: int, *, quantity: int = 1) -> int` instead of `(*args, **kwargs)`?",
            [
              "`inspect.signature` follows the `__wrapped__` attribute set by `@wraps` by default",
              "Python compiles the wrapper with the original function's bytecode",
              "`@wraps` validates and rewrites the wrapper's parameter list at runtime",
              "PEP 695 `ParamSpec` automatically modifies `invoke.__code__`"
            ],
            0,
            "`@wraps` links `invoke.__wrapped__` to `fn`, and `inspect.signature` follows that chain unless you pass `follow_wrapped=False`."
          ),
          mcq("Why does wrapping an `async def` function with a **synchronous** `timed` wrapper produce misleading latency metrics?",
            [
              "It raises a `TypeError` before the coroutine can start",
              "It causes the coroutine to run on a separate background thread",
              "Calling an `async def` function returns a coroutine object immediately, so `finally` records success before the body runs",
              "`perf_counter_ns()` cannot be called inside an event loop"
            ],
            2,
            "A synchronous wrapper only times creating the coroutine object. The coroutine body does not execute until awaited, so an `async def` wrapper is required."
          ),
          mcq("Which statement about using a custom callable class (with `__call__`, no `__get__`) as a method decorator is true?",
            [
              "It is identical in every way to a function wrapper",
              "It automatically rejects duplicate registrations during module reload",
              "It prevents `functools.wraps` from copying `__qualname__`",
              "When accessed on an instance, it will not bind `self` automatically because it lacks descriptor `__get__` behavior"
            ],
            3,
            "Ordinary Python functions implement `__get__`, which binds `self` on attribute access. A custom callable class without `__get__` stays unbound when accessed on an instance."
          )
        )
      ]
    ),

    // ================================================================
    // 2. Generators and iterators
    // ================================================================
    lesson(
      // Section 1: Core mental model
      [
        "An **iterable** is a container or source you can ask for a fresh cursor. An **iterator** is that cursor — once it moves forward, it cannot rewind. A **generator** is a convenient way to build an iterator whose execution **pauses** at each `yield` and resumes right where it left off.",
        "Think of an **iterable** as a **printed book**, an **iterator** as a **single bookmark** moving strictly forward page by page, and a **generator** as a **storyteller who reads one chapter, pauses to wait for your signal, and remembers every character's name** when you ask for the next chapter. Knowing which one you hold tells you whether a retry can start over, resume at a checkpoint, or silently read zero items.",
        "Pull-based (lazy) pipelines naturally cap how fast producers run when consumers slow down. Still, remember that \"lazy\" does not mean \"zero memory\": your memory budget always includes the largest single record, any in-flight batches, and whatever local variables suspended generator frames are holding onto.",
        glossary(
          ["iterable", "Any object supporting `iter(obj)` (typically via `__iter__`) that can supply an iterator."],
          ["iterator", "An object whose `__iter__` returns `self` and whose `__next__` returns the next item or raises `StopIteration` when exhausted."],
          ["generator", "A function containing `yield` that returns a generator object — a stateful iterator with a resumable stack frame."],
          ["yield from", "Syntax that delegates iteration, `send`, `throw`, and `close` to a sub-generator and captures its final `return` value."],
          ["GeneratorExit", "The special exception injected into a paused generator by `.close()` so its `finally` blocks can clean up."],
          ["PEP 479", "The Python rule that converts an uncaught `StopIteration` raised inside a generator body into a `RuntimeError`."]
        ),
        note("**Python 3.13 note:** Generator frames suspend and resume through `YIELD_VALUE` and `RESUME` bytecode instructions. Starting in Python 3.13, `g.close()` can also return the generator's `return` value if the generator explicitly catches `GeneratorExit` and returns a value. Still, keep critical persistence independent of that return value.")
      ],
      // Section 2: Under the hood
      [
        h("The iteration protocol"),
        "When you call `iter(source)`, Python normally calls `source.__iter__()`. An iterator returns `self` from `__iter__` and advances via `__next__` until raising `StopIteration`. Once exhausted, a well-behaved iterator stays exhausted — subsequent `next()` calls keep raising `StopIteration`.",
        "Calling a generator function does **not** run its body. It returns a generator object whose resumable frame preserves local variables, the instruction pointer, and any active `try`/`finally` or `with` cleanup regions using `YIELD_VALUE` and `RESUME`.",
        h("Two-way communication with generators"),
        table(
          ["Operation", "Control transfer"],
          ["`next(g)` / `g.send(None)`", "Start or resume. Sending a non-`None` value before the first suspension raises `TypeError`."],
          ["`g.send(value)`", "The suspended `yield` expression evaluates to `value`. The caller receives the next yielded item."],
          ["`g.throw(error)`", "Raise an exception at the suspension point. The generator can handle it and yield again."],
          ["`g.close()`", "Inject `GeneratorExit` into a suspended generator. Yielding during close raises `RuntimeError`."],
          ["`result = yield from child`", "Delegate iteration and supported control operations. A normal child return supplies `result` through `StopIteration.value`."]
        ),
        h("Why yield from beats a plain forwarding loop"),
        "Writing `for item in child: yield item` looks similar, but it drops three crucial capabilities: it loses the child's `return` value, it ignores `.send(value)` replies from the caller, and it fails to forward `.throw(error)` or `.close()` cleanly. `yield from` wires the caller directly to the sub-generator across all of those operations."
      ],
      // Section 3: Worked example & walkthrough
      [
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
        h("Step-by-step walkthrough"),
        steps(
          "**Type signature:** `Generator[bytes, Decision | None, int]` declares all three channels — yields `bytes`, receives `Decision | None` via `.send()`, and returns an `int` count on completion.",
          "**Starting the feed:** `next(feed)` advances into `stream`, delegates via `yield from records(source)`, pauses at `decision = yield payload`, and hands `b\"A\"` to the caller.",
          "**Injecting an exception:** `feed.throw(TemporaryFailure())` raises right at the paused `yield`. `records` catches it, sets `decision = \"retry\"`, loops to attempt 2, and yields `b\"A\"` again.",
          "**Acknowledging and advancing:** `feed.send(\"ack\")` resumes with `decision == \"ack\"`, increments `committed` to 1, breaks out of the retry loop, and yields `b\"B\"`.",
          "**Retry and finish:** `feed.send(\"retry\")` re-yields `b\"B\"`. The final `feed.send(\"ack\")` finishes the loop; `records` returns `2` to `count` inside `stream`, which logs `\"acknowledged=2\"`, runs `finally` to log `\"closed\"`, and raises `StopIteration(2)`."
        ),
        "Notice `contextlib.closing(...)`: if the consumer exited early with `break` or an exception, `closing` guarantees `feed.close()` runs so the `finally` block still executes. In a real durable consumer, persist an offset only after a successful idempotent write — this local counter demonstrates delegation and would not survive a process restart."
      ],
      // Section 4: Common pitfalls & trade-offs
      [
        h("Common mistakes with generators and iterators"),
        list(
          "**Raising `StopIteration` inside a generator (PEP 479):** If you write `next(other_iter)` inside a generator and it runs out unexpectedly, Python turns that `StopIteration` into a `RuntimeError` so it cannot silently end the outer generator early. Use `return` for normal completion and `next(iterator, sentinel)` for expected short reads — picking a sentinel distinct from valid payloads.",
          "**Retaining heavy buffers across `yield`:** A suspended generator keeps all local variables alive, including large byte buffers from the previous iteration, until it advances or closes.",
          "**Returning a generator over a closed resource:** If you open a file in a `with` block and `yield` lines lazily from outside that block (or return the generator after exiting `with`), iteration fails later with `ValueError: I/O operation on closed file`.",
          "**Calling `.send(value)` before priming:** A brand-new generator has not reached any `yield` expression yet. Sending anything other than `None` on the first step raises `TypeError`.",
          "**Assuming iterators are replayable:** Passing a single-use iterator into a retry loop silently processes zero records on attempt 2."
        ),
        h("Operational trade-offs"),
        list(
          "**`itertools.tee` vs. explicit queues:** `tee` looks effortless for splitting a stream, but it buffers every item between the fastest and slowest consumer. A stalled branch can silently blow up RAM.",
          "**Manual cleanup vs. `closing()`:** Relying on garbage collection to trigger `GeneratorExit` delays resource release and behaves unpredictably when exceptions create reference cycles. Always test early exit, exceptions, empty input, and attempt exhaustion."
        )
      ],
      // Section 5: Key takeaways & checkpoints
      [
        takeaway(
          "An **iterable** produces fresh cursors; an **iterator** is a one-way cursor; a **generator** packages an iterator with a paused execution frame.",
          "Use `yield from` instead of a manual `for` loop when you need to forward `.send()`, `.throw()`, `.close()`, and capture a sub-generator's `return` value.",
          "Never let a raw `StopIteration` escape inside a generator (PEP 479) — use `return` to end normally and `next(it, sentinel)` for short reads.",
          "Always own resource lifetimes explicitly with `closing(...)` or `try`/`finally` and measure buffer lag when fanning out streams."
        ),
        h("Check your understanding"),
        ask("A retry logs success after processing zero records. How can a healthy data source produce this?",
          "The first attempt exhausted a single-use iterator. When the retry ran over the same object, `__next__` immediately raised `StopIteration`, so the loop finished cleanly with zero errors and zero work.",
          "Accept a factory function that creates a fresh iterator starting from a durable offset, or explicitly require a replayable sequence. Always track and log records read and committed separately."
        ),
        ask("A streaming pipeline runs out of memory after adding a second analytics consumer. What changed?",
          "`itertools.tee` keeps an in-memory buffer of every item read by the fast consumer that the slow analytics consumer has not yet requested.",
          "If the second consumer stalls or runs much slower, that buffer grows without bound. Bound the lag with fixed-size queues, combine both calculations into a single pass, or spool to durable storage — and monitor the gap between consumer positions."
        )
      ],
      // Section 6: Practice exercises
      [
        ex(1, "Replayable Factory vs. Single-Use Iterator", "Easy",
          "Write a function `count_matching(make_items, predicate)` that accepts a **zero-argument factory** returning an iterable (rather than a raw iterator), runs up to two passes if the first pass raises `ValueError`, and returns the count of matching items. Demonstrate that calling it with a generator factory succeeds on retry even after the first pass fails mid-stream.",
          "Call `make_items()` inside the retry loop so each attempt gets a fresh iterator from the start.",
          [
            py("retry_factory.py",`
from collections.abc import Callable, Iterable

def count_matching[T](
    make_items: Callable[[], Iterable[T]],
    predicate: Callable[[T], bool],
) -> int:
    for attempt in range(2):
        try:
            count = 0
            for item in make_items():
                if attempt == 0 and item == "poison":
                    raise ValueError("transient glitch")
                if predicate(item):
                    count += 1
            return count
        except ValueError:
            if attempt == 1:
                raise
    raise AssertionError("unreachable")

def fresh_stream() -> Iterable[str]:
    yield from ("ok", "poison", "ok", "skip")

assert count_matching(fresh_stream, lambda s: s == "ok") == 2
`),
            "Because `count_matching` invokes `make_items()` inside each retry attempt, the second pass receives a brand-new generator instead of an exhausted cursor, so it correctly sees all 4 items and counts 2 matches."
          ]
        ),
        ex(2, "Two-Way Running Average Generator", "Medium",
          "Create a generator `running_average()` typed as `Generator[float, float | None, float]` that yields the current average each time a caller sends a number (starting at `0.0`), skips updates when sent `None`, and returns the final average when sent a sentinel or handled cleanly via `StopIteration`. Verify it with `next()`, `.send()`, and `closing()`.",
          "Prime with `next(gen)` to get `0.0`. Loop waiting on `value = yield avg`; if `value is None`, keep `avg` unchanged; otherwise update `total` and `count` and recompute `avg`.",
          [
            py("running_avg.py",`
from collections.abc import Generator
from contextlib import closing

def running_average() -> Generator[float, float | None, float]:
    total = 0.0
    count = 0
    avg = 0.0
    while True:
        value = yield avg
        if value is None:
            continue
        total += value
        count += 1
        avg = total / count

with closing(running_average()) as gen:
    assert next(gen) == 0.0
    assert gen.send(10.0) == 10.0
    assert gen.send(20.0) == 15.0
    assert gen.send(None) == 15.0
    assert gen.send(30.0) == 20.0
`),
            "`next(gen)` primes the generator up to `value = yield avg` and yields `0.0`. Each `.send(number)` feeds `value`, updates the running totals, loops back to `yield avg`, and returns the new average. Sending `None` queries the current average without mutating state."
          ]
        ),
        ex(3, "PEP 479-Safe Pair Chunker with yield from", "Challenging",
          "Write a generator `pairs[T](source: Iterable[T])` that yields consecutive 2-tuples `(a, b)` from any iterable without triggering PEP 479 `RuntimeError` when the source has an odd number of items (drop or flag the trailing item using a unique sentinel). Wrap it in `audit_pairs` using `yield from` so it logs how many pairs were emitted and always appends `\"done\"` on close — even when the caller breaks early.",
          "Use `sentinel = object()` with `next(it, sentinel)` to read `a` and `b` safely. Return the emitted pair count from `pairs`, and collect it in `audit_pairs` via `count = yield from pairs(source)` inside `try`/`finally`.",
          [
            py("safe_pairs.py",`
from collections.abc import Generator, Iterable
from contextlib import closing

_END = object()

def pairs[T](source: Iterable[T]) -> Generator[tuple[T, T], None, int]:
    it = iter(source)
    emitted = 0
    while True:
        first = next(it, _END)
        if first is _END:
            return emitted
        second = next(it, _END)
        if second is _END:
            return emitted
        emitted += 1
        yield (first, second)  # type: ignore[misc]

def audit_pairs[T](source: Iterable[T], log: list[str]) -> Generator[tuple[T, T], None, int]:
    try:
        count = yield from pairs(source)
        log.append(f"emitted={count}")
        return count
    finally:
        log.append("done")

log_full: list[str] = []
with closing(audit_pairs([1, 2, 3, 4, 5], log_full)) as g:
    assert list(g) == [(1, 2), (3, 4)]
assert log_full == ["emitted=2", "done"]

log_early: list[str] = []
with closing(audit_pairs([1, 2, 3, 4], log_early)) as g:
    assert next(g) == (1, 2)
assert log_early == ["done"]
`),
            "Using `_END = object()` with `next(it, _END)` prevents an inner `StopIteration` from triggering a PEP 479 `RuntimeError`. On full consumption, `yield from` captures `emitted=2`; on early exit, `closing()` injects `GeneratorExit` so `finally` still records `\"done\"`."
          ]
        )
      ],
      // Section 7: Multiple-choice questions
      [
        quiz(
          mcq("What happens when you call `g.send(\"ack\")` on a newly created generator before calling `next(g)` or `g.send(None)`?",
            [
              "Python raises `TypeError` because the generator has not started yet",
              "The generator stores `\"ack\"` and uses it for the first `yield`",
              "The generator skips directly to its `return` statement",
              "Python raises `StopIteration` with value `\"ack\"`"
            ],
            0,
            "A freshly created generator is paused before its first line of code — there is no active `yield` expression waiting to receive a value. You must prime it with `next(g)` or `g.send(None)` first."
          ),
          mcq("Why does `delivery.py` use `count = yield from records(source)` instead of `for item in records(source): yield item`?",
            [
              "`yield from` runs the inner generator on a separate OS thread",
              "`yield from` automatically retries failed records without a loop",
              "`yield from` forwards `.send()`, `.throw()`, and `.close()` directly and captures the sub-generator's `return` value",
              "A plain `for` loop raises `SyntaxError` inside a `try`/`finally` block"
            ],
            2,
            "A manual `for` loop only pulls values forward — it breaks two-way `.send()`/`.throw()`/`.close()` delegation and discards `StopIteration.value` returned by the child generator."
          ),
          mcq("Under PEP 479, what happens if an uncaught `StopIteration` is raised inside a generator body (for example, by calling bare `next(sub_iter)`)?",
            [
              "It silently pauses the generator until the next call",
              "It terminates the generator cleanly with return value `None`",
              "It restarts the generator from its first line",
              "Python converts it into a `RuntimeError`"
            ],
            3,
            "PEP 479 prevents accidental `StopIteration` from masquerading as normal generator exhaustion by converting it into a `RuntimeError`. Always pass a sentinel to `next()` or use `return`."
          ),
          mcq("You split one fast data stream into two consumers using `itertools.tee`. Consumer A finishes quickly while Consumer B pauses for ten minutes. What is the main risk?",
            [
              "Consumer A immediately blocks and raises `TimeoutError`",
              "`tee` buffers every unread item in memory for Consumer B, potentially exhausting RAM",
              "Consumer B automatically skips ahead and drops the missed items",
              "Python switches both consumers to single-threaded polling"
            ],
            1,
            "`itertools.tee` cannot rewind the underlying iterator, so it must buffer every item between the leading and trailing consumers until the slow branch catches up."
          )
        )
      ]
    ),

    // ================================================================
    // 3. Closures
    // ================================================================
    lesson(
      // Section 1: Core mental model
      [
        "A **closure** is a function paired with references to variables from the enclosing function scope where it was created. Even after the outer function finishes and returns, the inner function can still read — and with `nonlocal`, update — those captured bindings.",
        "Think of a closure like a **backpack of sticky-note pointers**, not a photocopy. If two inner functions share the same outer variable, they are both looking at the **same sticky note** in the same backpack. When that variable changes later, both functions see the new value the moment they run. That is great for shared state (like a `spend` / `balance` pair) and a classic trap inside loops.",
        "Whenever you create a closure, choose deliberately between three capture styles: a **live binding** (tracks later updates), a **snapshot of a reference** (like a default argument `r=r`, still pointing at the same mutable object), or a **snapshot of an immutable value** (such as a `str` or `int`).",
        glossary(
          ["closure", "A function object that retains references to variables from an enclosing function scope via cell objects."],
          ["cell", "A tiny mutable container object created by CPython that lets an outer function and inner closures share the same variable binding."],
          ["free variable", "A variable used inside an inner function that is neither local to it nor a global; listed in `fn.__code__.co_freevars`."],
          ["nonlocal", "A statement declaring that assignment inside a nested function updates the enclosing function's binding rather than creating a new local."],
          ["late binding", "The rule that closures look up a free variable's **current** value when called, not the value it held when the closure was defined."]
        ),
        note("**CPython 3.13.5 note:** Compiled bytecode shows free variables loaded via `LOAD_DEREF` and updated via `STORE_DEREF` after `COPY_FREE_VARS` sets up the function frame. Always use `__code__.co_freevars` (not raw bytecode slot numbers) to map variable names to cells.")
      ],
      // Section 2: Under the hood
      [
        h("Cells, co_cellvars, and co_freevars"),
        "When Python compiles nested functions and notices an inner function referencing an outer local variable, the compiler promotes that variable into a **cell object** instead of leaving it purely on the outer call stack (which disappears when the outer function returns).",
        list(
          "**Outer function (`co_cellvars`):** Lists the local variable names that are shared with nested functions.",
          "**Inner function (`co_freevars`):** Lists the enclosing variable names it needs to read or update.",
          "**`fn.__closure__`:** Holds the tuple of actual cell objects for that specific function instance (or `None` if there are no free variables). Calling the outer function twice normally creates **independent** cells for each call."
        ),
        h("Reading bytecode for a closure"),
        "`LOAD_DEREF` reads the current object stored inside a cell, and `STORE_DEREF` replaces what the cell points to. Adding `nonlocal remaining` lets an inner function rebind `remaining`. In contrast, mutating an already captured list (like `items.append(x)`) does **not** rebind the name `items`, so it needs no `nonlocal` keyword. Module-level globals are resolved via global lookup and do not appear in `__closure__`.",
        output("CPython 3.13.5 · inner predicate returning cost <= limit",`
COPY_FREE_VARS    1
RESUME            0
LOAD_FAST         0 (cost)
LOAD_DEREF        1 (limit)
COMPARE_OP       42 (<=)
RETURN_VALUE
`),
        "Notice that `LOAD_DEREF` uses operand `1` because slot `0` in this frame belongs to the parameter `cost`. Bytecode operands index the interpreter's fast-local/cell frame array — they are **not** direct indices into `__closure__`."
      ],
      // Section 3: Worked example & walkthrough
      [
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
        h("Walking through budgets.py"),
        steps(
          "**Independent cells per call:** `budget(10)` runs twice, creating two separate `(remaining, lock)` cell pairs. Spending from `east` never affects `west`.",
          "**Shared cells within one call:** `spend` and `balance` come from the same `budget(10)` call, so they share the exact same `remaining` and `lock` cells. Both synchronize on `lock` so checks and decrements are atomic across threads.",
          "**Rebinding with `nonlocal`:** `remaining -= cost` reassigns the integer binding, so `spend` requires `nonlocal remaining`. `lock` is only entered with `with lock:`, never rebound.",
          "**Introspection:** `east.__code__.co_freevars` includes `('lock', 'remaining')`, and `dis.get_instructions(east)` shows both `LOAD_DEREF` and `STORE_DEREF` operating on those cells."
        ),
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
        "In `callbacks`, the list comprehension creates **one** `region` binding that updates on each iteration. Both lambdas point to that same cell, so when called afterward they both read `\"south\"`. Two clean fixes exist: a **factory function** (`capture`) creates a fresh local parameter per call without exposing extra arguments, while a **default argument** (`lambda r=r: r`) evaluates `r` immediately at definition time and makes the captured value visible in the signature (and overridable by callers)."
      ],
      // Section 4: Common pitfalls & trade-offs
      [
        h("Common closure pitfalls"),
        list(
          "**Late binding in loops and comprehensions:** Creating callbacks inside a `for` loop that reference the loop variable causes every callback to observe the variable's **final** value when executed later.",
          "**Retaining giant object graphs accidentally:** A long-lived callback registered on an event bus that references `self` keeps the entire service object (and everything attached to it) alive in memory. Capture small immutable IDs, unregister on shutdown, or use `weakref.WeakMethod` when ownership lives elsewhere.",
          "**Confusing default-argument snapshots with deep copies:** `lambda items=items: ...` freezes the *reference* to the list, not its contents. If someone mutates `items` later, the callback still sees the mutation.",
          "**Inspecting cell contents carelessly in logs:** Diagnostic code that dumps cell values can accidentally leak secrets or credentials. Log cell names and types only."
        ),
        h("Concurrency, serialization, and design trade-offs"),
        list(
          "**Not an isolation boundary:** Threads sharing a closure share its cells (so you need a `Lock` like in `budgets.py`). Separate OS processes created with `multiprocessing` do **not** share subsequent mutations to cells.",
          "**Nested functions cannot be pickled normally:** Ordinary `pickle` looks up objects by module-level import path. Use a module-level callable or small dataclass for spawned worker processes.",
          "**Closure vs. class:** Closures shine for tiny 1–2 function helpers. Once state needs lifecycle methods, persistence, several operations, or clean `repr()` debugging, a class is clearer and easier to maintain."
        )
      ],
      // Section 5: Key takeaways & checkpoints
      [
        takeaway(
          "Closures capture **variable bindings (cells)**, not snapshots — multiple closures created in the same scope share live updates.",
          "Inspect `fn.__code__.co_freevars` and `fn.__closure__` to reason about captured state; `LOAD_DEREF`/`STORE_DEREF` read and update cells.",
          "Avoid late-binding loop bugs by passing the loop variable into a **factory function**, using `functools.partial`, or capturing it as a default argument.",
          "Closures are not process-safe or picklable, and capturing `self` can leak large object graphs — switch to a class when state grows complex."
        ),
        h("Check your understanding"),
        ask("Every delayed alert went to the last tenant in a loop. Why did immediate tests pass?",
          "If a test calls each callback *inside* the loop right after creating it, the loop variable still holds the current tenant's ID, masking the late-binding bug.",
          "Build the entire callback list first, then invoke them later (ideally in shuffled order). Fix it by binding each tenant ID per iteration via a factory function or `functools.partial`."
        ),
        ask("When would you replace the budget closure with a class?",
          "Choose a class when the state needs explicit lifecycle methods (like `reset()` or `close()`), serialization/pickling, several related operations, or a clear debugging `repr()`.",
          "Keep the exact same thread-safety boundary (the `Lock`) and write tests against the public behavior rather than inspecting internal cells."
        )
      ],
      // Section 6: Practice exercises
      [
        ex(1, "Fix a Late-Binding Multiplier List", "Easy",
          "The function `make_multipliers(n)` currently uses `[lambda x: x * i for i in range(n)]`, which returns functions that all multiply by `n - 1`. Fix it using (a) a factory function and (b) `functools.partial`, and verify both return `[0, 10, 20, 30]` when called with `10` for `n = 4`.",
          "With a factory function, pass `i` as a parameter so each call creates its own binding. With `functools.partial`, define `def mul(factor, x): return x * factor` and bind `factor=i`.",
          [
            py("fix_multipliers.py",`
from collections.abc import Callable
from functools import partial

def make_factory(factor: int) -> Callable[[int], int]:
    return lambda x: x * factor

def mul(factor: int, x: int) -> int:
    return x * factor

def multipliers_with_factory(n: int) -> list[Callable[[int], int]]:
    return [make_factory(i) for i in range(n)]

def multipliers_with_partial(n: int) -> list[Callable[[int], int]]:
    return [partial(mul, i) for i in range(n)]

assert [f(10) for f in multipliers_with_factory(4)] == [0, 10, 20, 30]
assert [f(10) for f in multipliers_with_partial(4)] == [0, 10, 20, 30]
`),
            "Both approaches give each callable its own independent `factor`. The factory creates a fresh closure cell per iteration; `partial` stores the argument directly on a picklable `functools.partial` object."
          ]
        ),
        ex(2, "Inspect Free Variables and Cells", "Medium",
          "Write a helper `inspect_closure(fn)` that returns a `dict[str, str]` mapping each free variable name in `fn.__code__.co_freevars` to the **type name** of the object inside its corresponding cell (without printing potentially sensitive values). Verify it on `budget(10)`'s `spend` function.",
          "`fn.__closure__` is either `None` or a tuple aligned position-by-position with `fn.__code__.co_freevars`. Access the current object inside a cell via `cell.cell_contents`.",
          [
            py("inspect_cells.py",`
from collections.abc import Callable
from threading import Lock

def inspect_closure(fn: Callable[..., object]) -> dict[str, str]:
    names = fn.__code__.co_freevars
    cells = fn.__closure__
    if not cells:
        return {}
    return {
        name: type(cell.cell_contents).__name__
        for name, cell in zip(names, cells, strict=True)
    }

def make_counter(start: int):
    count = start
    lock = Lock()
    def inc() -> int:
        nonlocal count
        with lock:
            count += 1
            return count
    return inc

counter = make_counter(0)
assert inspect_closure(counter) == {"count": "int", "lock": "lock"}
`),
            "`zip(names, cells, strict=True)` pairs each variable name with its exact cell safely. Logging `type(cell.cell_contents).__name__` gives useful leak-hunting diagnostics without ever dumping secrets."
          ]
        ),
        ex(3, "Rate-Limited Token Bucket Closure vs. Class-Safe Reset", "Challenging",
          "Extend the `budget` closure pattern into `make_limiter(limit: int)` returning three coordinated closures: `(allow, peek, reset)`. `allow(cost)` atomically deducts `cost` if enough remains (returning `bool`), `peek()` returns remaining capacity, and `reset()` restores it to `limit`. Ensure `limit` itself is captured safely, invalid costs raise `ValueError`, and two limiters never interfere.",
          "Keep `remaining` mutable via `nonlocal` inside `allow` and `reset`. Guard all reads and writes with the same `Lock`. You do not need `nonlocal limit` because `limit` is only read.",
          [
            py("limiter_closure.py",`
from collections.abc import Callable
from threading import Lock

type Limiter = tuple[Callable[[int], bool], Callable[[], int], Callable[[], None]]

def make_limiter(limit: int) -> Limiter:
    if limit < 0:
        raise ValueError("limit must be nonnegative")
    remaining = limit
    lock = Lock()

    def allow(cost: int) -> bool:
        nonlocal remaining
        if cost <= 0:
            raise ValueError("cost must be positive")
        with lock:
            if cost > remaining:
                return False
            remaining -= cost
            return True

    def peek() -> int:
        with lock:
            return remaining

    def reset() -> None:
        nonlocal remaining
        with lock:
            remaining = limit

    return allow, peek, reset

allow_a, peek_a, reset_a = make_limiter(5)
allow_b, peek_b, _ = make_limiter(5)
assert allow_a(4) and not allow_a(2)
assert peek_a() == 1 and peek_b() == 5
reset_a()
assert peek_a() == 5 and allow_a(5)
assert allow_a.__code__.co_freevars == ("lock", "remaining")
assert reset_a.__code__.co_freevars == ("limit", "lock", "remaining")
`),
            "Notice how CPython only includes the exact free variables each inner function actually references: `allow` captures `(lock, remaining)`, while `reset` also captures `limit` so it can restore the initial capacity atomically."
          ]
        )
      ],
      // Section 7: Multiple-choice questions
      [
        quiz(
          mcq("What does `callbacks = [lambda: r for r in [\"north\", \"south\"]]` return when you evaluate `[f() for f in callbacks]`?",
            [
              "`[\"north\", \"north\"]`",
              "`[\"north\", \"south\"]`",
              "`[\"south\", \"south\"]`",
              "It raises `NameError` because the loop finished"
            ],
            2,
            "Both lambdas share the same cell binding for `r`. By the time either lambda is called, the loop has finished and `r` holds `\"south\"`, so both return `\"south\"`."
          ),
          mcq("When must you declare `nonlocal items` inside a nested function?",
            [
              "Whenever you want to read `items` from the enclosing function",
              "Whenever you want to mutate a list via `items.append(1)`",
              "Whenever you want to share `items` across multiple threads",
              "Whenever you want to rebind the name `items` (for example `items = ...` or `count -= 1`) in the enclosing function scope"
            ],
            3,
            "Reading or mutating an existing object through its name does not require `nonlocal`. Only rebinding the variable name itself requires `nonlocal` so Python does not create a brand-new local variable."
          ),
          mcq("Why does `dis.get_instructions` show `LOAD_DEREF 1 (limit)` even when `limit` is the only free variable in `fn.__code__.co_freevars`?",
            [
              "Bytecode operands index interpreter frame storage (locals + free vars), not `fn.__closure__` directly",
              "Slot `0` is always reserved for `None`",
              "`__closure__` uses 1-based indexing in Python 3.13",
              "CPython duplicates every free variable for safety"
            ],
            0,
            "In CPython 3.13's frame layout, parameter/local slots come before copied free-variable slots. Always use `co_freevars` to match names with `__closure__` cells."
          ),
          mcq("You want to pass a configured callback to a worker process spawned via `multiprocessing`. Why is a nested closure usually a poor choice?",
            [
              "Closures cannot accept arguments inside worker processes",
              "Nested functions lack a stable module-level import path for standard `pickle`, and processes do not share live cell mutations",
              "Python 3.13 forbids closures when `multiprocessing` is imported",
              "`LOAD_DEREF` raises `MemoryError` in child processes"
            ],
            1,
            "Standard `pickle` serializes callables by importable module path, and separate processes have independent memory spaces. Use a module-level callable or class with serializable config instead."
          )
        )
      ]
    ),

    // ================================================================
    // 4. Context managers
    // ================================================================
    lesson(
      // Section 1: Core mental model
      [
        "A **context manager** defines a clear time interval during which a resource, lock, or temporary policy is valid. When you enter a `with` block, the manager acquires or activates what you need; when you leave — normally, via `return`/`break`, or because of an exception — Python guarantees the manager's cleanup runs.",
        "Think of a context manager like **checking out a hotel keycard**. The hotel desk (`__enter__`) hands you a **keycard** (the `as` target, which might be a completely different object than the desk itself). You use the keycard inside your stay, and when you check out (`__exit__`), **the hotel desk** — never the keycard — handles room release, billing, and cleanup.",
        "Nesting `with` blocks expresses **dependency order**: acquire the database connection before the transaction, so the transaction closes before the connection. When you do not know how many resources you need until runtime (for example, opening a dynamic list of files), `ExitStack` and `AsyncExitStack` generalize that exact same LIFO (last-in, first-out) guarantee.",
        glossary(
          ["context manager", "An object whose type defines `__enter__` and `__exit__` (or `__aenter__` and `__aexit__` for `async with`)."],
          ["@contextmanager", "A `contextlib` decorator that turns a single-`yield` generator function into a context manager."],
          ["ExitStack", "A dynamic container from `contextlib` that registers cleanup callbacks and sub-contexts at runtime and unwinds them in reverse order."],
          ["AsyncExitStack", "The async counterpart of `ExitStack`; mixes synchronous and awaited cleanups and unwinds in reverse registration order."],
          ["exception suppression", "Returning a truthy value from `__exit__` (or catching and not re-raising in `@contextmanager`) to prevent an active exception from propagating."]
        ),
        note("**Ownership tip:** `__enter__` can return a different object (like a cursor, handle, or helper wrapper) than `self`, yet `__exit__` is **always** called on the original manager object.")
      ],
      // Section 2: Under the hood
      [
        h("What the with statement actually calls"),
        "Python looks up `__enter__` and `__exit__` on the manager's **type** (not its instance `__dict__`). Once `__enter__` succeeds, Python guarantees `__exit__` will execute on every exit path — including normal completion, `return`, `break`, `continue`, exceptions inside the body, and even a failure while unpacking/assigning the `as` target. However, if `__enter__` **itself** fails, that manager's `__exit__` is **never** called — it must clean up its own partial work before raising.",
        h("Exit paths and exception handling"),
        table(
          ["Exit path", "Arguments or consequence"],
          ["Normal completion, `return`, or `break`", "`__exit__(None, None, None)`. Its truth value has no suppression role."],
          ["Exception in the body", "`__exit__(type, value, traceback)`. A truthy result suppresses the active exception."],
          ["Exit raises", "The new failure propagates with the earlier exception normally recorded as `__context__`."],
          ["`@contextmanager`", "Advance to **exactly one** `yield` on entry. On exceptional exit the exception is thrown back at that point."],
          ["`AsyncExitStack`", "Mix synchronous cleanup with awaited exits. Unwind in reverse registration order using `async with` or `aclose()`."]
        ),
        h("ExitStack methods compared"),
        list(
          "**`stack.enter_context(cm)`:** Enters `cm` immediately and registers its `__exit__` (which can suppress exceptions if it returns truthy). Returns the `as` value.",
          "**`stack.callback(fn, *args, **kwargs)`:** Registers an ordinary cleanup function. It receives only the arguments you gave it and **cannot** suppress exceptions by returning `True`.",
          "**`stack.push(handler)`:** Registers an exit-style handler `(exc_type, exc_val, tb) -> bool` that **can** inspect and suppress exceptions.",
          "**`stack.pop_all()`:** Transfers ownership of all registered cleanups to a brand-new `ExitStack` without running them yet — great when handing open resources off to a caller."
        ),
        "Outer handlers in a stack always see the exception state *left behind* by inner handlers (so if an inner exit suppresses an error, outer exits receive `(None, None, None)`)."
      ],
      // Section 3: Worked example & walkthrough
      [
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
        h("Walking through partitions.py"),
        steps(
          "**Partial failure safety:** When `partitions([path, missing])` runs, `stack.enter_context(path.open(\"rb\"))` opens the first file and immediately registers its close handler. When `missing.open(\"rb\")` raises `FileNotFoundError`, the `with ExitStack()` block unwinds and **closes the first file automatically** before the exception escapes.",
          "**Normal exit:** When the caller finishes reading `opened[0]`, the generator resumes past `yield handles`, exits `with ExitStack()`, and closes every handle cleanly."
        ),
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
        "In `leases.py`, `connection` opens first and `cursor` opens second. When `TimeoutError` fires, `AsyncExitStack` awaits cleanup in **reverse order**: `close cursor` first, then `close connection`. The zero-duration `await asyncio.sleep(0)` lines prove the cleanup actually awaits suspension points without needing a real network. In production, real leases need time limits and an owner observing any unfinished cleanup."
      ],
      // Section 4: Common pitfalls & trade-offs
      [
        h("Common context manager bugs"),
        list(
          "**Accidental exception suppression in `@contextmanager`:** If you write `try: yield except Exception: log.error(...)` and forget to `raise`, falling off the end of the generator silently **swallows** the caller's exception. Always re-raise unless recovery is intentional.",
          "**Returning a truthy value from `__exit__` by accident:** A stray `return self` or `return \"ok\"` in `__exit__` suppresses every exception raised inside the `with` block! Always explicitly return `False` (or `None`).",
          "**Missing `try`/`finally` around `yield` in `@contextmanager`:** When an exception happens inside the `with` body, Python throws it back into your generator at the `yield` line. Without `try`/`finally`, cleanup code placed after `yield` is skipped completely.",
          "**Interrupted async cleanup:** Repeated cancellation can abort an `await` inside cleanup. Make release operations idempotent, bound their duration, and keep a task reference if shielding is required (note: shielding an inner task does not guarantee the outer caller waits for it).",
          "**Relying on garbage collection to close an `ExitStack`:** Always enter or explicitly `close()`/`aclose()` every stack."
        ),
        h("Design trade-offs"),
        list(
          "**Compensating actions vs. resource unwinding:** `ExitStack` closes open handles and sockets, but it cannot automatically reverse *already committed* database writes or external HTTP requests — those require explicit transaction rollback or compensating actions.",
          "**Class vs. `@contextmanager`:** `@contextmanager` is concise for linear setup/teardown. Write a class when the manager needs reusable methods, introspection, or re-entrancy."
        )
      ],
      // Section 5: Key takeaways & checkpoints
      [
        takeaway(
          "If `__enter__` succeeds, Python guarantees `__exit__` runs on every exit path; if `__enter__` fails, it must clean up its own partial state.",
          "In `@contextmanager`, always wrap `yield` in `try`/`finally`, and **re-raise** any exception you only meant to log.",
          "Use `ExitStack` / `AsyncExitStack` to unwind dynamic numbers of resources in strict reverse (LIFO) order — even when acquisition fails midway.",
          "Use `stack.callback()` for plain cleanup functions that must not suppress exceptions, and `stack.pop_all()` to transfer ownership safely."
        ),
        h("Check your understanding"),
        ask("A migration opens 20 shards and shard 17 fails. Where should rollback live?",
          "Register each successful shard acquisition immediately inside an `ExitStack` owned by the acquisition routine so shards 1–16 close cleanly in reverse order when shard 17 raises.",
          "Shard 17 itself must clean up any partial state before raising, because its own `__exit__` will never be called. Remember that `ExitStack` unwinds open resources, not committed writes — use explicit compensating actions or transactions for durable changes."
        ),
        ask("A transaction manager logs a constraint violation yet the caller reports success. Which tests catch it?",
          "Almost certainly the manager swallowed the exception — either by catching and not re-raising in `@contextmanager`, or by returning a truthy value from `__exit__`.",
          "Inject a known failure inside the `with` body and assert that: (1) the caller still receives the exact original exception, (2) rollback ran exactly once, and (3) commit was skipped. Also test a failing rollback to verify exception chaining."
        )
      ],
      // Section 6: Practice exercises
      [
        ex(1, "Timing Context Manager Class", "Easy",
          "Implement a class-based context manager `Stopwatch` whose `__enter__` returns a lightweight result object (or `self`) and whose `__exit__` stores elapsed seconds in `.elapsed` using `time.perf_counter()`, explicitly returning `False` so exceptions always propagate. Test both normal completion and an exception raised inside the `with` block.",
          "Record `self._start = perf_counter()` in `__enter__`, compute `self.elapsed = perf_counter() - self._start` in `__exit__`, and return `False`.",
          [
            py("stopwatch_cm.py",`
from time import perf_counter, sleep

class Stopwatch:
    def __init__(self) -> None:
        self._start = 0.0
        self.elapsed = 0.0

    def __enter__(self) -> "Stopwatch":
        self._start = perf_counter()
        return self

    def __exit__(self, exc_type, exc, tb) -> bool:
        self.elapsed = perf_counter() - self._start
        return False

with Stopwatch() as sw:
    sleep(0.01)
assert sw.elapsed >= 0.005

try:
    with Stopwatch() as sw_err:
        raise KeyError("boom")
except KeyError:
    assert sw_err.elapsed >= 0.0
else:
    raise AssertionError("KeyError was suppressed")
`),
            "Returning `False` from `__exit__` ensures `KeyError` still escapes while `sw_err.elapsed` is reliably recorded on exit."
          ]
        ),
        ex(2, "Transfer Resource Ownership with pop_all()", "Medium",
          "Write a function `open_all(paths)` that opens every file in `paths` using an `ExitStack`. If any open fails, already-opened files close immediately. If **all** succeed, transfer ownership with `stack.pop_all()` and return `(handles, owner_stack)` so the caller controls when they close.",
          "Enter all files inside `with ExitStack() as stack:`, and at the very end return `handles, stack.pop_all()` so exiting the `with` block leaves the transferred files open.",
          [
            py("pop_all_demo.py",`
from collections.abc import Sequence
from contextlib import ExitStack
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import BinaryIO

def open_all(paths: Sequence[Path]) -> tuple[list[BinaryIO], ExitStack]:
    with ExitStack() as stack:
        handles = [stack.enter_context(p.open("rb")) for p in paths]
        return handles, stack.pop_all()

with TemporaryDirectory() as root:
    p1 = Path(root) / "a.bin"
    p2 = Path(root) / "b.bin"
    p1.write_bytes(b"hello")
    p2.write_bytes(b"world")

    handles, owner = open_all([p1, p2])
    with owner:
        assert [h.read() for h in handles] == [b"hello", b"world"]
    assert all(h.closed for h in handles)

    try:
        open_all([p1, Path(root) / "missing.bin"])
    except FileNotFoundError:
        pass
`),
            "If `missing.bin` fails, `stack.pop_all()` is never reached, so the `with ExitStack()` closes `p1` immediately. On success, `pop_all()` moves all registered closes into `owner`, leaving the files open until the caller's `with owner:` exits."
          ]
        ),
        ex(3, "Non-Suppressing Logging Transaction Manager", "Challenging",
          "Write a `@contextmanager` function `transaction(events: list[str])` that appends `\"begin\"` on entry, `\"commit\"` only if the body succeeds, `\"rollback\"` if the body raises (while **re-raising** the original exception), and `\"close\"` in all cases. Prove with tests that a body error triggers `rollback` + `close` (no `commit`) and propagates intact.",
          "Structure the body as `try: yield; except BaseException: events.append(\"rollback\"); raise; else: events.append(\"commit\"); finally: events.append(\"close\")`.",
          [
            py("tx_cm.py",`
from collections.abc import Iterator
from contextlib import contextmanager

@contextmanager
def transaction(events: list[str]) -> Iterator[None]:
    events.append("begin")
    try:
        yield
    except BaseException:
        events.append("rollback")
        raise
    else:
        events.append("commit")
    finally:
        events.append("close")

ok_events: list[str] = []
with transaction(ok_events):
    ok_events.append("work")
assert ok_events == ["begin", "work", "commit", "close"]

err_events: list[str] = []
try:
    with transaction(err_events):
        err_events.append("work")
        raise RuntimeError("constraint failed")
except RuntimeError as exc:
    assert str(exc) == "constraint failed"
else:
    raise AssertionError("exception was swallowed")
assert err_events == ["begin", "work", "rollback", "close"]
`),
            "The `try`/`except`/`else`/`finally` pattern around `yield` handles every exit path cleanly: `else` runs `commit` only when no exception occurred, `except BaseException` runs `rollback` even on cancellation/keyboard interrupt and always re-raises, and `finally` guarantees `close` runs last."
          ]
        )
      ],
      // Section 7: Multiple-choice questions
      [
        quiz(
          mcq("A context manager's `__enter__` method opens a socket, then raises `PermissionError` before returning. Does Python call that manager's `__exit__`?",
            [
              "Yes, with `(PermissionError, value, tb)`",
              "Yes, with `(None, None, None)`",
              "Only if the class uses `@contextmanager`",
              "No — `__exit__` only runs if `__enter__` succeeded"
            ],
            3,
            "Python invokes `__exit__` only for managers whose `__enter__` returned normally. Any partial state created before raising inside `__enter__` must be cleaned up inside `__enter__` itself."
          ),
          mcq("What happens when a `@contextmanager` catches `ValueError` around `yield`, logs it, and does **not** re-raise?",
            [
              "The `ValueError` is silently suppressed and execution continues after the `with` block",
              "Python automatically re-raises the `ValueError` after logging",
              "Python raises `RuntimeError: generator didn't stop`",
              "The `with` block retries once from the top"
            ],
            0,
            "Catching an exception at `yield` and returning normally tells Python the context manager handled and suppressed the error. Always re-raise unless suppression is intentional."
          ),
          mcq("You open `connection` first and `cursor` second with `AsyncExitStack`. When the body raises `TimeoutError`, in what order do they close?",
            [
              "`connection` closes first, then `cursor`",
              "`cursor` closes first, then `connection` (reverse registration order)",
              "They close simultaneously in arbitrary order",
              "`AsyncExitStack` only closes `cursor` and leaves `connection` open"
            ],
            1,
            "Both `ExitStack` and `AsyncExitStack` unwind resources in strict LIFO (reverse registration) order so inner dependents always finish before outer owners."
          ),
          mcq("Which `ExitStack` method registers a plain cleanup function that **cannot** suppress exceptions even if it returns `True`?",
            [
              "`stack.push(fn)`",
              "`stack.enter_context(fn)`",
              "`stack.callback(fn, *args)`",
              "`stack.pop_all()`"
            ],
            2,
            "`callback()` invokes a normal function with the arguments you pass and ignores its return value, preventing accidental exception suppression. `push()` registers an exit-style handler that *can* suppress."
          )
        )
      ]
    ),

    // ================================================================
    // 5. Descriptors
    // ================================================================
    lesson(
      // Section 1: Core mental model
      [
        "A **descriptor** is an object placed on a **class** that customizes what happens when you read, assign, or delete that attribute name on an **instance** (or on the class itself). It lets one reusable policy object — like validation, `@property`, or method binding — govern thousands of instances without duplicating code.",
        "Think of a descriptor like a **front-desk gatekeeper** shared by an entire apartment building. The gatekeeper (descriptor) owns the **rules** (for example, \"rent must be positive\"), while each apartment (instance) owns its own **data** inside its mailbox or private storage.",
        "Whenever you trace `account.limit`, ask two questions in order: **first**, which class in the **MRO** (Method Resolution Order) defines `limit` first? **Second**, is that attribute a **data descriptor**, a **non-data descriptor**, or a plain value? A data descriptor sitting *lower* down the inheritance chain cannot jump over a nearer class attribute with the same name.",
        glossary(
          ["descriptor", "Any object whose type defines at least one of `__get__`, `__set__`, or `__delete__`."],
          ["data descriptor", "A descriptor defining `__set__` or `__delete__` (in addition to or without `__get__`). Takes priority over the instance `__dict__`."],
          ["non-data descriptor", "A descriptor defining only `__get__` (such as regular Python functions and `functools.cached_property`). Instance `__dict__` entries can shadow it."],
          ["__set_name__", "A hook called by `type.__new__` with `(owner, name)` so a descriptor automatically learns the attribute name it was assigned to."],
          ["MRO", "Method Resolution Order — the ordered tuple of classes (`cls.__mro__`) Python searches from most specific to `object`."],
          ["getattr_static", "`inspect.getattr_static(obj, name)` fetches the raw attribute object without triggering `__get__` or `__getattr__`."]
        ),
        {lab:"lookup"},
        note("**Python 3.12+ / 3.13 note:** `functools.cached_property` no longer holds its old per-property lock. Under concurrent first reads from multiple threads, the getter may run more than once — keep it idempotent or add per-instance locking if duplicate work is unacceptable.")
      ],
      // Section 2: Under the hood
      [
        h("The exact attribute lookup order"),
        "For an ordinary read `obj.limit`, `object.__getattribute__` searches `type(obj).__mro__` for the **first** class dictionary containing `limit`, inspects descriptor hooks on that candidate's **type**, and resolves in this exact order:",
        table(
          ["Default read order", "Effect"],
          ["1 · Data descriptor with a getter", "Call `candidate.__get__(obj, type(obj))`. A `@property` is a data descriptor even without a user-defined setter."],
          ["2 · Instance storage", "A matching key in `obj.__dict__` shadows an ordinary class value or a non-data descriptor."],
          ["3 · Non-data descriptor", "Invoke its `__get__`. Functions use this mechanism to create bound methods."],
          ["4 · Plain class entry", "Return the candidate unchanged if it has no `__get__`."],
          ["5 · Missing attribute", "`AttributeError` escaping normal lookup allows `__getattr__` to supply a fallback when defined."]
        ),
        h("Class access, __set_name__, and property vs. cached_property"),
        list(
          "**Reading on the class (`Account.limit`):** Calls `descriptor.__get__(None, Account)`. Well-behaved descriptors check `if obj is None: return self` so callers can inspect the descriptor object itself.",
          "**Automatic naming (`__set_name__`):** `type.__new__` calls `__set_name__(owner, name)` for every eligible attribute present in the class body when the class is constructed. Assigning a descriptor onto a class *after* creation skips `__set_name__`.",
          "**`@property` is a data descriptor:** Even a read-only `@property` defines `__set__` on its type (which raises `AttributeError` on assignment). That is why putting `limit` in `obj.__dict__` cannot shadow a read-only `@property`.",
          "**`@cached_property` is a non-data descriptor:** It computes once and writes the result directly into `obj.__dict__[name]`. All future reads hit step 2 (instance storage) and bypass the descriptor completely."
        )
      ],
      // Section 3: Worked example & walkthrough
      [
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
        h("Step-by-step walkthrough"),
        steps(
          "**Naming guard:** When `Account` is created, `__set_name__(Account, \"limit\")` sets `self._key = \"_limit\"`. The `hasattr(self, \"_key\")` check prevents accidentally reusing one descriptor instance for two different attributes.",
          "**Precise typing with `@overload`:** Reading `Account.limit` (`obj is None`) returns `Positive` (`Self`), while reading `a.limit` returns `int`. One runtime implementation serves both.",
          "**Per-instance storage:** Values live inside `obj._values[self._key]`, never on `self` (the descriptor itself), so `a` and `b` stay completely independent.",
          "**Data descriptor precedence:** Even after writing `vars(a)[\"limit\"] = -1` directly into `a.__dict__`, reading `a.limit` still calls `Positive.__get__` and returns `10`, because `Positive` defines `__set__` (step 1 beats step 2).",
          "**Static inspection & validation:** `inspect.getattr_static(a, \"limit\")` retrieves the raw descriptor object without invoking `__get__`, and `a.limit = 0` raises `ValueError` while preserving the previous value `10`."
        ),
        "Note the subtle boundary: direct modification of `a.__dict__[\"limit\"]` cannot defeat a data descriptor, though mutating `a._values[\"_limit\"]` directly would bypass validation."
      ],
      // Section 4: Common pitfalls & trade-offs
      [
        h("Common descriptor pitfalls"),
        list(
          "**Storing values on the descriptor itself:** Writing `self.value = value` inside `__set__` shares **one** value across every single instance of the class! Always store per-instance values on `obj`.",
          "**Memory leaks from descriptor-side dicts:** Storing values in `self._data[obj] = value` keeps strong references to instances forever so they can never be garbage-collected. Prefer instance storage; only use an external map with `WeakKeyDictionary` when instances are hashable and weak-referenceable.",
          "**Accidental `AttributeError` triggering `__getattr__`:** If a descriptor's `__get__` raises `AttributeError` due to an unrelated bug (like a typo on an internal attribute), Python silently treats the attribute as missing and falls back to `__getattr__`, hiding the real defect.",
          "**Infinite recursion in `__getattribute__`:** Reading `self.__dict__` inside a custom `__getattribute__` calls `__getattribute__` again until `RecursionError`. Always delegate via `super().__getattribute__(name)`."
        ),
        h("Design trade-offs"),
        list(
          "**Data descriptor vs. `@cached_property`:** A `@cached_property` gives near-instant reads after the first lookup because it writes to `obj.__dict__`, but it cannot intercept writes and drops its old thread lock in Python 3.12+.",
          "**Descriptor vs. `@property`:** Use `@property` for one-off logic on a single class; reach for a custom descriptor when the exact same rule (like `Positive`, `NonEmptyStr`, or `Range`) is reused across many fields or classes."
        )
      ],
      // Section 5: Key takeaways & checkpoints
      [
        takeaway(
          "MRO picks **which** class attribute wins first; descriptor precedence then decides how it competes with `obj.__dict__`.",
          "**Data descriptors** (defining `__set__` or `__delete__`) always beat `obj.__dict__`. **Non-data descriptors** (like functions and `cached_property`) yield to `obj.__dict__`.",
          "Always store instance values on `obj` (using `__set_name__` for unique keys) and handle `obj is None` so class-level access returns `self`.",
          "Use `inspect.getattr_static` to inspect descriptors safely without running getters."
        ),
        h("Check your understanding"),
        ask("How can a read-only base property suddenly accept assignments in a subclass?",
          "If the subclass defines a plain class attribute (constant) with the same name, MRO lookup stops at the subclass and never reaches the base class's `@property` descriptor.",
          "Because the read-only descriptor was shadowed before precedence even applied, assigning on an instance writes straight into `obj.__dict__`. Check `vars(cls)` along `__mro__` or use `inspect.getattr_static`, then restore the property or use an explicit override hook."
        ),
        ask("A cached_property runs twice during concurrent first reads. Is the cache corrupted?",
          "Not necessarily — since Python 3.12, `cached_property` no longer wraps computation in a per-property lock, so two threads entering at the exact same moment can both miss `obj.__dict__` and run the computation.",
          "If the getter is idempotent and cheap, duplicate work is harmless. When duplicate computation is unacceptable (e.g., expensive network or DB call), add per-instance synchronization with a double-check of the cache."
        )
      ],
      // Section 6: Practice exercises
      [
        ex(1, "Predict Data vs. Non-Data Shadowing", "Easy",
          "Write a short script containing one **non-data descriptor** (`OnlyGet`) and one **data descriptor** (`GetAndSet`) on a class `Demo`. Write directly into `vars(d)` for both names, then assert which attribute returns the instance dict override and which still invokes the descriptor.",
          "The non-data descriptor defines only `__get__`, so `vars(d)` shadows it (step 2 beats step 3). The data descriptor also defines `__set__`, so it beats `vars(d)` (step 1 beats step 2).",
          [
            py("shadowing_demo.py",`
class OnlyGet:
    def __get__(self, obj, owner):
        return "from non-data descriptor"

class GetAndSet:
    def __get__(self, obj, owner):
        return "from data descriptor"
    def __set__(self, obj, value):
        pass

class Demo:
    non_data = OnlyGet()
    data = GetAndSet()

d = Demo()
vars(d)["non_data"] = "from instance dict"
vars(d)["data"] = "from instance dict"

assert d.non_data == "from instance dict"
assert d.data == "from data descriptor"
`),
            "`OnlyGet` has no `__set__` or `__delete__`, so the entry in `d.__dict__` wins. `GetAndSet` is a data descriptor, so its `__get__` always runs even when `\"data\"` exists in `d.__dict__`."
          ]
        ),
        ex(2, "Reusable Bounded String Descriptor", "Medium",
          "Build a descriptor `NonEmpty(max_len: int)` that uses `__set_name__` to store values on `obj.__dict__` under a private key (avoiding recursion via direct `obj.__dict__` access), strips leading/trailing whitespace, rejects non-`str`, empty strings, or strings longer than `max_len` with `ValueError`, and returns `self` on class access.",
          "Inside `__get__`, check `if obj is None: return self`. Look up `self._key` in `obj.__dict__` and raise `AttributeError` if absent. Inside `__set__`, validate before writing `obj.__dict__[self._key] = cleaned`.",
          [
            py("nonempty_desc.py",`
class NonEmpty:
    def __init__(self, max_len: int) -> None:
        self.max_len = max_len

    def __set_name__(self, owner: type[object], name: str) -> None:
        self._key = f"_{name}"

    def __get__(self, obj, owner):
        if obj is None:
            return self
        if self._key not in obj.__dict__:
            raise AttributeError(self._key)
        return obj.__dict__[self._key]

    def __set__(self, obj, value: str) -> None:
        if not isinstance(value, str):
            raise ValueError("expected str")
        cleaned = value.strip()
        if not cleaned or len(cleaned) > self.max_len:
            raise ValueError(f"length must be 1..{self.max_len}")
        obj.__dict__[self._key] = cleaned

class User:
    name = NonEmpty(max_len=20)
    def __init__(self, name: str) -> None:
        self.name = name

u = User("  Ada  ")
assert u.name == "Ada"
assert isinstance(User.name, NonEmpty)
for bad in ("", "   ", "x" * 25, 123):
    try:
        u.name = bad  # type: ignore[assignment]
    except ValueError:
        pass
    else:
        raise AssertionError(f"accepted {bad!r}")
`),
            "Writing under `\"_\" + name` inside `obj.__dict__` keeps instances independent and avoids triggering `NonEmpty.__set__` recursively. Class access `User.name` cleanly returns the descriptor itself."
          ]
        ),
        ex(3, "Thread-Safe Cached Property Equivalent", "Challenging",
          "Because Python 3.12+ removed the per-property lock from `functools.cached_property`, implement a minimal `locked_cached_property` non-data descriptor that stores a per-instance lock (or synchronizes safely via a module/instance lock), double-checks `obj.__dict__` before computing, and writes the computed result into `obj.__dict__` so future reads are lock-free.",
          "In `__get__`, fast-path check `if self._name in obj.__dict__: return obj.__dict__[self._name]`. Acquire a lock, check `obj.__dict__` **again**, compute `self._fn(obj)`, save it in `obj.__dict__[self._name]`, and return it.",
          [
            py("locked_cache.py",`
from concurrent.futures import ThreadPoolExecutor
from threading import Lock
from time import sleep

class locked_cached_property:
    def __init__(self, fn) -> None:
        self._fn = fn
        self._name = fn.__name__
        self._lock = Lock()

    def __set_name__(self, owner, name: str) -> None:
        self._name = name

    def __get__(self, obj, owner):
        if obj is None:
            return self
        cache = obj.__dict__
        if self._name in cache:
            return cache[self._name]
        with self._lock:
            if self._name not in cache:
                cache[self._name] = self._fn(obj)
            return cache[self._name]

class Report:
    def __init__(self) -> None:
        self.calls = 0

    @locked_cached_property
    def summary(self) -> str:
        self.calls += 1
        sleep(0.02)
        return "ready"

r = Report()
with ThreadPoolExecutor(max_workers=4) as pool:
    results = list(pool.map(lambda _: r.summary, range(4)))
assert results == ["ready"] * 4
assert r.calls == 1
assert r.__dict__["summary"] == "ready"
`),
            "Once computed, `summary` lives directly in `r.__dict__`, so subsequent reads bypass `__get__` and the lock completely (non-data descriptor). Under concurrent first reads, the double-checked lock guarantees `self._fn` runs only once (note: a single lock per descriptor serializes distinct instances on first compute; a per-instance lock avoids that contention)."
          ]
        )
      ],
      // Section 7: Multiple-choice questions
      [
        quiz(
          mcq("An object `a` has `\"limit\": -1` inside `a.__dict__`. Its class defines `limit` as a **read-only** `@property`. What does `a.limit` do?",
            [
              "Returns `-1` from `a.__dict__` because read-only properties have no setter",
              "Invokes the `@property`'s getter because `@property` is a data descriptor (its type defines `__set__`)",
              "Raises `AttributeError` because of the conflict",
              "Deletes `\"limit\"` from `a.__dict__` first and then calls the getter"
            ],
            1,
            "The built-in `property` type always implements `__set__` and `__delete__` even when no setter function is provided. That makes it a data descriptor, so it beats `a.__dict__`."
          ),
          mcq("A subclass `Child(Parent)` defines a plain constant `limit = 100`, while `Parent` defines `limit` as a data descriptor. What does `Child().limit` return?",
            [
              "The result of `Parent.limit.__get__` because data descriptors ignore MRO",
              "It raises `TypeError` during class creation",
              "`100` — MRO stops at `Child`, so `Parent`'s data descriptor is never even found",
              "`None`"
            ],
            2,
            "MRO lookup runs *before* descriptor precedence. Python finds `Child.limit` first, sees it is a plain `int` (not a descriptor), and returns `100` immediately."
          ),
          mcq("When does `inspect.getattr_static(a, \"limit\")` differ from `getattr(a, \"limit\")`?",
            [
              "It returns the raw descriptor object from the class without calling `__get__` or `__getattr__`",
              "It bypasses inheritance and checks only `a.__dict__`",
              "It runs `__set__` with `None` before reading",
              "It only works on frozen dataclasses"
            ],
            0,
            "`inspect.getattr_static` avoids executing dynamic code (`__get__`, `__getattr__`, `__getattribute__`), letting you inspect the actual descriptor stored on the class."
          ),
          mcq("What is the bug in writing `self.value = value` inside a descriptor's `__set__(self, obj, value)` method?",
            [
              "`__set__` must return the value instead of assigning it",
              "It triggers `__set_name__` on every write",
              "It raises `RecursionError` immediately",
              "All instances of the owning class share the single `value` stored on the descriptor object"
            ],
            3,
            "There is normally only *one* descriptor instance living on the class. Storing state on `self` (the descriptor) instead of `obj` (the instance) causes every instance to overwrite the same value."
          )
        )
      ]
    ),

    // ================================================================
    // 6. Metaclasses
    // ================================================================
    lesson(
      // Section 1: Core mental model
      [
        "In Python, a `class` block is **executable code** that runs when the module loads and produces a **class object**. Just as a normal object is an instance of its class, a **class** is an instance of its **metaclass** — which defaults to `type`.",
        "Think of a **blueprint factory**: an ordinary class is a blueprint for building cars (instances). A **metaclass** is the **factory machine that builds the blueprint itself**. Most of the time, you do *not* need to customize the factory machine! Choose the **simplest, latest hook** that still has the information you need:",
        list(
          "**Class decorator (`@register`):** Best for inspecting or registering a single finished class.",
          "**`__init_subclass__`:** Best for validating or configuring subclasses automatically (like enforcing a `version=` argument).",
          "**Metaclass (`metaclass=...`):** Reserve for cases that truly need access *during* class construction — such as catching duplicate field assignments *before* a normal `dict` overwrites the first one."
        ),
        glossary(
          ["metaclass", "The class of a class (usually `type`). Controls how class objects are prepared, constructed, and initialized."],
          ["__prepare__", "A metaclass classmethod that returns the mapping object used to collect assignments while the class body executes."],
          ["__init_subclass__", "A hook called automatically on a parent class whenever a new subclass is created — handles most plugin/validation cases without a metaclass."],
          ["C3 linearization", "The algorithm Python uses to compute a deterministic Method Resolution Order (MRO) for multiple inheritance."],
          ["__classcell__", "A compiler-supplied cell placed in the class namespace so zero-argument `super()` and `__class__` work inside methods."]
        ),
        note("**Python 3.13 note:** A regular Python `dict` already preserves insertion order, so needing declaration order alone does **not** justify writing a custom metaclass or `__prepare__`.")
      ],
      // Section 2: Under the hood
      [
        h("The 6 stages of class creation"),
        table(
          ["Stage", "Available information"],
          ["Resolve bases and metaclass", "Non-type bases can supply `__mro_entries__`. A compatible metaclass must satisfy the metaclass constraints of all bases."],
          ["`__prepare__`", "The metaclass supplies a mapping before the class suite executes. The default ordered `dict` already preserves declaration order."],
          ["Execute suite", "Class-local assignments populate the mapping. Decorated methods are stored as their resulting objects."],
          ["Metaclass `__new__`", "Inspect or transform entries and delegate to `type.__new__`. Preserve a compiler-supplied `__classcell__`."],
          ["Inside `type.__new__`", "Descriptors receive `__set_name__`, then the parent `__init_subclass__` chain runs."],
          ["Finish construction", "Metaclass initialization completes before class decorators apply from the bottom upward."]
        ),
        h("C3 linearization and cooperative inheritance"),
        "C3 builds a class's MRO starting with the new class itself, then merges the linearizations of its base classes with the direct base list. At each step it picks the first **head** that does not appear in the **tail** (everything after index 0) of any other remaining list, removes it, and repeats. If no valid head exists, Python rejects the class definition with `TypeError: Cannot create a consistent method resolution order`. This guarantees **local precedence** (left-to-right base order) and **monotonicity** (a subclass never reverses a parent's order).",
        "For `class Service(Audit, Retry)` where both mixins inherit from `Base`, the usual MRO is `(Service, Audit, Retry, Base, object)`. Calling `super()` advances to the **next class in this concrete MRO** — not just \"my parent\". A hard-coded `Base.method(self)` jumps right past `Retry` and silently skips it. Every cooperative hook should consume its own keyword arguments and forward the rest via `super()`."
      ],
      // Section 3: Worked example & walkthrough
      [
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
        h("Why declarations.py genuinely needs a metaclass"),
        steps(
          "**Before execution:** `SchemaMeta.__prepare__` hands Python a custom `Namespace` dict *before* the class body starts running.",
          "**Intercepting each assignment:** When `class Invalid(Schema)` runs `wire_id = 2`, Python calls `Namespace.__setitem__(\"wire_id\", 2)`, which sees `\"wire_id\"` already present and raises `TypeError` **before** the first definition is overwritten. A decorator or `__init_subclass__` would only ever see `{\"wire_id\": 2}` — too late!",
          "**Scoped rule:** Checking `key.startswith(\"wire_\")` avoids breaking normal Python patterns like redefining a name for `@prop.setter` or overloading methods.",
          "**Finalizing:** `__new__` collects the ordered `wire_*` field names into `declared_fields` and delegates to `super().__new__`."
        ),
        "Note that `Namespace.__setitem__` catches value assignments (`wire_id = 1`), not annotation-only declarations (`wire_id: int`) or inherited fields from parent classes.",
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
`),
        "`versions.py` achieves subclass validation and metadata injection with **zero metaclass** — `__init_subclass__` accepts class-header keyword arguments (`version=3`), validates them, forwards unknown `**kwargs` cooperatively to `super()`, and sets `cls.version`."
      ],
      // Section 4: Common pitfalls & trade-offs
      [
        h("Common metaclass & inheritance pitfalls"),
        list(
          "**Dropping `__classcell__` when replacing the namespace:** Copying only selected keys into a fresh `dict` inside `__new__` drops the compiler's `__classcell__`, silently breaking zero-argument `super()` and `__class__` references. Always preserve unknown compiler entries.",
          "**Metaclass conflicts:** Inheriting from two classes that use two unrelated metaclasses fails with `TypeError: metaclass conflict`. Every metaclass you publish becomes part of your library's compatibility surface.",
          "**Heavy or impure import-time hooks:** Opening network sockets, reading remote config services, or mutating global state inside `__new__` or `__init_subclass__` makes imports slow, flaky, and hard to test.",
          "**Calling a base class directly in a mixin:** Writing `Base.hook(self)` instead of `super().hook()` skips sibling mixins in the C3 MRO."
        ),
        h("Choosing the lightest tool"),
        list(
          "**Decorator vs. `__init_subclass__` vs. metaclass:** Decorators only apply where explicitly written; `__init_subclass__` propagates automatically to every descendant without causing metaclass conflicts; metaclasses are the last resort when you need `__prepare__` or control over `type.__new__` itself."
        )
      ],
      // Section 5: Key takeaways & checkpoints
      [
        takeaway(
          "Pick the **latest, simplest hook** that still sees the required data: class decorator → `__init_subclass__` → metaclass.",
          "Only `__prepare__` in a metaclass can intercept **duplicate assignments** inside a class body before the second one overwrites the first.",
          "C3 linearization determines the single concrete MRO; always use cooperative `super()` and forward extra `**kwargs`.",
          "Preserve compiler-supplied entries like `__classcell__` and keep class-creation hooks deterministic and side-effect free."
        ),
        h("Check your understanding"),
        ask("A registration hook sees a class different from the exported slotted dataclass. Why?",
          "`@dataclass(slots=True)` cannot add `__slots__` to an already-created class, so it constructs and returns a brand-new replacement class object.",
          "Any `__init_subclass__` hook or inner decorator sees the *original* class before replacement (and construction hooks can even run more than once!). Register the **final** class with an outer decorator placed above `@dataclass(slots=True)`, and test object identity (`is`) as well as class name."
        ),
        ask("Two mixins each work alone but one disappears when combined. What evidence do you need?",
          "Inspect `Combined.__mro__` and trace each cooperative call through the chain.",
          "Look for a hard-coded `Base.method(self)` call, a missing `super()` invocation, or an unforwarded keyword argument. Fix it by establishing one cooperative `super()` forwarding convention across the hierarchy."
        )
      ],
      // Section 6: Practice exercises
      [
        ex(1, "Plugin Registry with __init_subclass__", "Easy",
          "Create a base class `Plugin` whose `__init_subclass__` requires a keyword argument `slug: str`, rejects empty or duplicate slugs with `ValueError`, and registers each subclass in `Plugin.registry`. Verify it works for two subclasses without any metaclass.",
          "Give `Plugin` a class attribute `registry: dict[str, type[Plugin]] = {}`. In `__init_subclass__(cls, *, slug: str, **kwargs)`, call `super().__init_subclass__(**kwargs)`, validate `slug`, and save `cls.registry[slug] = cls`.",
          [
            py("plugin_registry.py",`
class Plugin:
    registry: dict[str, type["Plugin"]] = {}

    def __init_subclass__(cls, *, slug: str, **kwargs: object) -> None:
        super().__init_subclass__(**kwargs)
        if not slug or slug in Plugin.registry:
            raise ValueError(f"invalid or duplicate slug: {slug!r}")
        cls.registry[slug] = cls

class JsonPlugin(Plugin, slug="json"):
    pass

class CsvPlugin(Plugin, slug="csv"):
    pass

assert set(Plugin.registry) == {"json", "csv"}
assert Plugin.registry["json"] is JsonPlugin
try:
    class DupPlugin(Plugin, slug="json"):
        pass
except ValueError:
    pass
`),
            "`__init_subclass__` runs automatically for every subclass, requires `slug=`, enforces uniqueness, and keeps `Plugin` as an ordinary `type` — zero metaclass conflict risk."
          ]
        ),
        ex(2, "Trace a Cooperative Diamond MRO", "Medium",
          "Define `Base`, `Audit(Base)`, `Retry(Base)`, and `Service(Audit, Retry)` where each class's `run(self, log: list[str])` appends its name and calls `super().run(log)` (except `Base`). Assert the exact `Service.__mro__` and execution order, then show what happens if `Audit` mistakenly calls `Base.run(self, log)`.",
          "Expected cooperative order is `[\"Service\", \"Audit\", \"Retry\", \"Base\"]`. Calling `Base.run` inside `Audit` jumps right over `Retry`.",
          [
            py("diamond_mro.py",`
class Base:
    def run(self, log: list[str]) -> None:
        log.append("Base")

class Audit(Base):
    def run(self, log: list[str]) -> None:
        log.append("Audit")
        super().run(log)

class Retry(Base):
    def run(self, log: list[str]) -> None:
        log.append("Retry")
        super().run(log)

class Service(Audit, Retry):
    def run(self, log: list[str]) -> None:
        log.append("Service")
        super().run(log)

log: list[str] = []
Service().run(log)
assert [c.__name__ for c in Service.__mro__] == [
    "Service", "Audit", "Retry", "Base", "object"
]
assert log == ["Service", "Audit", "Retry", "Base"]

class BrokenAudit(Base):
    def run(self, log: list[str]) -> None:
        log.append("BrokenAudit")
        Base.run(self, log)  # Skips sibling Retry!

class BrokenService(BrokenAudit, Retry):
    def run(self, log: list[str]) -> None:
        log.append("BrokenService")
        super().run(log)

bad_log: list[str] = []
BrokenService().run(bad_log)
assert bad_log == ["BrokenService", "BrokenAudit", "Base"]
`),
            "`super()` follows the concrete C3 MRO (`Service -> Audit -> Retry -> Base`). Hard-coding `Base.run(self, log)` breaks the chain and silently skips `Retry`."
          ]
        ),
        ex(3, "Metaclass Preserving __classcell__ While Enforcing Naming", "Challenging",
          "Write a metaclass `FrozenUpperMeta(type)` that uses `__prepare__` to reject duplicate uppercase constants (all-caps names), transforms nothing destructively in `__new__` (preserving `__classcell__` and unknown entries), and verifies that a subclass using zero-argument `super()` inside a method still works cleanly.",
          "Subclass `dict` for `__prepare__` and guard `key.isupper() and key in self`. In `__new__`, record `constants = tuple(k for k in namespace if k.isupper())` and pass the original `namespace` dictionary straight to `super().__new__`.",
          [
            py("upper_meta.py",`
from typing import Any

class UniqueConstDict(dict[str, Any]):
    def __setitem__(self, key: str, value: Any) -> None:
        if key.isupper() and key in self:
            raise TypeError(f"duplicate constant: {key}")
        super().__setitem__(key, value)

class FrozenUpperMeta(type):
    @classmethod
    def __prepare__(mcls, name: str, bases: tuple[type, ...], **kw: Any):
        return UniqueConstDict()

    def __new__(mcls, name: str, bases: tuple[type, ...],
                namespace: dict[str, Any], **kw: Any):
        namespace["_constants"] = tuple(k for k in namespace if k.isupper())
        return super().__new__(mcls, name, bases, dict(namespace), **kw)

class BaseCfg(metaclass=FrozenUpperMeta):
    def label(self) -> str:
        return "base"

class AppCfg(BaseCfg):
    HOST = "localhost"
    PORT = 8080
    def label(self) -> str:
        return f"{super().label()}:{self.HOST}:{self.PORT}"

assert AppCfg._constants == ("HOST", "PORT")
assert AppCfg().label() == "base:localhost:8080"

try:
    class BadCfg(BaseCfg):
        HOST = "a"
        HOST = "b"
except TypeError:
    pass
else:
    raise AssertionError("duplicate constant accepted")
`),
            "Copying the full `dict(namespace)` (instead of filtering keys) keeps `__classcell__` intact so `super().label()` works flawlessly, while `UniqueConstDict` catches duplicate `HOST` assignments before Python can overwrite the first one."
          ]
        )
      ],
      // Section 7: Multiple-choice questions
      [
        quiz(
          mcq("Which problem genuinely **requires** a metaclass with `__prepare__` rather than `__init_subclass__` or a class decorator?",
            [
              "Preserving declaration order of class attributes in Python 3.13",
              "Adding a default `version` attribute to every subclass",
              "Rejecting duplicate assignments to the same attribute name inside a class body before the second overwrites the first",
              "Checking that a subclass implements a method named `encode`"
            ],
            2,
            "Regular dicts already preserve order, `__init_subclass__` handles subclass validation/defaults, and ABCs check missing methods. Only `__prepare__` sees each assignment as the class suite runs."
          ),
          mcq("When you run `class Order(Schema): ...`, when do descriptors receive `__set_name__`?",
            [
              "Inside `type.__new__`, before `__init_subclass__` runs and before class decorators apply",
              "After all class decorators have finished running",
              "The first time an instance of `Order` is constructed",
              "Inside `__prepare__`, before the class body executes"
            ],
            0,
            "`type.__new__` calls `__set_name__` on eligible attributes, then triggers the parent `__init_subclass__` chain, and finally class decorators run from bottom to top."
          ),
          mcq("Why does dropping `__classcell__` inside a metaclass's `__new__` cause bugs?",
            [
              "It prevents the class from accepting constructor arguments",
              "It breaks zero-argument `super()` and `__class__` references inside the class's methods",
              "It deletes all class attributes beginning with an underscore",
              "It disables C3 linearization"
            ],
            1,
            "The Python compiler injects `__classcell__` so methods can refer to their defining class via zero-argument `super()` or `__class__`. Removing it breaks those bindings."
          ),
          mcq("You register a class inside `__init_subclass__`, and then apply `@dataclass(slots=True)`. Why might `registry[name] is ExportedClass` evaluate to `False`?",
            [
              "`dataclass` deletes entries from global dictionaries",
              "`__init_subclass__` always stores a weak reference instead of the class",
              "Slotted classes cannot be compared using `is`",
              "`@dataclass(slots=True)` creates and returns a replacement class object after `__init_subclass__` saw the original"
            ],
            3,
            "Because `__slots__` must exist at class creation time, `@dataclass(slots=True)` builds a replacement class. Register the final class with an outer decorator placed above `@dataclass(slots=True)`."
          )
        )
      ]
    ),

    // ================================================================
    // 7. Abstract base classes
    // ================================================================
    lesson(
      // Section 1: Core mental model
      [
        "An **abstract base class (ABC)** defines a **nominal contract** (\"you inherit from this base\") that can also include **shared implementation**. It is the right fit when a framework owns a common algorithm (like framing a message) and delegates one or more pluggable steps (like encoding the body) to subclasses.",
        "Think of an ABC like a **shipping franchise agreement**: the franchise hands you the standard box-sealing and tracking procedure (`framed`), as long as you promise to provide the local courier step (`encode`). A **virtual subclass** created via `ABC.register(Foreign)` is like slapping a **franchise sticker on an independent truck** — `isinstance()` says \"yes, it's one of us\", even though the truck never inherited the sealing machine or passed any safety inspection.",
        "Before reaching for an ABC, ask what callers actually need: **inherited helper code**, an **`isinstance()` category**, or merely a **compatible method shape**. If a consumer only calls one method and does not need shared code, a structural `Protocol` (covered later in this module) is usually simpler and looser.",
        glossary(
          ["ABC", "Abstract Base Class — a class inheriting from `abc.ABC` (using `ABCMeta`) that cannot be instantiated while abstract methods remain unimplemented."],
          ["@abstractmethod", "A decorator marking a method, property, or classmethod as required before a concrete subclass can be instantiated."],
          ["virtual subclass", "An unrelated class recognized by `isinstance()`/`issubclass()` via `ABC.register()` or `__subclasshook__`, without entering the ABC's MRO or inheriting code."],
          ["__subclasshook__", "A classmethod on an ABC that can dynamically classify unrelated classes; return `NotImplemented` to fall back to normal checks."],
          ["get_cache_token", "An opaque invalidation token from `abc.get_cache_token()` that changes whenever virtual subclasses are registered so external dispatch caches know to refresh."]
        ),
        note("**Reminder:** Marking a method `@abstractmethod` does **not** prevent it from containing a real body — concrete subclasses can still reuse that default logic by calling `super().method(...)`.")
      ],
      // Section 2: Under the hood
      [
        h("How ABCMeta enforces abstract contracts"),
        "`abc.ABC` uses the `ABCMeta` metaclass. During class construction, `ABCMeta` scans the class and its bases for unresolved members marked with `__isabstractmethod__ = True` and records them in `cls.__abstractmethods__`. Attempting to instantiate any class whose `__abstractmethods__` set is non-empty raises `TypeError`.",
        h("ABC mechanisms side by side"),
        table(
          ["Mechanism", "Effect"],
          ["`@abstractmethod`", "Place it **closest to the function** under `@classmethod`, `@staticmethod`, or `@property` so the outer descriptor can expose the marker."],
          ["Direct inheritance", "Provides the base MRO, implementations, and abstract-instantiation rules."],
          ["`ABC.register(Foreign)`", "Makes subclass checks recognize `Foreign` and descendants. It adds no methods and does **not** validate signatures."],
          ["`__subclasshook__`", "Can recognize classes by a custom rule. Return `NotImplemented` when ordinary resolution should continue."],
          ["`abc.update_abstractmethods`", "Recompute abstract status after dynamically adding implementations. Update affected subclasses separately."]
        ),
        h("Caches and get_cache_token()"),
        "CPython's accelerated `_abc` C implementation keeps internal registries alongside **positive and negative lookup caches** so repeated `isinstance()` checks stay fast. Calling `abc.get_cache_token()` returns an opaque token that changes whenever a virtual subclass is registered — use it to invalidate your own external dispatch caches (it is not a version number or method count)."
      ],
      // Section 3: Worked example & walkthrough
      [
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
        h("Walking through exporters.py"),
        steps(
          "**Template method pattern:** `Encoder` declares `encode` as `@abstractmethod` and provides the concrete `framed` method that calls `self.encode(event)` and prefixes a 4-byte length.",
          "**Nominal subclass (`UTF8`):** Inherits `framed` automatically and satisfies `encode`, so instantiation succeeds.",
          "**Why virtual registration is risky here:** `Encoder.register(Legacy)` changes `get_cache_token()` and makes `isinstance(legacy, Encoder)` return `True`, **even though** `Encoder` is not in `Legacy.__mro__` and `legacy` has **no** `framed` method!",
          "**Safe alternative (`Adapter`):** Wrapping `Legacy` inside `Adapter(Encoder)` actually inherits `framed` and provides a true, interchangeable `Encoder`."
        ),
        "This intentionally unsafe registration shows the exact trap: in production, omit `Encoder.register(Legacy)` and require `Adapter` at the boundary. Also decide explicitly how non-ASCII events should behave before treating ASCII and UTF-8 encoders as interchangeable."
      ],
      // Section 4: Common pitfalls & trade-offs
      [
        h("Common ABC pitfalls"),
        list(
          "**Wrong decorator order:** Putting `@abstractmethod` *above* `@classmethod` or `@property` prevents the outer descriptor from surfacing `__isabstractmethod__`. Always put `@abstractmethod` **innermost**, right above `def`.",
          "**Assuming ABCs check signatures:** `ABCMeta` only checks that a concrete subclass defines an attribute with the same name — it will happily instantiate a class where `encode` takes completely different arguments or isn't even callable! Pair ABCs with static type checking and behavior tests.",
          "**Breaking plugins with a new `@abstractmethod`:** Adding a brand-new abstract method to a published ABC immediately breaks instantiation of every existing concrete subclass on upgrade.",
          "**Mutating global ABC registries in tests:** `ABC.register()` modifies process-wide state and has **no public unregister method**. Use a local test ABC or isolate the test process."
        ),
        h("Trade-offs"),
        list(
          "**ABC vs. Adapter vs. Protocol:** Use an **ABC** when subclasses genuinely benefit from shared concrete methods. Use an **Adapter** to wrap third-party types safely. Use a **Protocol** when you only care about structural shape and do not want to force inheritance."
        )
      ],
      // Section 5: Key takeaways & checkpoints
      [
        takeaway(
          "ABCs combine **nominal inheritance** with **optional shared implementation**; `ABCMeta` blocks instantiation until all abstract names are overridden.",
          "Always place `@abstractmethod` **closest to `def`** under `@property`, `@classmethod`, or `@staticmethod`.",
          "`ABC.register(Foreign)` makes `isinstance()` return `True` without inheriting methods or validating signatures — prefer a small **Adapter** when behavior is missing.",
          "Never assume `ABCMeta` checks parameter types or signatures; pair ABCs with static typing and contract tests."
        ),
        h("Check your understanding"),
        ask("A vendor wants its client recognized as an exporter without changing its base class. Would you register it?",
          "Only if the vendor client genuinely satisfies every method, signature, and invariant that consumers expect (including any concrete helper methods on the ABC).",
          "In most cases, prefer a small **Adapter** class — especially when semantics differ or shared framing/validation is required. `ABC.register()` cannot supply missing behavior."
        ),
        ask("How do you add batch export without breaking 40 existing implementations?",
          "Do **not** add a new `@abstractmethod` directly to the base ABC. Either add a concrete default `encode_batch` method that iterates over the existing `encode`, or define a separate optional batch capability (ABC or Protocol).",
          "Specify partial-failure semantics clearly before adopting a native batch path, and run the same contract tests against both default and native implementations."
        )
      ],
      // Section 6: Practice exercises
      [
        ex(1, "Abstract Property and Classmethod Order", "Easy",
          "Define an abstract base class `Storage(ABC)` with an abstract read-only property `name` and an abstract classmethod `scheme()`. Prove that a subclass missing either one raises `TypeError` on instantiation, and a complete subclass works cleanly.",
          "Place `@property` *above* `@abstractmethod` for `name`, and `@classmethod` *above* `@abstractmethod` for `scheme`.",
          [
            py("abc_order.py",`
from abc import ABC, abstractmethod

class Storage(ABC):
    @property
    @abstractmethod
    def name(self) -> str:
        raise NotImplementedError

    @classmethod
    @abstractmethod
    def scheme(cls) -> str:
        raise NotImplementedError

class Partial(Storage):
    @property
    def name(self) -> str:
        return "local"

class LocalStorage(Partial):
    @classmethod
    def scheme(cls) -> str:
        return "file"

try:
    Partial()  # type: ignore[abstract]
except TypeError:
    pass
else:
    raise AssertionError("Partial should be abstract")

s = LocalStorage()
assert (s.name, s.scheme()) == ("local", "file")
`),
            "Putting `@abstractmethod` innermost guarantees `@property` and `@classmethod` mark themselves abstract so `ABCMeta` blocks instantiating `Partial`."
          ]
        ),
        ex(2, "Backward-Compatible Default Batch Method", "Medium",
          "Extend the `Encoder` pattern with a **concrete** `encode_batch(self, events: list[str]) -> list[bytes]` method that delegates to `self.encode`. Create one legacy subclass implementing only `encode` and one optimized subclass overriding `encode_batch`, and run the same contract check on both.",
          "Implementing `encode_batch` concretely on the base ABC means existing subclasses keep working immediately while new ones can opt into a faster override.",
          [
            py("batch_abc.py",`
from abc import ABC, abstractmethod

class Encoder(ABC):
    @abstractmethod
    def encode(self, event: str) -> bytes:
        raise NotImplementedError

    def encode_batch(self, events: list[str]) -> list[bytes]:
        return [self.encode(event) for event in events]

class LegacyUTF8(Encoder):
    def encode(self, event: str) -> bytes:
        return event.encode("utf-8")

class FastBatchUTF8(Encoder):
    def encode(self, event: str) -> bytes:
        return event.encode("utf-8")

    def encode_batch(self, events: list[str]) -> list[bytes]:
        joined = "\\n".join(events).encode("utf-8")
        return joined.split(b"\\n") if events else []

def check_contract(enc: Encoder) -> None:
    assert enc.encode("a") == b"a"
    assert enc.encode_batch([]) == []
    assert enc.encode_batch(["a", "b"]) == [b"a", b"b"]

check_contract(LegacyUTF8())
check_contract(FastBatchUTF8())
`),
            "Both subclasses pass the identical contract check without breaking `LegacyUTF8`. Notice an extra edge case to consider in production: what if an event string inside `FastBatchUTF8` contains a literal newline?"
          ]
        ),
        ex(3, "Cache-Token-Aware Dispatch Lookup", "Challenging",
          "Build a tiny `RegistryCache` that caches `isinstance(obj, abc_cls)` results keyed by `(type(obj), abc_cls)` alongside `abc.get_cache_token()`. Show that after registering a virtual subclass, the token changes so the cache invalidates automatically instead of returning a stale `False`.",
          "Store `self._token = get_cache_token()` and `self._memo: dict[tuple[type, type], bool] = {}`. On each check, if `get_cache_token() != self._token`, clear `self._memo` and refresh `self._token`.",
          [
            py("cache_token_demo.py",`
from abc import ABC, abstractmethod, get_cache_token

class CheckCache:
    def __init__(self) -> None:
        self._token = get_cache_token()
        self._memo: dict[tuple[type, type], bool] = {}

    def is_instance(self, obj: object, abc_cls: type) -> bool:
        current = get_cache_token()
        if current != self._token:
            self._memo.clear()
            self._token = current
        key = (type(obj), abc_cls)
        if key not in self._memo:
            self._memo[key] = isinstance(obj, abc_cls)
        return self._memo[key]

class LocalMarker(ABC):
    @abstractmethod
    def ping(self) -> str: ...

class ThirdParty:
    def ping(self) -> str:
        return "pong"

cache = CheckCache()
tp = ThirdParty()
assert cache.is_instance(tp, LocalMarker) is False
LocalMarker.register(ThirdParty)
assert cache.is_instance(tp, LocalMarker) is True
`),
            "Without checking `get_cache_token()`, `cache` would have returned the stale cached `False` forever after `LocalMarker.register(ThirdParty)` ran. Comparing tokens invalidates external caches cleanly."
          ]
        )
      ],
      // Section 7: Multiple-choice questions
      [
        quiz(
          mcq("Where should `@abstractmethod` be placed when declaring an abstract read-only property?",
            [
              "Above `@property`",
              "Below `@property`, closest to the `def` statement",
              "Only on the class itself, not the method",
              "It does not matter; both orders behave identically"
            ],
            1,
            "`@abstractmethod` must sit closest to `def` so `@property` wraps the marked function and exposes `__isabstractmethod__ = True` to `ABCMeta`."
          ),
          mcq("You call `Encoder.register(Legacy)`. Which statement is **true**?",
            [
              "`Legacy` inherits `Encoder.framed` automatically",
              "`Encoder` is inserted at index 1 of `Legacy.__mro__`",
              "`ABCMeta` rejects `Legacy` if `Legacy.encode` has the wrong signature",
              "`isinstance(Legacy(), Encoder)` becomes `True`, even though `Legacy` neither inherits `framed` nor gets signature-checked"
            ],
            3,
            "Virtual registration only affects `isinstance`/`issubclass` checks and bumps `get_cache_token()`. It adds zero methods and performs zero signature validation."
          ),
          mcq("A concrete subclass `Bad(Encoder)` writes `encode = 42` instead of defining a method. What does Python do when you call `Bad()`?",
            [
              "It succeeds! `ABCMeta` only checks that the name `encode` is overridden without `__isabstractmethod__`",
              "It raises `TypeError` because `42` is not callable",
              "It raises `TypeError` because the signature does not match",
              "It raises `SyntaxError` at class definition time"
            ],
            0,
            "`ABCMeta` only tracks unresolved abstract names; it does not check whether the replacement is callable or accepts the right arguments. Always combine ABCs with static type checks and contract tests."
          ),
          mcq("Why is `abc.get_cache_token()` useful when building an external dispatch table?",
            [
              "It returns the total number of abstract methods defined in the process",
              "It returns the version number of the `abc` module",
              "It returns an opaque value that changes when virtual subclasses are registered, signaling caches to invalidate",
              "It unregisters virtual subclasses created during tests"
            ],
            2,
            "Whenever `ABC.register()` modifies virtual subclass relationships, `get_cache_token()` changes so external caches know stale negative/positive results must be cleared."
          )
        )
      ]
    ),

    // ================================================================
    // 8. Dataclasses
    // ================================================================
    lesson(
      // Section 1: Core mental model
      [
        "A **dataclass** automatically generates boilerplate methods — `__init__`, `__repr__`, `__eq__`, and optionally `__hash__` or ordering — from your class's annotated fields. Choosing *which* fields participate in equality, hashing, and `repr()` defines what your business record actually *means*.",
        "Think of a dataclass like a **printed shipping invoice**: the `sku`, `unit_cents`, and `quantity` determine whether two invoices describe the **same line item**, while a `trace` request ID stamped in the corner is just operational metadata — two invoices with different trace IDs are still the same order line.",
        "Decide your **construction and update rules** before chasing micro-optimizations. `kw_only=True` removes positional-argument mistakes, `frozen=True` encourages replacing records cleanly instead of mutating them in place, and `slots=True` tightens memory layout. Crucially, **none** of these options validate untrusted external input for you.",
        glossary(
          ["dataclass", "A `@dataclass`-decorated class that generates `__init__`, `__repr__`, `__eq__`, and optional methods from field annotations."],
          ["frozen=True", "Generates `__setattr__`/`__delattr__` that block ordinary attribute reassignment, encouraging immutable replacement via `replace()`."],
          ["slots=True", "Generates a replacement class defining `__slots__`, removing the per-instance `__dict__` to save memory and speed up attribute access."],
          ["InitVar", "A marker (`InitVar[T]`) for parameters passed into `__init__` and `__post_init__` that are **not** stored as fields on the instance."],
          ["ClassVar", "A typing marker for class-level attributes that `@dataclass` ignores when generating instance fields."],
          ["default_factory", "A zero-argument callable passed to `field(default_factory=...)` so each mutable instance gets its own fresh default (like `list` or `dict`)."]
        ),
        note("**CPython 3.13 / attrs 25.3.0 note:** `@dataclass(slots=True)` returns a **replacement class**, which can interact awkwardly with zero-argument `super()` and required `__init_subclass__` keyword arguments on 3.13 — use explicit two-argument `super(Cls, self)` where needed.")
      ],
      // Section 2: Under the hood
      [
        h("What @dataclass generates"),
        "The `@dataclass` decorator inspects annotations across the class and its bases, combines inherited fields, and generates methods onto the class. If you define `__post_init__`, the generated `__init__` calls it at the end — passing any `InitVar` arguments. If you write a **custom** `__init__` yourself, Python does **not** automatically call `__post_init__`. Neither `ClassVar` nor `InitVar` becomes an ordinary stored field.",
        "Inside a **frozen** dataclass, normal `self.total = ...` fails because `__setattr__` raises `FrozenInstanceError`. The generated initializer — and your `__post_init__` when computing derived fields — uses `object.__setattr__(self, name, value)` instead (adding slight construction overhead). When both `eq=True` and `frozen=True`, Python generates `__hash__` automatically, though calling `hash()` still raises `TypeError` if any equality-relevant field holds an unhashable value like a `list` or `dict`.",
        h("Comparing record representations"),
        table(
          ["Representation", "Semantics", "Performance question"],
          ["Slotted dataclass", "Named fields, same-type equality by default, optional freezing and keyword-only initialization", "How much memory do the references and actual field values occupy?"],
          ["`NamedTuple`", "Tuple storage, positional unpacking, and tuple-style equality even across compatible record types", "Does tuple interoperability help or silently equate unrelated records?"],
          ["`attrs.define`", "External dependency offering generated methods, converters, and validators with slots by default", "What do converters, validation, and assignment hooks cost for this workload?"]
        ),
        h("Mutable defaults and asdict()"),
        "Always use `field(default_factory=list)` instead of `items: list[str] = []` (Python rejects bare mutable defaults with `ValueError`). Also be cautious with `dataclasses.asdict()`: it recursively walks nested records and **deep-copies** many other values. Writing an explicit projection function or dict literal is usually much faster and avoids accidentally publishing internal fields."
      ],
      // Section 3: Worked example & walkthrough
      [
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
        h("Walking through invoice.py"),
        steps(
          "**Intentional field flags:** `total_cents` uses `init=False, compare=False` because it is computed from `unit_cents * quantity`. `trace` uses `compare=False, repr=False` so tracing metadata never affects equality, hashing, or log clutter.",
          "**Exact integer checks:** Using `type(self.quantity) is not int` rejects `bool` values (since `isinstance(True, int)` is `True` in Python!).",
          "**Derived field on frozen instance:** `object.__setattr__` sets `total_cents` once during `__post_init__`. Calling `replace(line, quantity=3)` builds a **new** instance, triggering `__post_init__` again so `updated.total_cents` automatically becomes `375`.",
          "**Slots verified:** `assert not hasattr(line, \"__dict__\")` confirms instances carry no per-instance attribute dictionary."
        ),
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
        table(
          ["One local run · CPython 3.13.5, attrs 25.3.0", "Construct · ns/op", "Read count · ns/op"],
          ["Slotted frozen dataclass", "268.4", "19.8"],
          ["`NamedTuple`", "183.4", "22.8"],
          ["Slotted frozen `attrs` class", "205.0", "17.8"]
        ),
        "In this run the tuple was cheapest to construct, while the `attrs` field was fastest to read. Repeating the experiment changed the ordering of the two slotted classes on reads. Treat small gaps as noise until they survive repeated runs across fresh processes.",
        "The benchmark compares positional construction and reads separately, with identical fields and no validators. Multiplying seconds for 100,000 operations by `10_000` converts directly to **nanoseconds per operation**. Compare medians on your target build and validate end-to-end throughput and peak memory before changing representations."
      ],
      // Section 4: Common pitfalls & trade-offs
      [
        h("Common dataclass pitfalls"),
        list(
          "**Thinking `frozen=True` means deeply immutable:** `frozen=True` only blocks reassigning field *names* on the dataclass. If a frozen record holds a `list` or `dict`, anyone can still mutate `record.items.append(...)` in place. Convert sequences to `tuple` at the boundary.",
          "**Using `unsafe_hash=True` on mutable records:** Forcing a hash onto a mutable dataclass lets it enter a `dict` or `set`, and then silently corrupts key lookup if any equality-relevant field changes later.",
          "**Ignoring CPython 3.13 slotted replacement quirks:** Avoid zero-argument `super()` in methods affected by the slotted replacement-class issue on 3.13 (use explicit two-argument `super(Cls, self)`), and note that required `__init_subclass__` keywords can fail when `@dataclass(slots=True)` builds its replacement class. Test decorated subclasses, pickling, and weak references.",
          "**Calling `asdict()` on hot paths:** Recursive deep-copying makes `asdict()` expensive and can accidentally leak private fields."
        ),
        h("Design trade-offs"),
        list(
          "**`NamedTuple` vs. slotted dataclass:** `NamedTuple` saves a few dozen nanoseconds on construction, **but** supports tuple equality across completely unrelated types (`Point(1, 2) == Vector(1, 2)` is `True`!) and breaks positional unpacking whenever you add a field.",
          "**`dataclass` vs. `attrs`:** `dataclass` is in the standard library with zero dependencies; `attrs` adds rich converters, validators, and slightly leaner frozen setup when an extra dependency is acceptable."
        )
      ],
      // Section 5: Key takeaways & checkpoints
      [
        takeaway(
          "Configure `compare=False`, `repr=False`, and `init=False` deliberately so equality and hashing reflect **business identity**, not incidental metadata.",
          "`frozen=True` prevents field reassignment, not mutation of nested lists/dicts — normalize collections to immutable types at the input boundary.",
          "`@dataclass(slots=True)` builds a replacement class; avoid bare `asdict()` on hot paths, and test `super()`, pickling, and weakrefs.",
          "Don't switch to `NamedTuple` solely for a tiny microbenchmark win — verify whether tuple-style cross-type equality and unpacking fit your API."
        ),
        h("Check your understanding"),
        ask("An object used as a dictionary key later receives a tracing ID. Should it change equality?",
          "No — exclude operational metadata like tracing IDs from equality and hashing (`compare=False, repr=False`) whenever it does not identify the business record.",
          "Keep the hash fields and equality fields strictly consistent, and add a test confirming dictionary lookup stays stable across `replace(obj, trace=\"new-id\")`."
        ),
        ask("A team proposes NamedTuple because a microbenchmark is faster. What could break?",
          "Tuple-compatible equality (`Point(1, 2) == (1, 2)` or even another 2-field `NamedTuple`), positional callers, serialization formats, and schema evolution.",
          "Adding a new field can break unpacking everywhere. Compare real end-to-end parsing and validation costs against the ~85 ns construction difference before committing to tuple semantics."
        )
      ],
      // Section 6: Practice exercises
      [
        ex(1, "Independent Mutable Defaults", "Easy",
          "Define a mutable `@dataclass` called `Cart` with `owner: str` and `items: list[str]` defaulting to an empty list using `default_factory`. Prove that appending to one cart's `items` does not affect a second cart, and add a `ClassVar[str]` named `currency` defaulting to `\"USD\"` confirming it is excluded from `__init__`.",
          "Use `items: list[str] = field(default_factory=list)` and `currency: ClassVar[str] = \"USD\"`.",
          [
            py("cart_dc.py",`
from dataclasses import dataclass, field, fields
from typing import ClassVar

@dataclass
class Cart:
    owner: str
    items: list[str] = field(default_factory=list)
    currency: ClassVar[str] = "USD"

a = Cart("Ada")
b = Cart("Grace")
a.items.append("book")
assert a.items == ["book"] and b.items == []
assert [f.name for f in fields(Cart)] == ["owner", "items"]
assert Cart.currency == "USD"
`),
            "`default_factory=list` calls `list()` freshly per instance, and `ClassVar` tells `@dataclass` to leave `currency` on the class rather than treating it as an instance field."
          ]
        ),
        ex(2, "Frozen Record with InitVar Normalization", "Medium",
          "Build a frozen, slotted, keyword-only dataclass `TagList` that accepts `raw_tags: InitVar[list[str]]`, normalizes them in `__post_init__` into an immutable, deduplicated, sorted `tags: tuple[str, ...] = field(init=False)`, and proves the record is hashable and unaffected if the caller mutates the original list afterward.",
          "Declare `raw_tags: InitVar[list[str]]` and define `def __post_init__(self, raw_tags: list[str]) -> None:` calling `object.__setattr__(self, \"tags\", tuple(sorted({t.strip().lower() for t in raw_tags if t.strip()})))`.",
          [
            py("taglist_dc.py",`
from dataclasses import InitVar, dataclass, field

@dataclass(frozen=True, slots=True, kw_only=True)
class TagList:
    name: str
    raw_tags: InitVar[list[str]]
    tags: tuple[str, ...] = field(init=False)

    def __post_init__(self, raw_tags: list[str]) -> None:
        cleaned = tuple(sorted({t.strip().lower() for t in raw_tags if t.strip()}))
        object.__setattr__(self, "tags", cleaned)

source = [" Python ", "typing", "python"]
rec = TagList(name="docs", raw_tags=source)
source.append("mutated")

assert rec.tags == ("python", "typing")
assert hash(rec) == hash(TagList(name="docs", raw_tags=["typing", "PYTHON"]))
assert not hasattr(rec, "raw_tags")
`),
            "Converting `raw_tags` to a `tuple` at the boundary makes the frozen record truly safe to hash and store in a `set` or `dict`, even after the caller mutates `source`. `InitVar` never lingers on the instance."
          ]
        ),
        ex(3, "Explicit Equality & Derived State vs. NamedTuple Trap", "Challenging",
          "Create a frozen, slotted dataclass `Money(amount_cents: int, currency: str)` and a `NamedTuple` `Coord(x: int, y: int)` vs. `Pixel(x: int, y: int)`. Demonstrate: (1) `Coord(1, 2) == Pixel(1, 2)` is unexpectedly `True` while two distinct dataclasses with identical fields are `False`, and (2) `replace()` on `InvoiceLine`-style `Money` with a `compare=False` `source` field keeps dictionary keys stable.",
          "Two separate `@dataclass` classes return `False` when compared with `==`, because generated `__eq__` checks `other.__class__ is self.__class__`. Two `NamedTuple` classes compare as plain tuples.",
          [
            py("equality_compare.py",`
from dataclasses import dataclass, field, replace
from typing import NamedTuple

class Coord(NamedTuple):
    x: int
    y: int

class Pixel(NamedTuple):
    x: int
    y: int

assert Coord(1, 2) == Pixel(1, 2)  # Tuple equality ignores type!

@dataclass(frozen=True, slots=True)
class CoordDC:
    x: int
    y: int

@dataclass(frozen=True, slots=True)
class PixelDC:
    x: int
    y: int

assert CoordDC(1, 2) != PixelDC(1, 2)

@dataclass(frozen=True, slots=True)
class Money:
    cents: int
    currency: str
    source: str = field(default="api", compare=False, repr=False)

ledger = {Money(500, "USD", source="web"): "paid"}
assert ledger[replace(Money(500, "USD"), source="batch")] == "paid"
`),
            "Dataclass equality checks class identity first, preventing accidental cross-type matches like `Coord(1, 2) == Pixel(1, 2)`. Marking operational metadata `compare=False` preserves both equality and hash lookup across replacements."
          ]
        )
      ],
      // Section 7: Multiple-choice questions
      [
        quiz(
          mcq("You decorate a class with `@dataclass(frozen=True)` and give it a field `tags: list[str]`. What happens if someone runs `obj.tags.append(\"x\")`?",
            [
              "Python raises `FrozenInstanceError`",
              "It succeeds — `frozen=True` blocks reassigning `obj.tags = ...`, not mutating the list object inside it",
              "`@dataclass` automatically converts `tags` to a `tuple`",
              "It creates a copy of `obj` with the updated list"
            ],
            1,
            "`frozen=True` only guards attribute assignment/deletion on the dataclass itself. To prevent mutation and allow safe hashing, convert collections to immutable types like `tuple` in `__post_init__`."
          ),
          mcq("Inside `__post_init__` of a `frozen=True` dataclass, how do you assign a derived field like `total_cents`?",
            [
              "`self.total_cents = value` works inside `__post_init__`",
              "`self.__dict__[\"total_cents\"] = value` (always works even with `slots=True`)",
              "`object.__setattr__(self, \"total_cents\", value)`",
              "You cannot compute derived fields on frozen dataclasses"
            ],
            2,
            "Ordinary assignment triggers the frozen `__setattr__` and raises `FrozenInstanceError`, and slotted dataclasses have no `__dict__`. Use `object.__setattr__(self, name, value)`."
          ),
          mcq("Which subtle semantic difference catches teams off guard when switching from a `@dataclass` to a `NamedTuple`?",
            [
              "`NamedTuple` cannot store integers and strings together",
              "`NamedTuple` instances cannot be placed in a dictionary",
              "`NamedTuple` does not support attribute access like `row.count`",
              "Two completely unrelated `NamedTuple` types (or a plain tuple) with matching elements compare equal with `==`"
            ],
            3,
            "`NamedTuple` inherits tuple equality, so `Coord(1, 2) == Pixel(1, 2) == (1, 2)`. Dataclass equality checks exact class identity by default."
          ),
          mcq("You define `trace: str = field(default=\"\", compare=False, repr=False)` on a frozen dataclass. How does `trace` affect `eq` and `hash`?",
            [
              "It is excluded from both equality comparison and hashing, so instances differing only in `trace` match as dict keys",
              "It is excluded from `eq` only; hashing still includes `trace`",
              "It prevents `__hash__` from being generated",
              "It makes `trace` unavailable as an attribute at runtime"
            ],
            0,
            "By default, `hash` follows `compare` (`hash=None` uses the same fields as `__eq__`), keeping the Python hash/equality invariant intact."
          )
        )
      ]
    ),

    // ================================================================
    // 9. Type hints
    // ================================================================
    lesson(
      // Section 1: Core mental model
      [
        "A **type hint** is a promise checked *before* your code runs (by tools like `mypy` or `pyright`). It is **not** a runtime shield! Writing `mode: Literal[\"live\", \"replay\"]` tells a static checker that `mode` must be one of those two strings — it does **not** stop an external JSON payload from smuggling in `\"silent\"` at runtime.",
        "Think of type hints like **color-coded customs tags** at an airport. Once a suitcase passes inspection at the **boundary** (your `parse()` function), every downstream room trusts its green tag without re-opening it. If you slap a green tag onto an uninspected bag using `cast()` or `Any`, contraband walks straight into production.",
        "Python uses **gradual typing**, so checked and unchecked modules can live side by side. Prefer **`object`** for untrusted external data (the checker forces you to narrow it with `isinstance` before using it). Avoid **`Any`**, which silently disables checks and spreads like dye through every expression it touches.",
        glossary(
          ["gradual typing", "A typing model allowing untyped and statically typed code to coexist in the same codebase."],
          ["Any vs. object", "`Any` permits nearly every operation (turning off checking); `object` accepts any value but forces narrowing (`isinstance`) before use."],
          ["narrowing", "Proving a more specific type inside a branch (e.g., after `isinstance(x, str)` or `if x == \"live\"`)."],
          ["Literal", "A type restricting a value to an explicit finite set of constants, such as `Literal[\"live\", \"replay\"]`."],
          ["Never", "The bottom type representing zero possible values — used for functions that always raise/exit and unreachable branches (`assert_never`)."],
          ["Annotated", "`Annotated[T, metadata]` attaches tool-readable metadata to type `T`; type checkers treat it simply as `T`, performing no runtime validation."],
          ["Self", "A type representing the actual receiver class (including subclasses) on methods and classmethods."]
        ),
        note("**CPython 3.13 note:** Ordinary function annotations are still evaluated at definition time unless postponed with `from __future__ import annotations`. By contrast, the PEP 695 `type Mode = ...` statement creates a `TypeAliasType` whose right-hand side is **lazily evaluated**.")
      ],
      // Section 2: Under the hood
      [
        h("Key typing constructs and their contracts"),
        table(
          ["Construct", "Contract", "Common misuse"],
          ["`TypeAlias` / `type`", "The older explicit marker and the newer `type` statement both name types. New aliases can have their own type parameters.", "An alias for `int` does not distinguish tenant IDs from invoice IDs. Consider `NewType` for a static distinction."],
          ["`Annotated[T, metadata]`", "Tools can attach rules or documentation while type checkers generally treat the value as `T`.", "The metadata itself performs **no** validation."],
          ["`Self`", "Tie a method's return type to the actual receiver class.", "A hard-coded base-class constructor violates the promise for subclasses."],
          ["`Literal`", "Constrain values to an explicit finite set for narrowing and dispatch.", "A string read from the environment needs a runtime check."],
          ["`Never`", "Bottom type with no possible values. Useful for impossible branches and functions that always raise.", "A function returning `None` normally **does** return and is not `Never`."]
        ),
        h("Runtime introspection with get_type_hints()"),
        "`typing.get_type_hints(obj)` resolves string/forward references and normally **strips** `Annotated` wrappers — pass `include_extras=True` when you want the attached metadata back. Keep in mind that resolving annotations can execute arbitrary expressions and fail if a referenced name was imported only inside `if TYPE_CHECKING:`. Only run hint introspection on trusted definitions outside hot paths."
      ],
      // Section 3: Worked example & walkthrough
      [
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
        h("Walking through modes.py"),
        steps(
          "**`object` at the ingress boundary:** `parse_mode(value: object)` and `Request.parse(cls, tenant: object, mode: object)` refuse to trust raw inputs. Checkers force explicit `isinstance` and value checks before returning `Mode` or `Request`.",
          "**`Never` terminates invalid paths:** `reject()` always raises `ValueError` and returns `Never`, so checkers know execution cannot fall past `reject(...)`.",
          "**`Self` preserves subclass types:** If a subclass `PriorityRequest(Request)` calls `PriorityRequest.parse(...)`, `-> Self` tells checkers the result is `PriorityRequest`, not plain `Request`.",
          "**Exhaustive `match` with `assert_never`:** If you add a third mode (say `\"shadow\"`) to `type Mode`, a static checker flags `assert_never(mode)` immediately until `destination()` handles it. At runtime, `assert_never` raises `AssertionError` if an unexpected value ever slips through.",
          "**Keeping extras:** `get_type_hints(Request, include_extras=True)[\"tenant\"]` prints `typing.Annotated[str, 'nonempty']`."
        ),
        "Keep one sharp boundary caveat in mind: calling `Request(\"\", \"invalid\")` directly bypasses `Request.parse()` because annotations are not enforced at runtime."
      ],
      // Section 4: Common pitfalls & trade-offs
      [
        h("Common type-hinting mistakes"),
        list(
          "**Treating `cast(int, val)` as conversion:** `cast` is a no-op at runtime — it only tells the checker to trust you. A JSON string `\"42\"` remains a `str` after `cast(int, \"42\")`.",
          "**Calling `isinstance(x, list[int])`:** Parameterized generics cannot be used in `isinstance()` (Python raises `TypeError`). Check `isinstance(x, list)` and validate each element separately.",
          "**Confusing `-> None` with `-> Never`:** A function that finishes normally without a `return` value returns `None`. `Never` is strictly for functions that *never* return normally (always raise, loop forever, or terminate the process).",
          "**Blanket `# type: ignore` around whole integrations:** Silencing an entire file hides real bugs. Wrap untyped dependencies behind a small typed façade, contain `Any` strictly inside that boundary, and test it with malformed inputs."
        ),
        h("Version & config trade-offs"),
        list(
          "**`TypeAlias` vs. `NewType`:** `Tenant: TypeAlias = str` is just another spelling of `str` (so `invoice_id` and `tenant_id` can be swapped silently). Use `TenantId = NewType(\"TenantId\", str)` when mixing up two IDs should be a type error.",
          "**Checker configuration:** Treat your checker version, flags, and target Python version as versioned project config so local checks and CI agree."
        )
      ],
      // Section 5: Key takeaways & checkpoints
      [
        takeaway(
          "Type hints prove **static consistency**, never runtime validity — always validate external data at the boundary with `object` inputs.",
          "Combine `Literal` unions with `match` and `assert_never()` so adding a new case immediately highlights every incomplete switch.",
          "`cast()`, `Annotated`, and `TypeAlias` perform zero validation/coercion at runtime; use `NewType` when distinct IDs shouldn't mix.",
          "Quarantine `Any` inside narrow typed façades rather than letting it leak across your service."
        ),
        h("Check your understanding"),
        ask("A typed queue accepts a new mode in staging but production sends it to the wrong sink. What should the release gate enforce?",
          "Validate external values before constructing the typed record, use a `Literal` union with exhaustive `assert_never()` dispatch, type-check **every** consumer, and test how an older consumer handles an unknown mode.",
          "Coordinate deployment order (consumers before producers) or version the message envelope so unrecognized modes fail loudly instead of falling into a wrong default branch."
        ),
        ask("A plugin scanner fails when reading hints even though the plugin imports successfully. Why?",
          "Deferred annotations (via `from __future__ import annotations` or PEP 695 `type` aliases) may refer to names imported only under `if TYPE_CHECKING:` — missing at runtime!",
          "When `get_type_hints()` tries to evaluate those strings at discovery time, it raises `NameError`. Define a stable runtime metadata interface for plugins and avoid evaluating untrusted annotations during discovery."
        )
      ],
      // Section 6: Practice exercises
      [
        ex(1, "Replace Any with object and Narrowing", "Easy",
          "Rewrite `def parse_port(raw: Any) -> int: return int(raw)` so it accepts `raw: object`, rejects `bool` (remember `isinstance(True, int)` is `True`!), accepts `int` or numeric `str` within `1..65535`, and raises `ValueError` via a `-> Never` helper on anything else.",
          "Check `if type(raw) is int:` for ints, `elif isinstance(raw, str) and raw.strip().isdigit():` for strings, and call `fail(\"invalid port\")` returning `Never` otherwise.",
          [
            py("parse_port.py",`
from typing import Never

def fail(msg: str) -> Never:
    raise ValueError(msg)

def parse_port(raw: object) -> int:
    if type(raw) is int:
        port = raw
    elif isinstance(raw, str) and raw.strip().isascii() and raw.strip().isdigit():
        port = int(raw.strip())
    else:
        fail("expected int or numeric str")
    if not 1 <= port <= 65535:
        fail(f"port out of range: {port}")
    return port

assert parse_port(8080) == 8080
assert parse_port("443") == 443
for bad in (True, 0, 70000, "abc", None):
    try:
        parse_port(bad)
    except ValueError:
        pass
    else:
        raise AssertionError(f"accepted {bad!r}")
`),
            "Taking `object` forces every branch to prove its type before use. Checking `type(raw) is int` explicitly rejects `True`/`False`, and `isascii().isdigit()` rejects Unicode superscripts like `'²'`."
          ]
        ),
        ex(2, "NewType vs. TypeAlias Safety", "Medium",
          "Show in a short script how `UserId = NewType(\"UserId\", int)` behaves at runtime (it is just an `int`, zero wrapper overhead) while distinguishing IDs statically from `OrderId = NewType(\"OrderId\", int)`. Write a `get_order(order_id: OrderId) -> str` stub and comment which call a static checker rejects.",
          "Use `from typing import NewType`. At runtime `UserId(7) == 7` and `type(UserId(7)) is int`, yet checkers treat `UserId` and `OrderId` as incompatible.",
          [
            py("newtype_ids.py",`
from typing import NewType

UserId = NewType("UserId", int)
OrderId = NewType("OrderId", int)

def fetch_order(order_id: OrderId) -> str:
    return f"order-{order_id}"

uid = UserId(101)
oid = OrderId(202)
assert type(uid) is int and uid == 101
assert fetch_order(oid) == "order-202"
# Static checker rejects: fetch_order(uid)  (UserId is not OrderId!)
# Static checker rejects: fetch_order(202)  (plain int is not OrderId!)
`),
            "`NewType` adds **zero** runtime object allocation — at runtime `UserId(x)` simply returns `x` — while preventing silent mix-ups between same-shaped IDs during static checking."
          ]
        ),
        ex(3, "Exhaustive Literal Dispatch & Annotated Bounds", "Challenging",
          "Define `type Role = Literal[\"viewer\", \"editor\", \"admin\"]`, a `can_delete(role: Role) -> bool` function using `match` and `assert_never`, and a dataclass `AccountPolicy` with `max_sessions: Annotated[int, \"1..100\"]`. Write a tiny runtime helper `extract_bounds` using `get_type_hints(..., include_extras=True)` to read the `\"1..100\"` metadata and validate an integer against it.",
          "Import `get_args` from `typing` to split `Annotated[int, \"1..100\"]` into `(int, \"1..100\")`.",
          [
            py("exhaustive_roles.py",`
from dataclasses import dataclass
from typing import Annotated, Literal, assert_never, get_args, get_type_hints

type Role = Literal["viewer", "editor", "admin"]

def can_delete(role: Role) -> bool:
    match role:
        case "admin":
            return True
        case "viewer" | "editor":
            return False
        case _:
            assert_never(role)

@dataclass(frozen=True)
class AccountPolicy:
    role: Role
    max_sessions: Annotated[int, "1..100"]

def validate_range(cls: type, field_name: str, value: int) -> int:
    hint = get_type_hints(cls, include_extras=True)[field_name]
    _, spec = get_args(hint)
    lo, hi = (int(part) for part in spec.split(".."))
    if not lo <= value <= hi:
        raise ValueError(f"{field_name} must be in {lo}..{hi}")
    return value

assert can_delete("admin") is True
assert can_delete("editor") is False
assert validate_range(AccountPolicy, "max_sessions", 5) == 5
try:
    validate_range(AccountPolicy, "max_sessions", 500)
except ValueError:
    pass
else:
    raise AssertionError("out-of-range value accepted")
`),
            "`Annotated` metadata does nothing by itself — it only enforces rules when a helper like `validate_range` (or a library like Pydantic) explicitly reads `include_extras=True` and executes the check."
          ]
        )
      ],
      // Section 7: Multiple-choice questions
      [
        quiz(
          mcq("What happens at runtime if you pass `\"99\"` to `x = cast(int, \"99\")`?",
            [
              "Python converts `\"99\"` to the integer `99`",
              "Python raises `TypeError` because `\"99\"` is not an `int`",
              "Nothing — `cast` returns `\"99\"` unchanged as a `str`; it only changes what static checkers assume",
              "Python wraps `\"99\"` in an `Annotated` object"
            ],
            2,
            "`typing.cast` is a pure runtime no-op (`return val`). It never coerces or validates data."
          ),
          mcq("Why is `def parse(raw: object) -> Mode:` safer than `def parse(raw: Any) -> Mode:`?",
            [
              "`object` forces static checkers to require narrowing (e.g. `isinstance`) before calling methods on `raw`, whereas `Any` disables checking",
              "`object` automatically validates JSON strings at runtime",
              "`Any` raises `SyntaxError` in Python 3.13",
              "`object` prevents `ValueError` from escaping"
            ],
            0,
            "`Any` turns off static verification and spreads silently through expressions. `object` accepts everything at the boundary while forcing explicit checks inside."
          ),
          mcq("Which return annotation accurately describes a function that **always** raises `ValueError` and never returns normally?",
            [
              "`-> None`",
              "`-> Never`",
              "`-> object`",
              "`-> Literal[False]`"
            ],
            1,
            "`-> None` means the function returns normally with value `None`. `-> Never` is the bottom type for functions that never return (always raise or exit)."
          ),
          mcq("Why can `get_type_hints(Plugin)` raise `NameError` even after `import plugin` succeeds?",
            [
              "`get_type_hints` strips `Annotated` metadata by default",
              "`type Mode = ...` cannot contain `Literal` strings",
              "CPython 3.13 forbids inspecting dataclass annotations",
              "Postponed/deferred annotations may reference types imported only inside `if TYPE_CHECKING:` that do not exist at runtime"
            ],
            3,
            "Evaluating postponed annotation strings requires the referenced names to exist in the runtime namespace; `TYPE_CHECKING`-only imports are absent when Python actually executes."
          )
        )
      ]
    ),

    // ================================================================
    // 10. Generics
    // ================================================================
    lesson(
      // Section 1: Core mental model
      [
        "A **type parameter** (like `[T]`) lets a function or class describe a **relationship between types** instead of throwing type information away. A `first(items)` function should return the same element type its caller passed in; a `transform(x, fn)` helper should preserve `x`'s type until `fn` converts it to `U`. Replacing both with `object` erases those links.",
        "**Variance** answers a deceptively simple question: if `Payment` is a subtype of `Event`, when can a generic wrapper over `Payment` safely stand in for a wrapper over `Event`? Follow the **direction data flows**:",
        list(
          "**Read-only producer (covariant):** A `Source[Payment]` only hands values *out*. Every `Payment` is an `Event`, so it works anywhere a `Source[Event]` is expected.",
          "**Write-only consumer (contravariant):** A `Sink[Event]` only takes values *in*. Because it can accept *any* `Event`, it works anywhere a `Sink[Payment]` is required!",
          "**Read-and-write container (invariant):** A mutable `list[Payment]` works in both directions, so it is **neither** — treating it as `list[Event]` would let someone append a `Refund` into a list promised to hold only `Payment`s."
        ),
        glossary(
          ["type parameter", "A placeholder such as `[T]` in `class Box[T]` or `def first[T](...)` representing a caller-chosen type."],
          ["variance", "The rule governing how subtyping of `T` translates to subtyping of `Generic[T]` (covariant, contravariant, or invariant)."],
          ["covariant", "Preserves subtype direction: `Source[Payment]` is a subtype of `Source[Event]` (typical for read-only outputs)."],
          ["contravariant", "Reverses subtype direction: `Sink[Event]` is a subtype of `Sink[Payment]` (typical for write-only inputs)."],
          ["invariant", "Forbids substitution in either direction (typical for mutable read+write containers like `list[T]` or `dict[K, V]`)."],
          ["TypeVarTuple", "A variadic type parameter (`*Ts` in PEP 695) that preserves the exact length and element types of heterogeneous tuples."]
        ),
        note("**PEP 695 / Python 3.13 note:** You can declare type parameters inline on classes (`class Box[T]`), functions (`def transfer[T](...)`), and type aliases (`type Batch[T] = ...`). Type checkers **automatically infer** variance for PEP 695 class parameters from how they appear in the interface (while `ParamSpec` and `TypeVarTuple` are treated as invariant).")
      ],
      // Section 2: Under the hood
      [
        h("Variance rules at a glance"),
        table(
          ["Interface", "If `Payment` is an `Event`", "Safety argument"],
          ["Covariant `Source[T]`", "`Source[Payment]` can supply a `Source[Event]` consumer.", "Every `Payment` produced is an `Event`."],
          ["Contravariant `Sink[T]`", "`Sink[Event]` can be used where `Sink[Payment]` is required.", "It accepts every `Payment`, plus other events."],
          ["Invariant `Buffer[T]`", "A mutable `Buffer[Payment]` generally cannot substitute for `Buffer[Event]`.", "A caller might insert a `Refund` into storage promising only `Payment` values."],
          ["Variadic `tuple[*Ts]`", "One type parameter pack can retain the individual types and order of a heterogeneous tuple.", "A method must preserve the actual positional relationship, not merely return a union."]
        ),
        h("Bounds, constraints, and runtime erasure"),
        list(
          "**Bound (`T: Event`):** Accepts `Event` or any subclass (like `Payment`) and preserves the exact subclass type in the return value.",
          "**Constraints (`T: (str, bytes)`):** Restricts `T` to exactly one of the listed types — useful when a function works identically on `str` or `bytes` but must not mix them.",
          "**Runtime specialization is just metadata:** Calling `Box[int](1)` creates an ordinary `Box` instance sharing the same methods as `Box[str](\"a\")`. CPython does **not** compile separate machine code per type argument.",
          "**`get_origin` and `get_args`:** Inspect typing alias objects (e.g. `Source[Payment]` → origin `Source`, args `(Payment,)`) — never as proof about the live elements inside a container."
        )
      ],
      // Section 3: Worked example & walkthrough
      [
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
        h("Walking through dispatch.py"),
        steps(
          "**Covariant producer:** `Source[T]` only returns `T`, so assigning `events: Source[Event] = payments` (`Source[Payment]`) is completely type-safe.",
          "**Contravariant consumer:** `Sink[T]` only accepts `T` (positional-only `/`), so assigning `payment_sink: Sink[Payment] = all_events` (`Sink[Event]`) is safe — the ledger accepts any `Event`, including every `Payment`.",
          "**Type-preserving transfer:** `transfer(payments, payment_sink)` links both sides through `[T]`, returning `Payment` (not degraded to `Event` or `object`).",
          "**Runtime inspection:** `get_origin(Source[Payment])` returns `Source`, and `get_args(Source[Payment])` returns `(Payment,)`."
        ),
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
        "`tag` uses the classic `TypeVarTuple(\"Columns\")` syntax while `untag[*Ts]` uses the concise inline PEP 695 pack syntax. Both preserve the exact positional column types `(int, bytes, bool)` rather than collapsing them into `tuple[int | bytes | bool, ...]`. Contrast this with `ParamSpec` (`**P`), which captures a *callable's* parameter list including keywords. Tuple unpacking creates a new tuple while sharing references to the existing elements."
      ],
      // Section 4: Common pitfalls & trade-offs
      [
        h("Common generic pitfalls"),
        list(
          "**Accidental invariance from writable attributes:** Exposing a public writable attribute `value: T` on a class you intended to be read-only forces checkers to infer `T` as **invariant**. Use a read-only `@property` or producer `Protocol` when callers should only read.",
          "**Over-using type parameters:** A type parameter that appears only *once* in a signature (e.g., `def log[T: Event](e: T) -> None:`) adds no relationship — just write `def log(e: Event) -> None:`.",
          "**Mixing up `bound` vs. constraints:** Use `T: Event` when you want *any* subtype of `Event`. Use `T: (str, bytes)` only when callers must pick one exact type from the tuple and not mix them.",
          "**Assuming generics exist as specialized runtime types:** Checking `isinstance(x, Source[Payment])` or `isinstance(x, list[int])` fails at runtime with `TypeError`."
        ),
        h("Trade-offs"),
        list(
          "**`list[Event]` vs. `Sequence[Event]` / `Iterable[Event]`:** Accepting `list[Event]` prevents callers from passing `list[Payment]`, tuples, or generators. Always accept the narrowest read-only abstraction (`Iterable` or `Sequence`) unless you genuinely mutate the caller's list."
        )
      ],
      // Section 5: Key takeaways & checkpoints
      [
        takeaway(
          "Use generics `[T]` to **connect types** across inputs and outputs; drop unused single-occurrence type parameters.",
          "**Read-only outputs** are covariant (`Source[Payment]` → `Source[Event]`); **write-only inputs** are contravariant (`Sink[Event]` → `Sink[Payment]`); **mutable read+write** containers are invariant (`list[T]`).",
          "PEP 695 syntax (`class Box[T]`, `def f[*Ts]`) scopes parameters locally and automatically infers variance on classes.",
          "Generic type arguments are erased metadata at runtime — validate container elements separately with concrete schemas."
        ),
        h("Check your understanding"),
        ask("A bulk API accepts list[Event] and will only read it. Why reject a caller’s list[Payment]?",
          "`list[T]` is **invariant** because it is mutable: the signature `list[Event]` gives the function permission to append a `Refund` or other `Event` into the caller's `list[Payment]`.",
          "Change the parameter annotation to `Sequence[Event]` (covariant, ordered read-only) or `Iterable[Event]` (covariant, single-pass). Copy into a private `list` inside if you need internal mutation."
        ),
        ask("A runtime check against Source[Payment] raises TypeError. How should a plugin validate its input?",
          "Parameterized generics and protocols express **static** relationships that cannot be verified by `isinstance()` at runtime.",
          "Validate the plugin boundary separately (e.g., an unparameterized protocol check or adapter) and decode/validate each produced record against a concrete schema."
        )
      ],
      // Section 6: Practice exercises
      [
        ex(1, "Fix an Overly Strict Container Signature", "Easy",
          "Write a function `total_keys(events: Sequence[Event]) -> list[str]` (using `collections.abc.Sequence`) and verify it accepts both `list[Payment]` and `tuple[Payment, ...]` without copying — unlike `list[Event]`.",
          "`Sequence` is covariant and read-only, so `list[Payment]` and `tuple[Payment, ...]` both satisfy `Sequence[Event]`.",
          [
            py("sequence_covariant.py",`
from collections.abc import Sequence
from dataclasses import dataclass

@dataclass(frozen=True)
class Event:
    key: str

@dataclass(frozen=True)
class Payment(Event):
    cents: int

def total_keys(events: Sequence[Event]) -> list[str]:
    return [e.key for e in events]

batch_list: list[Payment] = [Payment("p-1", 100), Payment("p-2", 200)]
batch_tuple: tuple[Payment, ...] = (Payment("p-3", 300),)
assert total_keys(batch_list) == ["p-1", "p-2"]
assert total_keys(batch_tuple) == ["p-3"]
`),
            "Because `total_keys` only reads, `Sequence[Event]` lets callers pass `list[Payment]` and `tuple[Payment, ...]` directly while keeping mutation off-limits."
          ]
        ),
        ex(2, "Bounded Generic Helper Preserving Subtype", "Medium",
          "Write a PEP 695 generic function `newest[T: Event](items: Sequence[T]) -> T` that picks the last item from a non-empty sequence (raising `ValueError` if empty), preserving the exact subtype (`Payment` stays `Payment`, not degraded to `Event`). Test it with both `list[Event]` and `list[Payment]`.",
          "Declare `def newest[T: Event](items: Sequence[T]) -> T:`. Check `if not items: raise ValueError(...)` and return `items[-1]`.",
          [
            py("bounded_newest.py",`
from collections.abc import Sequence
from dataclasses import dataclass

@dataclass(frozen=True)
class Event:
    key: str

@dataclass(frozen=True)
class Payment(Event):
    cents: int

def newest[T: Event](items: Sequence[T]) -> T:
    if not items:
        raise ValueError("empty event sequence")
    return items[-1]

payments = [Payment("p-1", 100), Payment("p-2", 250)]
last = newest(payments)
assert last.cents == 250  # Static type is Payment, not Event!
assert last.key == "p-2"
`),
            "With `def newest(items: Sequence[Event]) -> Event`, `last.cents` would be rejected by a type checker. Bounding `T: Event` keeps access to `.key` inside `newest` while preserving `Payment` for callers."
          ]
        ),
        ex(3, "Variadic Tuple Prefix/Suffix Helper", "Challenging",
          "Using PEP 695 `TypeVarTuple` syntax (`[*Ts]`), write `attach_id[*Ts](row_id: int, row: tuple[*Ts]) -> tuple[int, *Ts]` and `drop_last[*Ts](row: tuple[*Ts, str]) -> tuple[*Ts]`, and verify runtime behavior alongside `get_origin`/`get_args` inspection on a generic class `Box[T]`.",
          "Use tuple unpacking `(row_id, *row)` and slicing `row[:-1]`.",
          [
            py("variadic_helpers.py",`
from typing import get_args, get_origin

def attach_id[*Ts](row_id: int, row: tuple[*Ts]) -> tuple[int, *Ts]:
    return (row_id, *row)

def drop_last[*Ts](row: tuple[*Ts, str]) -> tuple[*Ts]:
    return row[:-1]

class Box[T]:
    def __init__(self, value: T) -> None:
        self.value = value

tagged: tuple[int, str, float, bool] = attach_id(7, ("ok", 3.5, True))
assert tagged == (7, "ok", 3.5, True)
trimmed: tuple[int, float] = drop_last((1, 2.0, "end"))
assert trimmed == (1, 2.0)
assert get_origin(Box[int]) is Box
assert get_args(Box[int]) == (int,)
assert type(Box[int](1)) is type(Box[str]("a"))
`),
            "`attach_id` and `drop_last` keep every column's exact positional type. Meanwhile `type(Box[int](1)) is type(Box[str](\"a\"))` confirms Python erases type arguments on live instances at runtime."
          ]
        )
      ],
      // Section 7: Multiple-choice questions
      [
        quiz(
          mcq("Assuming `Payment` is a subclass of `Event`, why does a static type checker **reject** passing `list[Payment]` to a function expecting `list[Event]`?",
            [
              "`list` does not support subclasses at runtime",
              "`list[T]` is invariant — the function could legally append a different `Event` (like `Refund`) into the caller's `list[Payment]`",
              "`list[T]` is contravariant, so only `list[object]` is accepted",
              "PEP 695 forbids parameterizing built-in containers"
            ],
            1,
            "Mutable containers both read and write `T`, making them invariant. Change the parameter to `Sequence[Event]` or `Iterable[Event]` when the function only reads."
          ),
          mcq("`Sink[T]` only accepts values through `def write(self, value: T, /) -> None`. If `Payment` is a subclass of `Event`, which assignment is type-safe?",
            [
              "`s: Sink[Event] = PaymentOnlySink()`",
              "`s: list[Event] = list_of_payments`",
              "`s: Sink[Payment] = AllEventsSink()`",
              "Neither — all protocols are strictly invariant"
            ],
            2,
            "`Sink[T]` is contravariant: a sink that handles *any* `Event` safely handles every `Payment`, because every `Payment` is an `Event`."
          ),
          mcq("At runtime, what is the relationship between `Box[int](1)` and `Box[str](\"a\")`?",
            [
              "They are instances of the exact same `Box` class — CPython does not generate specialized classes per type argument",
              "CPython compiles two separate C structs optimized for `int` and `str`",
              "`type(Box[int](1))` is `GenericAlias`",
              "`Box[int](1)` raises `TypeError` because generic classes cannot be instantiated"
            ],
            0,
            "Generic specialization (`Box[int]`) creates typing metadata (`get_origin`/`get_args`), not a distinct runtime class. Live instances share the origin class `Box`."
          ),
          mcq("When does `T: (str, bytes)` (constraints) differ from `T: Event` (bound)?",
            [
              "Constraints allow any subtype of `str` or `bytes` to be mixed in a single list",
              "Constraints only work on classes, never on functions",
              "Bounds require PEP 695 `TypeVarTuple`",
              "Constraints pick **one exact alternative** from the listed types, whereas a bound permits **any subtype** of the bound type"
            ],
            3,
            "With a bound (`T: Event`), `T` can be `Event`, `Payment`, or any subclass. With constraints (`T: (str, bytes)`), `T` must be either `str` or `bytes` consistently."
          )
        )
      ]
    ),

    // ================================================================
    // 11. Protocols
    // ================================================================
    lesson(
      // Section 1: Core mental model
      [
        "A **`Protocol`** defines a **structural contract** — Python's statically checked version of duck typing. Instead of asking \"did you inherit from my base class?\", a `Protocol` asks \"do you have the exact methods and attributes the caller needs?\" Any unrelated class with compatible members satisfies it automatically.",
        "Think of a `Protocol` like an **electrical wall outlet** rather than a **brand membership card**. A toaster, a lamp, and a laptop charger do not inherit from a shared `ApplianceBase` factory — they simply share the right plug shape. Your business code states the plug shape it needs, and adapters plug straight in.",
        "Remember that **shape is only half the contract**. Two `put(key, value)` methods can share the exact same signature while one only buffers in RAM and the other commits durably to disk. Capture those behavioral guarantees in documentation and a reusable contract test suite.",
        glossary(
          ["Protocol", "A `typing.Protocol` subclass defining members checked structurally by static type checkers without requiring inheritance."],
          ["structural subtyping", "Type compatibility based on matching members and signatures (\"walks like a duck\") rather than explicit inheritance."],
          ["nominal subtyping", "Type compatibility based on explicit class inheritance (e.g., `class UTF8(Encoder):`)."],
          ["@runtime_checkable", "A decorator allowing limited `isinstance()` checks against a `Protocol` — verifies member **existence** only, not signatures or behavior."],
          ["positional-only (/)", "Parameters before `/` in a signature; removes parameter-name matching requirements for structural compatibility."]
        ),
        note("**Python 3.12+ / 3.13 note:** `@runtime_checkable` `isinstance()` checks use `inspect.getattr_static` and **freeze** the required member set when the protocol class is created. Objects relying on dynamic `__getattr__` may fail runtime checks, while a broken `@property` can still appear present.")
      ],
      // Section 2: Under the hood
      [
        h("What structural checkers verify"),
        "Static checkers compare parameter kinds, accepted argument types, and return types. Parameter **names** matter whenever a caller might pass a keyword argument — adding a positional-only slash (`/`) deliberately tells callers and checkers that parameter names are irrelevant (so `put(self, key, value, /)` matches `put(self, name, body, /)`). Writable protocol attributes normally force invariant typing because consumers may read *and* assign through them.",
        h("Matching the evidence to the question"),
        table(
          ["Question", "Appropriate evidence"],
          ["Does this adapter type-check at the call site?", "Structural comparison by a configured static checker."],
          ["Are names visible for a coarse plugin diagnostic?", "An unparameterized `@runtime_checkable` check with documented limitations."],
          ["Can the operation tolerate retries and conflicting writes?", "Behavior tests with explicit return values and failure injection."],
          ["Does the framework need inherited algorithm steps?", "An ABC, composition, or a concrete helper. Implicit protocol conformance supplies **no** implementation."]
        ),
        h("Limitations of @runtime_checkable"),
        "Using `issubclass()` against a `@runtime_checkable` protocol that declares **data attributes** raises `TypeError`. Protocol `isinstance()` checks are also significantly slower than ordinary nominal checks — inspect once at the integration boundary rather than inside a tight loop over millions of records."
      ],
      // Section 3: Worked example & walkthrough
      [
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
        h("Walking through contracts.py"),
        steps(
          "**Positional-only flexibility:** `PutOnce.put` uses `/`, so `MemoryStore` can freely rename its parameters from `(key, value)` to `(name, body)` and still conform structurally.",
          "**Behavioral contract (`verify`):** Beyond signature matching, `verify()` tests idempotency: first insert returns `True`, identical replay returns `False`, and conflicting payload for the same key raises `ValueError` without corrupting existing data.",
          "**The `@runtime_checkable` trap:** `WrongShape.put(self) -> int` takes **zero** arguments and returns `int`, yet `isinstance(WrongShape(), PutOnce)` **still returns `True`**! It only verified that an attribute named `put` exists.",
          "**Static vs. runtime:** A static checker rejects `verify(WrongShape())` immediately, while `MemoryStore` only proves single-threaded behavior — a real shared store needs atomic conditional writes."
        )
      ],
      // Section 4: Common pitfalls & trade-offs
      [
        h("Common protocol pitfalls"),
        list(
          "**Trusting `@runtime_checkable` for signature validation:** `isinstance(obj, Proto)` checks attribute names only — wrong parameter counts, wrong types, and broken properties all slip straight through.",
          "**Mirroring an entire vendor SDK in one giant protocol:** Huge protocols couple business logic to irrelevant methods and make test fakes miserable to write. Define tiny, single-capability protocols focused on what the *consumer* actually calls.",
          "**Forgetting keyword-name sensitivity:** Omitting `/` in `def put(self, key: str, value: bytes)` forces every implementing class to use the exact names `key` and `value`.",
          "**Assuming read-only protocol properties guarantee immutability:** A read-only `@property` on a protocol only promises *this consumer* won't assign to it — the underlying object may still mutate underneath you during an `await`. Capture snapshots or version tokens when stability matters."
        ),
        h("Trade-offs"),
        list(
          "**`Protocol` vs. `ABC`:** Use a **`Protocol`** for decoupled dependencies, third-party adapters, and clean test fakes. Use an **`ABC`** when subclasses need to inherit shared concrete methods."
        )
      ],
      // Section 5: Key takeaways & checkpoints
      [
        takeaway(
          "Protocols express **consumer-owned structural contracts** — unrelated classes conform automatically without inheriting anything.",
          "Use positional-only `/` when parameter names should not lock down implementers; avoid giant \"mirror the whole SDK\" protocols.",
          "`@runtime_checkable` checks attribute **presence only** (since 3.12 via `inspect.getattr_static`); never mistake it for signature or behavior validation.",
          "Pair every protocol with a reusable **contract test suite** verifying semantics like idempotency, retries, and conflicts."
        ),
        h("Check your understanding"),
        ask("A plugin passes isinstance but fails on the first keyword call. What changed?",
          "`@runtime_checkable` `isinstance()` only checked that the method name existed — it never inspected parameter names, counts, or kinds.",
          "Compare the plugin's keyword parameter names and positional/keyword kinds against the protocol. Use positional-only `/` when parameter names are intentionally irrelevant, or wrap the plugin behind a tested adapter."
        ),
        ask("How would you validate a database adapter against the same contract as MemoryStore?",
          "Run the exact same `verify()` contract suite against a fresh, isolated database namespace, then add real-world tests a memory fake cannot cover.",
          "Specifically test concurrent duplicate writes, connection loss right after commit, and process restarts — verifying the final persisted payload directly."
        )
      ],
      // Section 6: Practice exercises
      [
        ex(1, "Small Consumer-Owned Clock Protocol", "Easy",
          "Define a `Clock(Protocol)` with a single method `now(self) -> float`. Write `is_expired(deadline: float, clock: Clock) -> bool`, a real `SystemClock` using `time.monotonic`, and a deterministic `FakeClock` for tests — **without** inheriting from `Clock`.",
          "Keep `FakeClock` simple with a `.value` attribute you can advance manually between assertions.",
          [
            py("clock_proto.py",`
from time import monotonic
from typing import Protocol

class Clock(Protocol):
    def now(self) -> float: ...

class SystemClock:
    def now(self) -> float:
        return monotonic()

class FakeClock:
    def __init__(self, start: float = 0.0) -> None:
        self.current = start

    def now(self) -> float:
        return self.current

def is_expired(deadline: float, clock: Clock) -> bool:
    return clock.now() >= deadline

fake = FakeClock(10.0)
assert not is_expired(15.0, fake)
fake.current = 15.0
assert is_expired(15.0, fake)
assert isinstance(is_expired(0.0, SystemClock()), bool)
`),
            "Neither `SystemClock` nor `FakeClock` imports or subclasses `Clock` — both match structurally, keeping business logic tiny and tests 100% deterministic."
          ]
        ),
        ex(2, "Compose Small Protocols (Reader + Closer)", "Medium",
          "Define two tiny protocols `Reader(Protocol)` (`read(self, n: int, /) -> bytes`) and `Closer(Protocol)` (`close(self) -> None`). Combine them into `ReadCloser(Reader, Closer, Protocol)`. Write a function accepting `ReadCloser` and verify it works with an unrelated class implementing both methods.",
          "Inherit from both `Reader`, `Closer`, and `Protocol` when composing protocols.",
          [
            py("compose_proto.py",`
from typing import Protocol

class Reader(Protocol):
    def read(self, n: int, /) -> bytes: ...

class Closer(Protocol):
    def close(self) -> None: ...

class ReadCloser(Reader, Closer, Protocol):
    pass

class BufferStream:
    def __init__(self, data: bytes) -> None:
        self._data = data
        self.closed = False

    def read(self, count: int, /) -> bytes:
        chunk, self._data = self._data[:count], self._data[count:]
        return chunk

    def close(self) -> None:
        self.closed = True

def drain(stream: ReadCloser) -> bytes:
    try:
        return stream.read(100)
    finally:
        stream.close()

bs = BufferStream(b"hello")
assert drain(bs) == b"hello"
assert bs.closed is True
`),
            "Small, single-purpose protocols let read-only helpers accept `Reader`, cleanup helpers accept `Closer`, and `drain` require the combined `ReadCloser` — no bloated interface needed."
          ]
        ),
        ex(3, "Dynamic __getattr__ vs. @runtime_checkable (Python 3.12+)", "Challenging",
          "Demonstrate the Python 3.12+ `@runtime_checkable` behavior: create a `@runtime_checkable` protocol `Greeter(Protocol)` with `def greet(self, name: str, /) -> str: ...`, a normal class `StaticGreeter`, and a dynamic class `ProxyGreeter` that exposes `greet` only via `__getattr__`. Assert `isinstance(StaticGreeter(), Greeter)` is `True` while `isinstance(ProxyGreeter(), Greeter)` is `False` (even though `.greet(\"Ada\")` actually works!).",
          "Since Python 3.12, `@runtime_checkable` uses `inspect.getattr_static()`, which skips `__getattr__` completely.",
          [
            py("runtime_getattr_trap.py",`
from typing import Protocol, runtime_checkable

@runtime_checkable
class Greeter(Protocol):
    def greet(self, name: str, /) -> str: ...

class StaticGreeter:
    def greet(self, name: str, /) -> str:
        return f"hi {name}"

class ProxyGreeter:
    def __getattr__(self, attr: str):
        if attr == "greet":
            return lambda name: f"proxy hi {name}"
        raise AttributeError(attr)

s = StaticGreeter()
p = ProxyGreeter()
assert isinstance(s, Greeter) is True
assert isinstance(p, Greeter) is False
assert p.greet("Ada") == "proxy hi Ada"  # Works at runtime anyway!
`),
            "Because `@runtime_checkable` relies on `inspect.getattr_static`, dynamic proxies using `__getattr__` fail `isinstance()` even though calling `p.greet(\"Ada\")` works cleanly. Keep proxies explicit or avoid runtime protocol checks on dynamic wrappers."
          ]
        )
      ],
      // Section 7: Multiple-choice questions
      [
        quiz(
          mcq("What does `isinstance(WrongShape(), PutOnce)` return when `WrongShape.put` takes zero arguments instead of `(key: str, value: bytes, /)`?",
            [
              "`False` — Python compares parameter counts",
              "`TypeError` — protocols cannot be checked with `isinstance()`",
              "`True` — `@runtime_checkable` only verifies that an attribute named `put` exists statically",
              "`False` — return type `int` does not match `bool`"
            ],
            2,
            "`@runtime_checkable` checks member *presence* only; it does not verify signatures, parameter kinds, or return types."
          ),
          mcq("Why does `PutOnce.put` declare `def put(self, key: str, value: bytes, /) -> bool: ...` with a trailing slash `/`?",
            [
              "To make `put` positional-only so conforming classes can choose different parameter names (like `name` and `body`)",
              "To enable `@runtime_checkable` automatically",
              "To mark `put` as abstract like `@abstractmethod`",
              "To prevent subclasses from overriding `put`"
            ],
            0,
            "Positional-only parameters remove keyword-name matching from structural checking, giving implementers freedom to name parameters idiomatically."
          ),
          mcq("When should you prefer an **ABC** over a **`Protocol`**?",
            [
              "When you need zero coupling with third-party vendor classes",
              "When subclasses should inherit shared concrete algorithm steps alongside the contract",
              "When you only call one method on the collaborator",
              "When you want to use `isinstance()` inside a hot loop without any overhead"
            ],
            1,
            "Implicit `Protocol` conformance supplies zero inherited code. Choose an ABC when a base class legitimately owns shared implementation."
          ),
          mcq("Since Python 3.12, why might an object implementing methods dynamically via `__getattr__` fail `isinstance(obj, MyRuntimeProtocol)`?",
            [
              "`__getattr__` was removed from Python 3.12",
              "Protocols forbid returning lambdas",
              "Runtime protocol checks require `issubclass()` instead",
              "`@runtime_checkable` uses `inspect.getattr_static()`, which ignores dynamic `__getattr__` lookups"
            ],
            3,
            "Using `inspect.getattr_static()` prevents `isinstance()` from running arbitrary descriptors or `__getattr__` hooks — which also means dynamically synthesized attributes are invisible to it."
          )
        )
      ]
    ),

    // ================================================================
    // 12. Dependency injection
    // ================================================================
    lesson(
      // Section 1: Core mental model
      [
        "**Dependency injection (DI)** simply means **handing an object the tools it needs** instead of letting it build them or reach into globals. A `Checkout` service receives a clock, repository, or transaction factory from its caller — so its business logic describes *what* happens without hard-coding SQLite paths, HTTP URLs, or environment variables.",
        "Think of DI like **a chef in a rented kitchen**. The chef brings the recipe (`Checkout.reserve_order`), while the restaurant owner (the **composition root**) supplies the stove, fridge, and knife (`begin` transaction factory) at startup. To test the recipe, you hand the chef a toy stove in memory — no real database or network required!",
        "**Lifetime and scope** matter more than which DI library you pick. A connection pool usually lives for the whole **process**. A database transaction belongs to **one operation**. A clock is stateless. Accidentally injecting a single transaction into a long-lived singleton stretches its lifetime across unrelated requests and causes chaos.",
        glossary(
          ["dependency injection", "Supplying collaborators (services, factories, clocks) from the outside rather than constructing them inside business logic."],
          ["composition root", "The single startup function where configuration, concrete adapters, and services are wired together."],
          ["transaction factory", "A zero-argument callable (`Callable[[], AbstractContextManager[T]]`) that opens a **fresh** scoped unit of work per operation."],
          ["singleton scope", "An object created once and shared for the entire process lifetime — never hold shorter-lived per-request state inside one."],
          ["DI container", "A framework that resolves and wires object graphs automatically from signatures/annotations (useful only at large scale)."]
        ),
        note("**Python simplicity principle:** Constructor injection in Python is just plain `__init__(self, collaborator)` parameter passing. Reach for a DI container *only* when repeated multi-scope wiring across many entry points creates measurable maintenance pain.")
      ],
      // Section 2: Under the hood
      [
        h("Ordinary Python mechanics underneath DI"),
        "Constructor injection requires zero magic — it is standard Python reference binding. Whatever you store on `self` stays alive as long as the owner does (and storing a bound method also keeps its receiver alive). Pairing constructor injection with `Protocol` adds **zero** runtime proxy or lookup overhead. By contrast, a reflection-based DI container inspects signatures/annotations and adds runtime resolution steps and new startup failure modes.",
        h("Choosing the right construction strategy"),
        table(
          ["Construction strategy", "Best fit", "Lifetime risk"],
          ["Constructor parameter", "Stable collaborator needed for every operation", "A singleton can retain a shorter-lived object."],
          ["Factory returning a context manager", "Fresh resource required for each call", "The caller must enter and exit it even on failure."],
          ["Composition root", "One explicit startup function joining configuration, adapters, and services", "Hidden work at import time makes tests and worker startup fragile."],
          ["Dependency container", "Large application with repeated scoped wiring, overrides, and lifecycle hooks", "Implicit resolution, circular graphs, and unclear cleanup can outweigh convenience."]
        ),
        h("Avoiding the service-locator anti-pattern"),
        "Read external configuration **once** at startup and pass values or narrowly scoped providers into the object graph. Keep construction separate from resolution. A method that accepts the entire DI container and calls `container.get(...)` inside business logic is a **service locator** — it still hides its true dependencies from callers and tests."
      ],
      // Section 3: Worked example & walkthrough
      [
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
        h("Walking through booking.py"),
        steps(
          "**Domain ignores SQLite:** `Checkout` depends only on `Transaction` (`Callable[[], AbstractContextManager[Stock]]`). It never imports `sqlite3` or touches `Path`.",
          "**Nested ownership in `build()`:** The outer `with closing(...)` owns closing the connection. The inner `with db:` owns the transaction (`commit` on normal exit, `rollback` on exception).",
          "**Atomic rollback test:** Calling `reserve_order((\"A\", \"missing\"))` decrements `'A'`, then raises `LookupError` on `'missing'`. Exiting `with db:` rolls `'A'` right back to `2`.",
          "**Composition root holds config, not connections:** `build(path)` closes over `path` so every call opens a clean, independent transaction. In a server, swapping in a pool-backed factory keeps `Checkout` completely unchanged."
        )
      ],
      // Section 4: Common pitfalls & trade-offs
      [
        h("Common dependency injection pitfalls"),
        list(
          "**Holding DB transactions across remote HTTP calls:** Never call a payment gateway while a database transaction is open — the charge can succeed right before a network timeout rolls back your local DB! Use a durable outbox and idempotent downstream calls when one transaction cannot span both systems.",
          "**Returning the same generator context manager instance:** A factory that creates `cm = make_cm()` *once* and returns `cm` on every call fails immediately on the second use because generators are single-use. Construct a **fresh** context manager on every `begin()` call.",
          "**Work happening at import time:** Connecting to databases or reading secrets when a module is imported breaks tests and makes spawned workers fragile. Move all wiring into `build()` / `main()`.",
          "**Leaking container APIs into domain classes:** Keep domain services independent of any DI framework so you can instantiate them directly in unit tests with plain constructors."
        ),
        h("Trade-offs"),
        list(
          "**Manual wiring vs. DI framework:** Explicit factory functions are easy to trace with \"Go to Definition\", fail fast with normal Python errors, and need zero dependencies. If you adopt a container, verify startup graph validation, missing-provider errors, concurrent scope isolation, and reverse shutdown order."
        )
      ],
      // Section 5: Key takeaways & checkpoints
      [
        takeaway(
          "Inject **narrow, consumer-owned capabilities** (protocols or factories) through `__init__` — keep SQLite, HTTP, and config at the composition root.",
          "Match **object lifetime to scope**: reuse a pool per process, but inject a **factory** to open a fresh transaction per operation.",
          "Never hold database transactions open across unrelated network calls, and never pass an entire DI container into domain methods.",
          "Prefer plain Python factory functions over DI frameworks until multi-scope wiring actually becomes a measured maintenance burden."
        ),
        h("Check your understanding"),
        ask("Which dependency should a batch job inject when each batch must commit independently?",
          "Inject a **unit-of-work / transaction factory** and open a fresh `with begin()` scope inside the loop for each batch — reusing the long-lived connection pool, never an active transaction.",
          "If possible, persist the replay checkpoint in the same transaction as the batch writes, and test crashing between adjacent batches."
        ),
        ask("When does a DI framework justify its cost?",
          "Only when repeated composition across many entry points and nested scopes creates measurable maintenance friction that small factory functions can no longer manage cleanly.",
          "Require explicit lifetimes, startup graph validation, and predictable teardown — and benchmark the framework against a small explicit factory module on one representative service first."
        )
      ],
      // Section 6: Practice exercises
      [
        ex(1, "Unit-Test Checkout with an In-Memory Fake", "Easy",
          "Reuse `Checkout` and `Stock` from `booking.py`, and write a fast in-memory `FakeStock` plus a `@contextmanager` transaction factory that snapshots `qty` on entry and rolls back on exception — with **zero** SQLite or filesystem access.",
          "Copy the dictionary (`backup = dict(data)`) before `yield`, and restore `data.clear(); data.update(backup)` inside `except BaseException: raise`.",
          [
            py("fake_checkout.py",`
from collections.abc import Callable, Iterator
from contextlib import AbstractContextManager, contextmanager
from typing import Protocol

class Stock(Protocol):
    def reserve(self, sku: str) -> None: ...

type Transaction = Callable[[], AbstractContextManager[Stock]]

class Checkout:
    def __init__(self, begin: Transaction) -> None:
        self.begin = begin

    def reserve_order(self, skus: tuple[str, ...]) -> None:
        with self.begin() as stock:
            for sku in skus:
                stock.reserve(sku)

class FakeStock:
    def __init__(self, inventory: dict[str, int]) -> None:
        self._inv = inventory

    def reserve(self, sku: str) -> None:
        if self._inv.get(sku, 0) < 1:
            raise LookupError(sku)
        self._inv[sku] -= 1

def make_fake_tx(inventory: dict[str, int]) -> Transaction:
    @contextmanager
    def begin() -> Iterator[Stock]:
        snapshot = dict(inventory)
        try:
            yield FakeStock(inventory)
        except BaseException:
            inventory.clear()
            inventory.update(snapshot)
            raise
    return begin

inv = {"A": 2}
service = Checkout(make_fake_tx(inv))
try:
    service.reserve_order(("A", "missing"))
except LookupError:
    pass
assert inv == {"A": 2}
service.reserve_order(("A",))
assert inv == {"A": 1}
`),
            "Injecting `make_fake_tx` lets you verify exact rollback semantics in microseconds with zero disk I/O."
          ]
        ),
        ex(2, "Fix the Exhausted Shared Context Manager Bug", "Medium",
          "Show why injecting a **single pre-created** context manager (`cm = scope()`) fails on the second call to `run()`, then fix it by injecting a **factory** (`Callable[[], AbstractContextManager[str]]`) that creates a fresh context manager per call.",
          "Calling `with self.cm:` twice on a `@contextmanager` generator fails on the second entry (raising `AttributeError` in Python 3.13 because `__enter__` deletes internal setup attributes on first entry, or `RuntimeError` for raw generators).",
          [
            py("fresh_factory.py",`
from collections.abc import Callable, Iterator
from contextlib import AbstractContextManager, contextmanager

@contextmanager
def open_scope() -> Iterator[str]:
    yield "fresh-session"

class BrokenService:
    def __init__(self, cm: AbstractContextManager[str]) -> None:
        self.cm = cm
    def work(self) -> str:
        with self.cm as s:
            return s

broken = BrokenService(open_scope())
assert broken.work() == "fresh-session"
try:
    broken.work()
except (AttributeError, RuntimeError):
    pass
else:
    raise AssertionError("second entry should fail")

class FixedService:
    def __init__(self, make_cm: Callable[[], AbstractContextManager[str]]) -> None:
        self.make_cm = make_cm
    def work(self) -> str:
        with self.make_cm() as s:
            return s

fixed = FixedService(open_scope)
assert fixed.work() == "fresh-session"
assert fixed.work() == "fresh-session"
`),
            "Passing `open_scope` (the function itself, not `open_scope()`) ensures every call gets a brand-new context manager."
          ]
        ),
        ex(3, "Composition Root with LIFO Shutdown", "Challenging",
          "Build a composition root `create_app(events: list[str])` using `ExitStack` that acquires a process-scoped `\"pool\"`, then builds a service using a per-request transaction factory that borrows from that pool without holding a transaction open inside the service constructor. Verify requests open/close fresh scopes while shutdown closes `\"pool\"` last.",
          "Return `(service, stack)` from `create_app` (or wrap it as a `@contextmanager`), using `stack.callback()` for pool shutdown.",
          [
            py("composition_root.py",`
from collections.abc import Callable, Iterator
from contextlib import AbstractContextManager, ExitStack, contextmanager

@contextmanager
def create_app(events: list[str]) -> Iterator[Callable[[str], None]]:
    with ExitStack() as stack:
        events.append("open pool")
        stack.callback(events.append, "close pool")

        @contextmanager
        def begin_tx() -> Iterator[None]:
            events.append("begin tx")
            try:
                yield
            except BaseException:
                events.append("rollback tx")
                raise
            else:
                events.append("commit tx")

        def handle(item: str) -> None:
            with begin_tx():
                events.append(f"process {item}")
                if item == "bad":
                    raise ValueError("invalid")

        yield handle

events: list[str] = []
with create_app(events) as handle:
    handle("a")
    try:
        handle("bad")
    except ValueError:
        pass
assert events == [
    "open pool",
    "begin tx", "process a", "commit tx",
    "begin tx", "process bad", "rollback tx",
    "close pool",
]
`),
            "Lifetimes stay strictly nested: the pool lives across all requests, each request gets an isolated transaction that commits or rolls back independently, and `close pool` runs only once at shutdown."
          ]
        )
      ],
      // Section 7: Multiple-choice questions
      [
        quiz(
          mcq("You inject a single pre-opened database transaction directly into a process-wide singleton `Checkout` service. What is the main flaw?",
            [
              "Protocols cannot accept database objects",
              "It stretches a short-lived per-operation resource across unrelated requests, causing leaks, shared state bugs, and broken retries",
              "Python refuses to store context managers on `self`",
              "`sqlite3` forbids calling `execute` inside a class method"
            ],
            1,
            "Short-lived resources (transactions, request scopes) must be opened per operation via an injected factory — never stored inside a process-wide singleton."
          ),
          mcq("In `booking.py`, why does `build(path)` wrap `sqlite3.connect(...)` inside `with closing(...) as db:` AND `with db:`?",
            [
              "SQLite requires two identical `with` blocks to enable SQL syntax",
              "`with db:` commits/rolls back the transaction while `with closing(db)` actually closes the connection",
              "To cache the connection globally across calls",
              "To suppress `LookupError` automatically"
            ],
            1,
            "In Python's `sqlite3`, exiting `with db:` commits or rolls back the transaction but leaves the connection **open**; `closing(db)` ensures `db.close()` runs afterward."
          ),
          mcq("What makes passing an entire DI container into a domain method (e.g., `def pay(self, container): svc = container.get(Mailer)`) a poor practice?",
            [
              "Containers cannot hold protocols",
              "It makes `pay` slower than a generator",
              "It hides the method's real dependencies (service locator anti-pattern), making signatures misleading and tests harder to wire",
              "It disables `assert_never` checks"
            ],
            2,
            "Explicit constructor parameters make every collaborator visible in the type signature and allow trivial testing without constructing a container."
          ),
          mcq("Why should you **avoid** calling an external payment API while a database transaction is still open?",
            [
              "`asyncio` forbids HTTP calls inside `with` blocks",
              "Database transactions automatically retry HTTP calls twice",
              "Open transactions convert HTTP 200 responses into `TimeoutError`",
              "The external charge can succeed right before a timeout rolls back your local DB — leaving both systems permanently out of sync"
            ],
            3,
            "A local DB transaction cannot atomically cover a remote HTTP service. Use a durable outbox pattern and idempotent downstream consumption instead."
          )
        )
      ]
    ),

    // ================================================================
    // 13. Functional programming
    // ================================================================
    lesson(
      // Section 1: Core mental model
      [
        "A **pure function** computes its output solely from its explicit inputs, with **no observable side effects** (no reading clocks, mutating global dicts, or writing to disk). Keeping parsing, validation, and math pure — while pushing clocks, I/O, and retries to a thin outer edge — makes replay easy and unit tests trivial.",
        "Think of a **pure pipeline** like a **clean assembly line inside a factory**: raw text enters one end, each station transforms or groups one record at a time without sneaking outside to check the weather, and finished pages come out the other end. You can test every station by feeding it a plain list of strings.",
        "Functional style in Python does **not** mean forbidding every local variable or mutation. A private accumulator list inside a function that never escapes to callers is often both faster and clearer than repeatedly copying immutable tuples. What matters is **what callers can observe**.",
        glossary(
          ["pure function", "A deterministic function whose output depends only on its arguments and causes no observable side effects."],
          ["itertools.groupby", "Groups **consecutive** items sharing the same key; requires pre-sorted input for complete per-key groups."],
          ["itertools.batched", "Yields tuples of at most `n` items lazily without materializing the full stream (`strict=True` in Python 3.13 rejects short final batches)."],
          ["functools.partial", "Freezes selected positional/keyword arguments of a callable into a new callable while retaining references to bound values."],
          ["functools.lru_cache", "Memoizes results of a pure function keyed by hashable arguments up to `maxsize` entries."],
          ["tail recursion", "A recursive call at the very end of a function; **CPython does not optimize tail calls**, so deep recursion hits `RecursionError`."]
        ),
        note("**Python 3.13 note:** `itertools.batched(source, n, strict=True)` raises `ValueError` if the final batch has fewer than `n` items — handy when downstream consumers require fixed-size pages.")
      ],
      // Section 2: Under the hood
      [
        h("Lazy building blocks and their memory footprints"),
        "Most `itertools` helpers construct C-implemented iterators that pull one item at a time — though calling a Python callback (like a `lambda` or `decode`) still pays Python call overhead per element. `functools.partial` stores bound arguments directly (keeping referenced objects alive), and `lru_cache` holds a hash-keyed dictionary of cached results until eviction or invalidation.",
        table(
          ["Operation", "Space behavior and constraint"],
          ["`chain.from_iterable`", "Consumes inner sources in order without flattening them into one list."],
          ["`batched(source, n)`", "Builds one tuple of at most `n` items at a time. `strict=True` in 3.13 rejects an incomplete final batch."],
          ["`groupby`", "Groups **consecutive** equal keys only. Group iterators share the underlying cursor."],
          ["`accumulate`", "Yields intermediate totals. Retaining them all turns a streaming calculation into linear storage."],
          ["`tee`", "Buffers the distance between consumers. A stalled branch can retain the rest of a stream."],
          ["`reduce`", "Folds to one result. Choose an initial value for empty input and document order sensitivity."]
        ),
        h("Immutability and bounded caches"),
        "Immutability only makes data safe to share when the **entire** reachable graph is immutable — a frozen dataclass containing a `list` can still be mutated externally. Likewise, `@lru_cache(maxsize=None)` turns a pure function into an **unbounded memory commitment** if callers pass arbitrary unique keys."
      ],
      // Section 3: Worked example & walkthrough
      [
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
        h("Walking through revenue.py"),
        steps(
          "**Bounded normalization cache:** `@lru_cache(maxsize=256)` avoids re-stripping and case-folding repeated tenant codes without letting memory grow unbounded.",
          "**Pre-bound decoder:** `partial(parse, delimiter=\"|\")` fixes the delimiter once and produces a single-argument callable ready for `map()`.",
          "**Order enforcement:** `groupby` only combines *adjacent* equal keys. Checking `tenant < previous` fails loudly if unsorted input arrives instead of silently emitting duplicate tenant totals.",
          "**Single-pass bounded memory:** Each group is summed immediately before moving to the next key, and `batched(..., 2)` emits pages of at most 2 `(tenant, total)` pairs. Only the tiny test calls `list(...)` — a real sink should consume one page at a time."
        ),
        "For `n` records, this streaming stage runs in **O(n) time** and retains only the active group cursor, running sum, bounded 256-entry cache, and current output batch (note: bound line length and integer size at ingress too). Sorting the whole dataset in Python first would change both time and memory budgets dramatically. Also note the example assumes simple two-column unquoted lines."
      ],
      // Section 4: Common pitfalls & trade-offs
      [
        h("Common functional programming pitfalls"),
        list(
          "**Using `groupby` on unsorted input (or saving group iterators):** `groupby` splits non-adjacent matching keys into separate groups. Even subtler: every group iterator shares the underlying stream cursor, so advancing the outer loop immediately exhausts the previous group!",
          "**Late validation after emitting earlier pages:** Because streams yield lazily, record #1,000,000 failing validation happens *after* earlier pages were already sent downstream. Use transactional staging or idempotent page IDs when partial output is unacceptable.",
          "**Misusing `lru_cache`:** Caching is wrong for side effects, coroutines, or one-shot generators. Under concurrent threads, `lru_cache` keeps its internal dict intact but can run duplicate work on simultaneous misses. Check `cache_info()` on real traffic and remove caching when misses dominate.",
          "**Deep recursion and repeated tuple concatenation:** CPython does **not** optimize tail recursion, so unbounded recursive pipelines hit `RecursionError`. Repeated `t = t + (item,)` copies the whole growing prefix every step (`O(n^2)`). Prefer iterative folds or a local list converted to `tuple` at the end."
        ),
        h("Trade-offs"),
        list(
          "**Pure core vs. local mutation:** Keep function boundaries pure and deterministic, while freely using simple loops or local accumulators inside a function when they improve clarity or avoid needless copying."
        )
      ],
      // Section 5: Key takeaways & checkpoints
      [
        takeaway(
          "Separate a **pure, deterministic core** (parsing, validation, math) from a thin side-effecting edge (clocks, I/O, retries).",
          "Compose lazy `itertools` pipelines (`map`, `groupby`, `batched`) to process huge streams in bounded memory — always verifying sort order for `groupby`.",
          "Bound `lru_cache` with `maxsize`, monitor `cache_info()`, and never cache side effects, coroutines, or generators.",
          "Avoid deep recursion and repeated tuple concatenation in Python; prefer iterative folds and `batched(..., strict=True)` when exact page sizes matter."
        ),
        h("Check your understanding"),
        ask("A parallel rewrite produces different totals for the same records. Which assumptions would you verify?",
          "First check whether a group can **span partitions** (needing a final merge by key) and whether the merge operation is **associative** with a proper identity element for empty partitions.",
          "Also check numeric types: **floating-point addition is not associative**, so reordering changes rounding! Define explicit rounding rules or use integer minor units (like cents), and diff partitioned output against a sequential reference."
        ),
        ask("How would you process data too large to sort in memory when tenant order is not guaranteed?",
          "Use an external merge sort, push aggregation into a database, or hash-partition records into bounded disk-backed buckets small enough to aggregate independently.",
          "Account for hot-key skew and disk space limits, checkpoint each finished partition, and make replay idempotent so retries cannot double-count committed totals."
        )
      ],
      // Section 6: Practice exercises
      [
        ex(1, "Strict Batching with Python 3.13", "Easy",
          "Write a helper `fixed_pages[T](items: Iterable[T], size: int) -> list[tuple[T, ...]]` using `itertools.batched(..., strict=True)`. Show it succeeding on 6 items with `size=2` and raising `ValueError` on 5 items with `size=2`.",
          "Pass `strict=True` as a keyword argument to `itertools.batched(items, size, strict=True)`.",
          [
            py("strict_batched.py",`
from collections.abc import Iterable
from itertools import batched

def fixed_pages[T](items: Iterable[T], size: int) -> list[tuple[T, ...]]:
    return list(batched(items, size, strict=True))

assert fixed_pages([1, 2, 3, 4, 5, 6], 2) == [(1, 2), (3, 4), (5, 6)]
try:
    fixed_pages([1, 2, 3, 4, 5], 2)
except ValueError:
    pass
else:
    raise AssertionError("incomplete batch should raise ValueError")
`),
            "Python 3.13's `strict=True` catches truncated or uneven final pages immediately instead of silently emitting a shorter tuple."
          ]
        ),
        ex(2, "Avoid the groupby Exhaustion Bug", "Medium",
          "Write a short function demonstrating that collecting `[(k, g) for k, g in groupby(data, key=...)]` and reading `list(g)` **after** the loop leaves earlier groups empty. Then fix it by materializing each group inside the loop (or reducing immediately with `sum`).",
          "`groupby` sub-iterators share the underlying iterator cursor — once the outer loop advances to the next key, the previous group's iterator yields nothing.",
          [
            py("groupby_trap.py",`
from itertools import groupby

items = [("a", 1), ("a", 2), ("b", 3), ("b", 4)]
key_fn = lambda pair: pair[0]

# Broken: saved iterators share one advancing cursor — loop exhausts BOTH groups!
saved = [(k, g) for k, g in groupby(items, key=key_fn)]
assert [(k, list(g)) for k, g in saved] == [("a", []), ("b", [])]

# Fixed: consume each group immediately inside the loop
grouped = [(k, [v for _, v in g]) for k, g in groupby(items, key=key_fn)]
assert grouped == [("a", [1, 2]), ("b", [3, 4])]
`),
            "Every `groupby` sub-iterator reads straight from the shared stream. Always reduce (`sum`, `count`) or materialize each group *before* advancing to the next key."
          ]
        ),
        ex(3, "Bounded Pure Aggregation with reduce & cache_info", "Challenging",
          "Using `functools.reduce`, `partial`, and `@lru_cache(maxsize=64)`, write a pure pipeline that parses CSV lines `\"REGION,cents\"`, normalizes regions (casefolded and stripped), folds them into a `dict[str, int]` **without** mutating any global state, and handles empty input cleanly by supplying an initial empty dict.",
          "Provide `{}` as the third (initializer) argument to `reduce`, or write a clean fold helper. Return a new dict or keep mutation strictly inside a private local accumulator.",
          [
            py("pure_fold.py",`
from collections.abc import Iterable
from functools import lru_cache, partial, reduce

@lru_cache(maxsize=64)
def clean_region(raw: str) -> str:
    return raw.strip().casefold()

def parse_row(line: str, *, sep: str) -> tuple[str, int]:
    region_raw, cents_raw = line.split(sep, 1)
    cents = int(cents_raw)
    if cents < 0:
        raise ValueError("negative amount")
    return clean_region(region_raw), cents

def step(acc: dict[str, int], row: tuple[str, int]) -> dict[str, int]:
    region, cents = row
    acc[region] = acc.get(region, 0) + cents
    return acc

def summarize(lines: Iterable[str]) -> dict[str, int]:
    parse_csv = partial(parse_row, sep=",")
    return reduce(step, map(parse_csv, lines), {})

assert summarize([]) == {}
assert summarize([" US ,100", " US ,50", "us,25", "EU,200"]) == {"us": 175, "eu": 200}
assert clean_region.cache_info().hits >= 1
`),
            "Because `summarize` creates a fresh `{}` initializer on every call, no caller can ever observe external mutation even though `step` updates that private accumulator in `O(1)` time per row instead of copying the entire dict every step."
          ]
        )
      ],
      // Section 7: Multiple-choice questions
      [
        quiz(
          mcq("What does `itertools.groupby([\"a\", \"b\", \"a\"])` yield?",
            [
              "Two groups: `\"a\"` (with 2 items) and `\"b\"` (with 1 item)",
              "Three groups: `\"a\"` (1 item), `\"b\"` (1 item), and `\"a\"` (1 item)",
              "It raises `ValueError` because the input is unsorted",
              "It sorts the list in memory first, then yields two groups"
            ],
            1,
            "`groupby` only groups **consecutive** matching keys. Unsorted input splits non-adjacent equal keys into separate groups without warning."
          ),
          mcq("In `revenue.py`, why does `totals()` compare `tenant < previous`?",
            [
              "To sort the stream in ascending order automatically",
              "To evict old keys from `lru_cache`",
              "To detect unsorted input loudly before `groupby` silently emits split totals for the same tenant",
              "To skip negative revenue amounts"
            ],
            2,
            "Because `groupby` cannot recover earlier groups if a key reappears out of order, checking `tenant < previous` turns silent data corruption into an immediate `ValueError`."
          ),
          mcq("Why is deep recursion a poor fit for processing a 500,000-line stream in CPython?",
            [
              "CPython does not perform tail-call elimination, so stack frames grow linearly until `RecursionError`",
              "Recursive functions cannot use `lru_cache`",
              "Python forbids calling a function from inside itself with `tuple` arguments",
              "Recursion automatically copies the entire input file into memory on every call"
            ],
            0,
            "CPython keeps a frame for every recursive call with no tail-call optimization. Use an iterative loop, generator, or `reduce` for unbounded streams."
          ),
          mcq("Which situation is **inappropriate** for `@lru_cache`?",
            [
              "Normalizing a bounded set of region codes (`maxsize=256`)",
              "Pure mathematical lookup over small hashable integers",
              "Formatting a small fixed set of currency symbols",
              "Caching a function with side effects, coroutines, or a one-shot generator object"
            ],
            3,
            "Caching replays the exact stored result without re-running side effects, and returns the exact same exhausted generator or already-awaited coroutine object on every hit."
          )
        )
      ]
    )
  ]);
})();
