/* Python Field Guide · Module 1
   Each Python listing runs independently. Output captures are labelled separately.
   Runtime baseline: CPython 3.13.5, conventional GIL build unless stated.
   Source map for maintainers (3.13 branch unless a PEP is named):
   https://docs.python.org/3.13/{reference/executionmodel,library/dis,library/gc,library/tracemalloc}.html
   https://docs.python.org/3.13/{c-api/memory,c-api/refcounting,howto/free-threading-extensions}.html
   https://github.com/python/cpython/tree/v3.13.5
   PEPs 442, 659, 683, 703, 744. */
(() => {
  "use strict";
  const py = (caption, code) => ({caption, code:code.trim(), lang:"python"});
  const output = (caption, code) => ({caption, code:code.trim(), lang:"text"});
  const table = (...rows) => ({table:rows});
  const ask = (question,...answer) => ({question,answer});
  const note = text => ({note:text});
  const h = heading => ({heading});
  const lesson = (...sections) => ({sections});

  PythonGuide.register(1, [
    // 1. Execution model
    lesson([
      "A deploy can pass a parser check and still fail before the first request. Parsing recognizes structure. Compilation decides which names belong to each scope and whether a statement makes sense there. Execution supplies actual objects, runs imports and invokes user code.",
      "Separate the reusable instructions from their environment. A code object records how to run a computation. A function binds that code to globals, defaults and possibly closure cells. Calling the function creates the state for one execution. Two tenants can share instructions yet see different settings.",
      note("The examples target CPython 3.13.5. Layouts, instruction names, thresholds and allocator policies are implementation details. Use the probes on your deployment build before making capacity decisions.")
    ],[
      table(["Stage","What crosses the boundary","Diagnostic question"],
        ["Decode and lex","Source bytes become characters and tokens including INDENT and DEDENT.","Is the source encoding valid?"],
        ["PEG parser","Grammar actions construct an abstract syntax tree. Comments and most formatting disappear.","Does the expression group as intended?"],
        ["Symbol analysis","Bindings establish local, global, free and cell variables.","Will a later assignment make an earlier read local?"],
        ["Code generation","Instructions form a control-flow graph. Optimization and assembly resolve jumps, constants, positions and exception regions.","Which work survives compilation?"],
        ["Evaluation","The interpreter dispatches instructions against a frame, value stack and namespace.","Which operation invokes user code or raises?"]),
      "In the CPython source, follow Parser/, Python/symtable.c, Python/compile.c and Python/ceval.c. The default evaluator _PyEval_EvalFrameDefault uses generated instruction handlers derived from Python/bytecodes.c. PVM is a name for this virtual execution model, not a second operating-system process.",
      "A nested def contributes a code object to its parent’s `co_consts`. Executing the definition constructs a function. On import, a valid .pyc can skip source compilation, but the module body still runs on first load in that interpreter. A later ordinary import typically returns the entry in sys.modules."
    ],[
      py("release_check.py · inspect a trusted policy before activation",String.raw`
import ast
import dis
from types import CodeType, FunctionType

def prepare(source: str, filename: str) -> CodeType:
    tree = ast.parse(source, filename, mode="exec")
    for node in ast.walk(tree):
        if isinstance(node, (ast.Import, ast.ImportFrom)):
            raise ValueError(f"{filename}:{node.lineno}: import in policy")
    return compile(tree, filename, "exec", dont_inherit=True)

source = "def admit(cost: int) -> bool:\n    return cost <= ceiling\n"
unit = prepare(source, "policy_v7.py")
functions: list[FunctionType] = []
for limit in (10, 100):
    namespace: dict[str, object] = {"ceiling": limit}
    exec(unit, namespace)
    policy = namespace["admit"]
    assert isinstance(policy, FunctionType)
    functions.append(policy)

low, high = functions
assert low.__code__ is high.__code__
assert (low(30), high(30)) == (False, True)
print(low.__code__.co_names)
dis.dis(low)
`),
      output("CPython 3.13.5 · policy function",`
('ceiling',)
  1           RESUME                   0
  2           LOAD_FAST                0 (cost)
              LOAD_GLOBAL              0 (ceiling)
              COMPARE_OP              42 (<=)
              RETURN_VALUE
`),
      "LOAD_FAST reads the argument slot. LOAD_GLOBAL resolves ceiling through the function’s global namespace and then builtins if needed. The comparison consumes both operands. Its encoded argument is specific to this bytecode version.",
      "Expect ceiling in the name table. The two functions consult distinct global dictionaries. Change the source to a module-level return statement to reproduce a tree that parses but fails compilation. Preserve the filename so tracebacks identify the deployed revision."
    ],[
      "An AST rule is a review aid. The example executes trusted release artifacts only. Blocking imports leaves calls, attribute access and existing capabilities available. Never execute customer expressions this way.",
      "Assignment anywhere in a function normally makes that name local throughout the block. A conditional assignment can turn an apparently valid global read into UnboundLocalError on a cold path. Compile checks alone cannot exercise that path.",
      "Default arguments and decorators run when the definition executes. Bytecode caching will not remove a network call in a decorator. Measure cold imports separately from steady-state requests."
    ],[
      ask("A service ships warm .pyc files. Why does every spawned worker still open a database connection during startup?",
        "Each worker imports the module in a fresh interpreter. The cache saves compilation, while the module body still constructs the client. Move connection ownership into worker startup and teardown. Measure import time and connection latency independently."),
      ask("Can you replace a policy function by swapping only its __code__?",
        "Existing globals, defaults and closure bindings survive the swap, and incompatible free-variable counts can reject it. Build a complete replacement, validate it, then publish the new callable under a synchronization boundary. Let in-flight calls finish on their original revision.")
    ]),

    // 2. CPython architecture
    lesson([
      "Budget an object graph by following ownership. A list of 100,000 references to one payload owns a large pointer array and one payload. A list of 100,000 separately decoded payloads can have the same shallow list size and radically different working-set costs.",
      "CPython uses a common header so the runtime can ask an arbitrary value which operations its type supports. Allocation is a separate decision. Two objects exposing identical Python behavior can use different backing storage."
    ],[
      h("Read the header before estimating the payload"),
      "On a typical 64-bit release GIL build, PyObject begins with a reference-count field (ob_refcnt) and a pointer to its type (ob_type), commonly 16 bytes together. The type describes behavior through slots such as tp_call and tp_dealloc. PyVarObject adds ob_size, a type-specific logical size. Some variable-size types use other representations.",
      "A list adds an ob_item pointer to a separately allocated array plus an allocated capacity. Its length can be smaller than its capacity. A tuple stores references inline. Both can point to the same children. GC metadata may precede the visible header. Debug and free-threaded builds change these assumptions.",
      table(["pymalloc unit","Role in a typical 64-bit GIL build"],
        ["Block","One small allocation rounded up to a size class. The small-request cutoff is 512 bytes."],
        ["Pool","A region split into blocks of one class at a time. A fully empty pool can be repurposed."],
        ["Arena","A 1 MiB region on standard 64-bit builds, 256 KiB on 32-bit builds. Live pools can pin an arena."],
        ["Larger request","Falls through to the underlying raw allocator. The cutoff applies to each request, not the whole graph."]),
      "The C API separates raw, memory and object allocation domains. Match each allocation with its own family of deallocators. A buffer obtained from PyMem_Malloc belongs with PyMem_Free. Free-threaded 3.13 uses mimalloc for Python objects and enforces stricter allocation-domain rules."
    ],[
      py("budget.py · estimate unique bytes in a bounded batch",`
import sys
from collections import deque

def batch_bytes(records: list[tuple[int, bytes]]) -> int:
    pending: deque[object] = deque([records])
    seen: set[int] = set()
    total = 0
    while pending:
        value = pending.pop()
        if id(value) in seen:
            continue
        seen.add(id(value))
        total += sys.getsizeof(value)
        if isinstance(value, (list, tuple)):
            pending.extend(value)
    return total

payload = bytes(1024)
shared = [(i, payload) for i in range(4096)]
separate = [(i, bytes(1024)) for i in range(4096)]
for batch in (shared, separate):
    print("container", sys.getsizeof(batch), "graph", batch_bytes(batch))
assert batch_bytes(shared) < batch_bytes(separate)
`),
      table(["Observed on 64-bit CPython 3.13.5","List alone","Unique reachable objects"],
        ["One shared payload","33,048 bytes","378,169 bytes"],
        ["Separate payloads","33,048 bytes","4,706,584 bytes"]),
      "The difference is 4,095 additional byte strings at 1,057 bytes each on this build. The two list sizes alone hide all of it. These are shallow-size sums for the specified graph, not process memory measurements.",
      "The traversal is iterative and visits each distinct object once, with an additional identity set proportional to the number of nodes. The root keeps children alive. This is a deliberately restricted estimator for lists, tuples, integers and bytes. Run it off the request path."
    ],[
      "sys.getsizeof asks the type for its shallow size and adds applicable GC overhead. It cannot infer ownership of an mmap, a shared NumPy base buffer or a native database cache. Even a complete graph walk can overstate the incremental cost when the objects were already live elsewhere.",
      "Multiplying a sample by the request count misses capacity growth, size-class rounding and sharing. Compare representative high-cardinality and repeated-key inputs. For extension work use public accessors such as Py_TYPE rather than hard-coded offsets."
    ],[
      ask("After switching to tuples the graph estimate drops by 8%, but container memory barely moves. What do you check?",
        "Compare equal live batches and their backing buffers, then measure allocator retention and private resident pages. A tuple saves some per-container metadata and spare capacity, but the payloads may dominate. Optimize duplication first if the payload experiment shows a large gap."),
      ask("Would pooling every short-lived record reduce memory?",
        "A strong pool retains the peak, delays arena release and adds reset obligations. Benchmark a bounded pool only if constructor or native allocation cost is material. Compare an idle period after a burst as well as peak throughput.")
    ]),

    // 3. Stack and heap
    lesson([
      "Think of a call stack as the chain of active computations. Each computation needs a return point, intermediate values and named bindings. Local variables usually hold references into the object heap. Returning a large value can therefore transfer access without copying its bytes.",
      "An inactive computation can still own memory. A suspended generator, a waiting coroutine or a captured traceback can keep a frame’s local objects alive long after the original request stopped using them."
    ],[
      "Modern CPython normally puts ordinary interpreter frames on a per-thread data stack. An _PyInterpreterFrame carries instruction state and a locals-plus area for fast locals, cells, free variables and evaluation-stack entries. The native C stack is a separate resource. Since 3.11 many Python-to-Python calls avoid recursively entering the C evaluator.",
      "A Python-visible PyFrameObject can be materialized for introspection or tracing. Generator and coroutine objects carry resumable frame state. A live frame exposes f_code and f_locals. In optimized 3.13 scopes f_locals is a write-through proxy, while locals() returns a fresh snapshot.",
      table(["Code metadata","Interpretation"],
        ["co_varnames","Names of local slots, starting with parameters. Values live in each invocation."],
        ["co_cellvars / co_freevars","Names captured here by nested functions and names captured from enclosing functions."],
        ["co_stacksize","Compiler estimate of required operand-stack depth, measured in slots, not bytes."],
        ["co_consts","Shared constants and nested code objects. Reuse can produce surprising identity results."]),
      "CPython normally shares integer objects from −5 through 256 and interns selected strings. sys.intern explicitly canonicalizes equal strings while references survive. Neither optimization licenses identity comparisons for values. Intern only bounded vocabularies where measurements justify the extra lookup."
    ],[
      py("diagnostics.py · preserve error locations without retaining request frames",`
from traceback import TracebackException

def decode_packet(packet: bytes) -> str:
    header = packet[:4]
    if header != b"EVT1":
        raise ValueError("unsupported envelope")
    return packet[4:].decode("utf-8")

def diagnose(packet: bytes) -> tuple[str, ...]:
    try:
        decode_packet(packet)
    except ValueError as error:
        report = TracebackException.from_exception(error, capture_locals=False)
        return tuple(report.format())
    return ()

print(decode_packet.__code__.co_varnames)
report = diagnose(bytes(2_000_000))
assert "unsupported envelope" in report[-1]
print(report[-1].strip())
`),
      "Expect packet and header in co_varnames. Queue the formatted strings instead of the exception object. The packet can become unreachable when the call finishes. For remote telemetry, redact paths, source lines and exception messages as required."
    ],[
      "An exception refers to a traceback, which can refer to the frame, which may still refer to the original input. Disabling cyclic GC does nothing to release a traceback held by a global error queue. Avoid retaining inspect.stack() results for the same reason.",
      "A slice of bytes usually allocates a new object. A memoryview avoids that copy but a tiny view can keep a huge exporter alive. Copy small long-lived fragments at the lifetime boundary. Raising the recursion limit also deserves scrutiny because native callbacks can still exhaust stack space."
    ],[
      ask("A 32-byte token cached from each upload pins several megabytes. Which experiment isolates the cause?",
        "Compare memoryview slices with bytes(view) on the same inputs and cache cardinality. Inspect the exporter through view.obj. If retained memory falls with small copies, use views for transient processing and store owned bytes in the cache."),
      ask("Why does a string identity test pass in a unit test and fail on a live JSON request?",
        "The compiler may reuse constants in the test while the decoder creates a distinct value. Use equality for protocol values. Reserve identity for deliberate singletons or private sentinels.")
    ]),


    // 4. Reference counting
    lesson([
      "A strong reference is an ownership claim. Assignment adds a binding, a container can acquire another claim, and deleting a name removes only that binding. In ordinary CPython the last release of a mortal, acyclic object usually initiates destruction immediately.",
      "Treat prompt destruction as an optimization. A program that needs a file closed, a transaction ended or a permit returned must define an explicit release boundary. Other Python implementations and other CPython builds can retire objects later."
    ],[
      "In the conventional build Py_INCREF and Py_DECREF manage ownership, typically via ob_refcnt. A decrement to zero invokes the type’s deallocation path, which can release children and run arbitrary Python callbacks. Publish a consistent container state before releasing an old entry. Py_CLEAR is useful because it clears the slot first.",
      table(["Mechanism","Why a count can mislead"],
        ["sys.getrefcount(x)","The argument usually adds a temporary owner. Instrumentation, a REPL and debuggers can add others."],
        ["Immortality · PEP 683","Selected long-lived objects bypass ordinary updates. A huge count does not measure demand."],
        ["Biased counting · PEP 703","An owning thread can use a cheap local count. Other threads adjust shared state. Merging is a separate operation."],
        ["Deferred counting","Some stack-held references to eligible objects can skip immediate updates. The collector accounts for live stacks at a safe point."]),
      "Biased counting changes where updates are recorded. Deferred counting avoids selected updates. Immortality makes normal lifetime accounting unnecessary for selected objects. Do not conflate any of these with weak references, which intentionally do not own their referent."
    ],[
      py("ownership.py · prove a cache releases its entries",`
from dataclasses import dataclass
import gc
import sys
import weakref

@dataclass(slots=True, weakref_slot=True)
class Chunk:
    body: bytes

def audit_cache() -> weakref.ReferenceType[Chunk]:
    item = Chunk(bytes(1_048_576))
    probe = weakref.ref(item)
    cache: dict[str, Chunk] = {}
    baseline = sys.getrefcount(item)
    cache["latest"] = item
    print("observed delta", sys.getrefcount(item) - baseline)
    del item
    assert probe() is cache["latest"]
    cache.clear()
    return probe

probe = audit_cache()
gc.collect()
assert probe() is None
`),
      "A typical conventional build reports a delta of one. The assertion checks the lifetime after all application owners leave scope. No pass condition depends on an exact count. Repeat with a second cache retaining the value to see the assertion detect an unexpected owner."
    ],[
      "Reading a count of one cannot prove exclusive access across threads. A borrowed reference may exist, a debugger may intervene or the implementation may defer accounting. Protect mutation with ownership discipline or a lock.",
      "A C extension that saves a borrowed result beyond the owner’s lifetime risks reading freed memory. Acquire a strong reference while the lookup is protected. On a concurrently mutable list use PyList_GetItemRef in 3.13, rather than fetching a borrowed pointer and incrementing after another thread can remove it."
    ],[
      ask("The count on None is enormous. Is a request leaking references?",
        "None can be immortal. Track representative application objects with weak probes and measure changes in retained allocations across equal workloads. A singleton’s apparent count cannot identify a leaking request."),
      ask("A cache replacement triggers a callback that sees a half-updated index. How could a simple assignment cause that?",
        "Releasing the displaced value can invoke its finalizer. Retain the displaced object in a local until every index is consistent, then release it outside locks when possible. Test with a reentrant callback that reads the index.")
    ]),

    // 5. Garbage collection
    lesson([
      "A cycle is collectible when nothing outside the cycle can reach it. Two nodes pointing at one another each have a positive reference count even after the application drops both. The cyclic collector asks a different question: which candidates still have support from outside the candidate set?",
      "A reachable cycle is ordinary live data. A cache, callback registry or pending task can keep an entire graph alive. Collecting more often cannot repair an ownership mistake."
    ],[
      "In conventional 3.13, tracked containers commonly have a PyGC_Head immediately before their object header. It supplies collector linkage and temporary state. Atomic values such as integers need no cycle tracking. Some dictionaries and tuples can also become untracked when their contents permit it.",
      "Conceptually the collector copies counts, subtracts references reported by tp_traverse within the candidate set, then propagates reachability from remaining external owners. Positive support can rescue a whole subgraph. The collector can break isolated cycles through tp_clear. Native container types must report their Python edges correctly.",
      table(["Conventional CPython 3.13","Collection scope"],
        ["gc.collect(0)","Young tracked objects. Survivors advance to generation 1."],
        ["gc.collect(1)","Young and middle generations. Survivors advance to 2."],
        ["gc.collect(2)","Full collection, including older candidates. Also clears several type free lists."]),
      "The automatic trigger considers allocations minus deallocations against threshold0. Higher thresholds govern how often older generations are considered, with an additional long-lived-object heuristic. Inspect gc.get_threshold(), gc.get_count() and gc.get_stats(). Counts are neither byte totals nor latency predictions. The 3.13 free-threaded collector instead uses a non-generational design. Recheck semantics on later minors.",
      h("Finalization and resurrection"),
      "Under PEP 442, weak references to an isolated cycle are cleared and eligible callbacks run. Finalizers such as __del__ can run before internal links are broken. The collector checks isolation again because a finalizer can resurrect an object. Finalizer order across the cycle is unsuitable for resource dependency management."
    ],[
      py("subscriptions.py · test a non-owning subscriber registry",`
import gc
import weakref

class Consumer:
    def __init__(self, name: str) -> None:
        self.name = name
        self.peer: Consumer | None = None

def connect(registry: weakref.WeakSet[Consumer],
            closed: list[str]) -> weakref.ReferenceType[Consumer]:
    first = Consumer("east")
    second = Consumer("west")
    first.peer, second.peer = second, first
    registry.update((first, second))
    weakref.finalize(first, closed.append, first.name)
    return weakref.ref(first)

closed: list[str] = []
registry: weakref.WeakSet[Consumer] = weakref.WeakSet()
probe = connect(registry, closed)
gc.collect()
assert probe() is None and not registry
assert closed == ["east"]
print(gc.get_threshold(), gc.get_stats()[-1])
`),
      "The callback keeps the audit list and a string alive. It never closes over the subscriber. A live subscription still needs a separate strong owner. Try replacing WeakSet with set to see why registry lifetime matters.",
      {lab:"memory"}
    ],[
      "weakref.finalize(obj, obj.close) retains obj through the bound method. Pass a standalone cleanup function and detached resource state. Use a context manager for normal release and reserve finalization for fallback cleanup.",
      "gc.DEBUG_SAVEALL deliberately retains unreachable objects in gc.garbage. Leaving it enabled during load testing can manufacture the leak you are investigating. Forced collections also perturb latency and allocator state. Run experiments in an isolated process."
    ],[
      ask("A full collection frees zero objects during a memory incident. What evidence would change your diagnosis?",
        "Check whether task registries, tracebacks or caches still reach the objects. Compare tracked allocation snapshots with process memory. Flat traced memory alongside rising private pages warrants a native allocator or mapping investigation. A zero result alone proves little."),
      ask("Should you disable cyclic GC to improve p99 latency?",
        "First correlate collection start and stop events with tail spikes. Measure unreachable growth and peak memory under realistic traffic. Consider lowering allocation pressure or scheduling collections at known idle points. Keep a rollback threshold for private memory and pause duration.")
    ]),

    // 6. GIL
    lesson([
      "The conventional global interpreter lock gives one attached thread at a time permission to execute Python code in a given GIL-protected interpreter. It simplifies shared runtime bookkeeping. A transaction spanning several operations still belongs to your application.",
      "Separate three different limits: time waiting on a peer, time executing Python instructions and time inside native code. Threads can overlap waits. Native code can run in parallel when it releases the lock. Adding Python threads to a saturated pure-Python loop usually adds coordination cost."
    ],[
      "A competing thread can request a handoff after waiting for the switch interval. The executing thread observes requests at interpreter checkpoints, including selected calls and backward branches. This is neither a guaranteed time quantum nor a promise to switch after every instruction. A long native call holding the GIL can delay progress well beyond sys.getswitchinterval().",
      "Blocking operations such as socket reads commonly detach the thread state while waiting. In C, Py_BEGIN_ALLOW_THREADS and Py_END_ALLOW_THREADS bracket a region without ordinary Python object access. Restore an attached thread state before invoking Python callbacks. An extension must consciously use this pattern or an equivalent mechanism.",
      table(["Dominant cost","Starting design","Measure before increasing concurrency"],
        ["Network wait","Threads for blocking clients or async I/O for many sockets","Queue wait, connection limits, timeout rate"],
        ["Python CPU","Processes or a validated free-threaded build","Serialization cost, working set, CPU utilization"],
        ["Native numeric kernel","Threads if the kernel releases the GIL","Native worker count and memory bandwidth"])
    ],[
      py("capacity_probe.py · contrast blocking and Python CPU work",`
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from time import perf_counter, process_time, sleep
import sys

def wait_for_peer(record: int) -> int:
    sleep(0.015)  # Controlled substitute for a blocking response
    return record

def scan(record: int) -> int:
    return sum((n ^ record) & 255 for n in range(80_000))

def trial(job: Callable[[int], int], workers: int) -> int:
    start, cpu = perf_counter(), process_time()
    with ThreadPoolExecutor(max_workers=workers) as pool:
        checksum = sum(pool.map(job, range(16)))
    print(job.__name__, workers, "wall", round(perf_counter()-start, 4),
          "cpu", round(process_time()-cpu, 4))
    return checksum

print("GIL", sys._is_gil_enabled(), "interval", sys.getswitchinterval())
for job in (wait_for_peer, scan):
    single = trial(job, 1)
    parallel = trial(job, 4)
    assert single == parallel
`),
      "Compare elapsed time and process CPU time separately. Waiting should occupy little CPU. On a GIL build scan rarely becomes four times faster. This experiment includes pool startup. For capacity planning, reuse a warm pool, repeat under realistic quotas and record request percentiles."
    ],[
      "Reducing the switch interval may improve responsiveness at the cost of more handoffs. It cannot preempt an uncooperative extension. Capture thread stacks and sample CPU before tuning the process-wide setting.",
      "Even a single visible expression can invoke __hash__, __eq__ or a descriptor, which can reenter Python. A check followed by an update is a compound invariant. Use one critical section or a transactional storage operation."
    ],[
      ask("A threaded image service uses 700% CPU on a GIL build. Is the graph wrong?",
        "Native decoders may release the GIL and libraries may start their own threads. Compare Python and native stack samples and check whether the dashboard aggregates processes. Cap nested worker pools and retest throughput with fixed CPU quotas."),
      ask("One compression request stalls a heartbeat thread for two seconds. What would you test first?",
        "Inspect whether the specific codec releases the GIL for that operation and input size. Compare heartbeat delay with a separate process running the codec. If the extension holds the lock, isolate it or change its native implementation after checking buffer ownership.")
    ]),

    // 7. Free threading
    lesson([
      "Free threading removes a global serialization point. It exposes the real ownership boundaries of your design. A dictionary can protect its own structure while two threads still both reserve the last seat. Decide where the business invariant becomes indivisible.",
      "CPython 3.13 offers this as an experimental separate build. Build capability and current GIL state are independent. A free-threaded executable may start with the GIL enabled or re-enable it after importing an extension."
    ],[
      "PEP 703 combines biased reference counting, selected deferred updates, immortal objects, container synchronization and collector coordination. In 3.13 the free-threaded build uses mimalloc and can pause threads for garbage collection. Avoid assuming a regular-build header layout or a fixed cost per object.",
      "Per-object locks protect many list, dict and set operations. Some reads can proceed optimistically. Neither strategy makes an arbitrary sequence atomic. Guard shared iteration or publish an immutable snapshot. Keep user callbacks and remote I/O outside critical sections.",
      table(["Deployment signal","What it establishes"],
        ["python3.13t","Common Unix executable name for the optional build. Packaging differs by platform."],
        ["sysconfig.get_config_var('Py_GIL_DISABLED')","Build capability. The corresponding C build macro identifies free-threaded compilation."],
        ["sys._is_gil_enabled()","Actual state at the point of observation. Probe after production imports."],
        ["-X gil=1 or PYTHON_GIL=1","Run the compatible build with the GIL enabled for comparison."]),
      "An audited multi-phase extension declares Py_mod_gil with Py_MOD_GIL_NOT_USED. Single-phase modules can use PyUnstable_Module_SetGIL. The declaration does not repair data races. Audit global caches, borrowed references, direct struct access and iteration with PyDict_Next. Use strong-reference APIs and critical sections where needed. Build the matching extension wheel for the t ABI."
    ],[
      py("reservations.py · protect the invariant across both builds",`
from concurrent.futures import ThreadPoolExecutor
from threading import Lock
import sys
import sysconfig

class Reservations:
    def __init__(self, capacity: int) -> None:
        if capacity < 0:
            raise ValueError("negative capacity")
        self.capacity = capacity
        self._ids: set[int] = set()
        self._lock = Lock()

    def reserve(self, request_id: int) -> bool:
        with self._lock:
            if request_id in self._ids:
                return True
            if len(self._ids) >= self.capacity:
                return False
            self._ids.add(request_id)
            return True

print("free-threaded build", bool(sysconfig.get_config_var("Py_GIL_DISABLED")))
print("GIL active", sys._is_gil_enabled())
ledger = Reservations(32)
with ThreadPoolExecutor(max_workers=8) as pool:
    accepted = list(pool.map(ledger.reserve, range(500)))
assert sum(accepted) == 32
winner = accepted.index(True)
assert ledger.reserve(winner)
`),
      "The lock covers duplicate detection, the capacity check and insertion. The insertion commits a new reservation. A retry sees the existing ID even at capacity. Treat capacity as fixed after construction. This in-memory example has one process and no durability.",
      {code:"python3.13 reservations.py\npython3.13t -X gil=1 reservations.py\npython3.13t -X gil=0 reservations.py",lang:"bash",caption:"Comparison matrix · requires both interpreters and compatible dependencies"}
    ],[
      "Forcing the GIL off can silence a safety fallback for an incompatible binary. Validate dependencies in isolation before that experiment. Check runtime state after lazy imports as well as startup. Test invariants under contention, not only final throughput.",
      "A single hot lock can erase gains. Partition by an independent resource such as inventory SKU when the quota is per SKU. Splitting a global quota into unrelated shards requires an explicit allocation protocol. Compare one-thread overhead, throughput, tail latency and RSS."
    ],[
      ask("A new metrics library silently flattens scaling. How do you distinguish GIL fallback from lock contention?",
        "Record build capability and runtime state before and after import. Inspect warnings and wheel compatibility. If the GIL stays off, profile lock wait and time inside exporters, then compare a no-export baseline. Avoid forcing unsupported native code into concurrent execution."),
      ask("Will the reservation lock prevent overselling across eight web workers?",
        "Each process owns its own set and lock. Move the invariant into a shared transactional store with an idempotency key and a conditional capacity update in the same transaction. Test retries after commit but before acknowledgement.")
    ]),


    // 8. Mutability
    lesson([
      "Identity asks whether two references reach the same object. Equality asks whether their values compare equal under the type’s rules. Mutation preserves identity but can change equality. Decide which parts of an entity are stable enough to identify it across its lifetime.",
      "Immutability is often shallow. A tuple fixes the identities of its immediate children. A list inside it can still grow. A frozen dataclass prevents ordinary field reassignment but does not recursively freeze a dictionary supplied by a caller."
    ],[
      "A hashable key needs a stable hash for its lifetime. Equal hashable objects must have equal hashes. Different objects can collide, so a hash alone is insufficient to identify a key. A dictionary uses a hash-guided probe sequence and compares candidate keys. A changed hash can direct future lookups away from the original entry.",
      "Defining __eq__ without defining a compatible __hash__ normally sets __hash__ to None. Mutable value objects benefit from that safeguard. Plain identity-based objects can remain hashable while their unrelated attributes change. A tuple is hashable only when its members are hashable.",
      table(["Operation","Consequence"],
        ["a is b","Identity. CPython commonly uses an address for id(), which may be reused after destruction."],
        ["a == b","Rich comparison may execute custom code. A method may return NotImplemented to allow another comparison path."],
        ["items += more","A list usually extends in place. All aliases see the change."],
        ["items = items + more","Ordinary list addition builds a new outer list. Elements are still shared."]),
      "A dictionary containing 1, True and 1.0 as keys has just one logical entry for those values. Their equality and hashes agree. If a protocol distinguishes types, enforce that distinction before insertion."
    ],[
      py("routing.py · normalize caller-owned data into stable cache keys",`
from collections.abc import Mapping
from dataclasses import dataclass

@dataclass(frozen=True, slots=True)
class RouteKey:
    tenant: str
    labels: tuple[tuple[str, str], ...]

    @classmethod
    def build(cls, tenant: str, labels: Mapping[str, str]) -> "RouteKey":
        return cls(tenant, tuple(sorted(labels.items())))

labels = {"region": "in", "tier": "paid"}
key = RouteKey.build("store-42", labels)
routes: dict[RouteKey, str] = {key: "priority"}
labels["tier"] = "trial"
equivalent = RouteKey.build("store-42", {"tier": "paid", "region": "in"})
assert routes[equivalent] == "priority"
assert RouteKey.build("store-42", labels) not in routes
print(key)
`),
      "Sorting makes mapping order irrelevant at O(k log k) construction cost. Build once at the request boundary when keys are reused. The contract requires immutable strings and a stable mapping during construction. Validate untyped ingress before calling the factory."
    ],[
      "Do not store hash(key) as a permanent shard ID. String and bytes hashing normally uses a per-process randomized seed. Use an explicitly defined stable partitioner and canonical byte encoding for cross-process routing.",
      "A tuple containing a list can surprise code using augmented assignment. In pair[0] += values the list can mutate before the attempted tuple item assignment raises TypeError. Exceptions do not imply rollback. Compute a new value before committing a multi-step update."
    ],[
      ask("A dictionary reports thousands of keys during iteration, but a subset cannot be retrieved. What would you inspect?",
        "Check custom __hash__ and __eq__ against fields that changed after insertion. Rebuild from authoritative records using immutable canonical keys, defining how to resolve newly equal duplicates. Test that every allowed mutation preserves key lookup."),
      ask("Should a request cache key use a frozenset of header values?",
        "Only when order and multiplicity are semantically irrelevant. Repeated values, paired header names and tenant isolation may matter. Derive a canonical representation from protocol semantics and test both equivalent and deliberately distinct requests.")
    ]),

    // 9. Copying
    lesson([
      "Copying is a decision about which edges in an object graph may still point into the original. Assignment creates another binding. A shallow copy normally replaces the root container. A deep copy traverses eligible descendants and uses a memo to preserve sharing within the new graph.",
      "Before copying a workflow, classify every dependency. Mutable execution state often needs isolation. Immutable rules can be shared. A socket or lock needs an explicit ownership policy. No generic traversal can infer these business rules."
    ],[
      "copy.copy can dispatch to __copy__. copy.deepcopy passes an identity-indexed memo to __deepcopy__. The memo allows two paths to a shared child to converge on one clone. For a cycle, insert the new shell in memo before copying descendants. The copy machinery can also use registered reduction and pickle protocols.",
      table(["Strategy","Typical cost and boundary"],
        ["Assignment","Constant-time binding. Every mutation remains visible through aliases."],
        ["Shallow list copy","Linear in reference slots. Descendants are shared."],
        ["Deep graph copy","Ordinarily proportional to visited vertices and edges plus memo space. Custom hooks can dominate."],
        ["copy.replace in 3.13","Produce an updated record for supported types, including dataclasses and named tuples. Unchanged nested state can remain shared."]),
      "Atomic immutable leaves may be returned unchanged. The memo prevents repeated cloning of the same mutable node in one traversal. It cannot turn separate equal objects into a single canonical object."
    ],[
      py("workflow.py · clone a cyclic plan while sharing immutable rules",`
from __future__ import annotations
import copy
from typing import Self

class Stage:
    def __init__(self, rules: tuple[str, ...]) -> None:
        self.rules = rules
        self.edges: list[Stage] = []

    def __copy__(self) -> Self:
        other = type(self)(self.rules)
        other.edges = self.edges.copy()
        return other

    def __deepcopy__(self, memo: dict[int, object]) -> Self:
        clone = type(self)(self.rules)
        memo[id(self)] = clone
        clone.edges = copy.deepcopy(self.edges, memo)
        return clone

root, retry = Stage(("validate",)), Stage(("retry",))
root.edges.extend([retry, retry])
retry.edges.append(root)
shallow = copy.copy(root)
isolated = copy.deepcopy(root)
assert shallow.edges is not root.edges and shallow.edges[0] is retry
assert isolated.rules is root.rules
assert isolated.edges[0] is isolated.edges[1]
assert isolated.edges[0] is not retry
assert isolated.edges[0].edges[0] is isolated
print("alias and cycle invariants preserved")
`),
      "The shallow hook intentionally copies the adjacency list one level, keeping target nodes shared. The deep hook shares the immutable rule tuple and redirects the back edge into the clone. Remove memo registration and the cycle repeatedly re-enters the hook."
    ],[
      "Using a fresh memo for each field splits shared state. Reusing one memo across unrelated requests can retain objects or incorrectly reuse a previous snapshot. Keep its lifetime to one logical copy operation.",
      "Deep copying a graph while another thread mutates it can produce a mixture of revisions. Publish immutable versions, capture under a lock or use a storage snapshot. A recursive hook may also exhaust recursion depth on a very long acyclic chain. Use explicit work queues for unbounded graphs."
    ],[
      ask("A dry-run deployment accidentally wrote to the live sink after copying its workflow. How would you redesign it?",
        "Separate the declarative plan from runtime capabilities. Clone or replace plan state, then construct the execution environment with a dry-run sink. Make copying live clients fail explicitly and test that no production handle is reachable from the dry-run dependency graph."),
      ask("Should you replace deepcopy with JSON round-tripping to save time?",
        "Only if a JSON tree is the intended contract. Cycles, aliasing, tuple types, bytes and non-string keys can fail or change meaning. Benchmark a targeted update that copies only the affected branch and keeps the rest immutable.")
    ]),

    // 10. Object lifecycle
    lesson([
      "Construction selects an object and then initializes it. Resource lifetime is a separate agreement. A wrapper may remain reachable after its file closes, or become unreachable while finalization is delayed. Define valid states and make release safe to repeat.",
      "Use __new__ when the value must be established before initialization, especially for immutable subclasses. Use __init__ for ordinary instance setup. Keep network acquisition, pooling and retries visible in a factory or context manager."
    ],[
      "For the usual type.__call__ path, tp_new invokes creation. If it returns an instance of the requested class or a subtype, the resulting object’s initialization slot runs. Returning an unrelated object skips that step. Returning a cached instance can initialize the same object repeatedly. __init__ must return None.",
      "Slots create member descriptors in the class. In CPython a normal object-valued slot reserves space at a fixed instance offset for a reference. The target object still has its own allocation. A missing slot is unset, and ordinary access raises AttributeError. Reading a slot can specialize, but ordinary attributes can also specialize.",
      table(["Layout choice","Consequence"],
        ["Ordinary instance","Dynamic attributes, often key sharing or managed storage. Inspecting __dict__ may materialize it."],
        ["__slots__ with named fields","Predictable field set when no base supplies a dictionary. Values still consume their own memory."],
        ["__weakref__ slot","Allows weak references if support is otherwise absent."],
        ["Subclass without slots","Usually adds dynamic storage again. Use empty slots in a subclass with no extra state."]),
      "The deallocator may invoke a finalizer even after partial initialization. __del__ can run during shutdown, in an unexpected thread or as a side effect of another operation. Exceptions there are reported as unraisable. Avoid blocking locks and dependencies on module globals."
    ],[
      py("segments.py · validate an immutable offset and own a temporary stream",`
from tempfile import TemporaryFile
from types import TracebackType
from typing import BinaryIO, Self

class Offset(int):
    __slots__ = ()

    def __new__(cls, value: int) -> Self:
        if type(value) is not int or value < 0:
            raise ValueError("expected a nonnegative integer")
        return super().__new__(cls, value)

class Segment:
    __slots__ = ("_file", "__weakref__")

    def __init__(self) -> None:
        self._file: BinaryIO = TemporaryFile(mode="w+b")

    def append(self, data: bytes) -> Offset:
        start = Offset(self._file.seek(0, 2))
        self._file.write(data)
        return start

    def close(self) -> None:
        self._file.close()

    def __enter__(self) -> Self:
        return self

    def __exit__(self, kind: type[BaseException] | None,
                 error: BaseException | None, tb: TracebackType | None) -> None:
        self.close()

with Segment() as segment:
    assert segment.append(b"EVT1") == 0
    assert segment.append(b"data") == 4
segment.close()
print("segment released")
`),
      "The integer value is fixed at creation. The stream has an explicit lexical owner, and repeated close delegates to an idempotent file operation. An exception inside the with block propagates. This adapter assumes a single writer and a local buffered temporary file."
    ],[
      "If a constructor acquires two resources and the second operation fails, __exit__ has not yet been entered. Stage acquisition with ExitStack, transferring ownership only after all initialization succeeds. Test each failure point.",
      "Slots are a layout tool, not validation or immutability. Benchmark equal populations in fresh processes. Compare memory after constructing all objects and after assigning optional fields. Include weak-reference requirements, serialization and subclass compatibility in the decision."
    ],[
      ask("A pooled client loses its authentication state whenever a second caller constructs it. Why?",
        "A caching __new__ returned the existing instance and normal construction invoked __init__ again. Put caching in an explicit factory that initializes once, synchronizes creation and defines invalidation and close ownership."),
      ask("Why does adding slots show no savings in a framework subclass?",
        "Inspect the base class for a dictionary or weak-reference storage. Check whether the subclass introduces a dictionary and whether native buffers dominate. Compare total live memory instead of only the wrapper’s shallow size.")
    ]),


    // 11. Bytecode
    lesson([
      "Bytecode is the interpreter’s execution plan for a code object. It describes stack operations, branches and calls, while the actual cost depends on the objects those instructions encounter. One multiplication can dispatch to a small integer operation, a large-array kernel or a user-defined method.",
      "Read disassembly to form a hypothesis. Measure the workload to decide whether the hypothesis matters. A shorter instruction sequence can perform more work, allocate more memory or spend longer waiting on native code."
    ],[
      "CPython 3.13 uses two-byte instruction units, with EXTENDED_ARG for larger operands and inline cache entries for selected families. The visible listing can hide those cache units. Jump targets are displayed with logical labels by default in 3.13. Use dis.dis with show_offsets=True when investigating offsets.",
      "Tier 1 adapts hot instruction sites. Observed types and inline cache state can select a specialized handler guarded by assumptions. A miss falls back to generic handling as necessary. Repeated misses can trigger deoptimization and later specialization. A combined instruction such as LOAD_FAST_LOAD_FAST may already appear in the cold listing.",
      table(["View","What it answers"],
        ["dis.dis(fn)","Which baseline operations and control-flow paths did the compiler produce?"],
        ["dis.dis(fn, adaptive=True, show_caches=True)","What specialized operations and cache entries are visible in this execution?"],
        ["dis.get_instructions(fn)","How can a tool inspect structured instruction records without parsing spacing?"],
        ["dis.stack_effect(opcode, arg, jump=True)","What net change occurs on the taken branch for this instruction?"]),
      "The optional experimental 3.13 Tier 2 pipeline translates hot instruction sequences into micro-operations, then optimizes traces. Depending on build configuration a Tier 2 interpreter can execute the intermediate form or a JIT can generate machine code. Ordinary Tier 1 specialization alone does not establish that a JIT is active. co_code is a baseline byte string, not a live native-code listing."
    ],[
      py("billing_probe.py · compare baseline and warmed instructions",`
import dis
from collections.abc import Callable

def charge(units: int, rate: int) -> int:
    return units * rate

def inspect_site(fn: Callable[[int, int], int], *, warm: bool) -> None:
    for op in dis.get_instructions(fn, adaptive=warm):
        print(op.opname, op.argrepr)

inspect_site(charge, warm=False)
total = sum(charge(i, 12) for i in range(5000))
assert total == 149_970_000
inspect_site(charge, warm=True)
dis.dis(charge, adaptive=True, show_caches=True)
`),
      output("CPython 3.13.5 · baseline, then warmed · instruction names and arguments",`
RESUME
LOAD_FAST_LOAD_FAST units, rate
BINARY_OP *
RETURN_VALUE
RESUME_CHECK
LOAD_FAST_LOAD_FAST units, rate
BINARY_OP_MULTIPLY_INT *
RETURN_VALUE
`),
      "Read the operand stack bottom to top. Loading the pair changes an empty stack to [units, rate]. Multiplication consumes both references and pushes the product. RETURN_VALUE transfers that result back to the caller. The warmed handler checks its integer assumptions. The listing omits the probe’s final cache detail, which can vary across runs.",
      h("A second experiment"),
      "Run the probe again with a separate workload alternating integer and floating-point inputs at the same multiplication site. Update the type annotations and correctness check for mixed arithmetic. Compare warm adaptive listings across several runs. A site may specialize, fall back or remain generic. Do not assert an exact opcode sequence in application tests."
    ],[
      "Minor versions can change opcode names, operands, exception tables and cache layout. Avoid patching co_code or indexing raw byte strings to infer source positions. Use dis and code-object position APIs appropriate to the running interpreter.",
      "A debugger, tracing hook, build flag or cold function can change the observed path. Separate cold startup from steady-state timing. The bytecode for a check and update cannot establish atomicity across callbacks, threads or interpreters."
    ],[
      ask("An optimization removed two opcodes but production latency rose. How do you investigate?",
        "Compare identical input type distributions after warm-up. Inspect allocation volume, native calls and tail latency, then sample the real hot path. A new temporary container or polymorphic call can dominate any dispatch savings. Retain the change only if representative measurements support it."),
      ask("Can an observability library depend on exact bytecode offsets across 3.12 and 3.13?",
        "Use version-specific disassembly and public position or monitoring interfaces. Test jumps, exceptions and cache-bearing instructions on every supported minor. Fail gracefully for unknown instructions rather than silently assigning a sample to the wrong source line.")
    ]),

    // 12. Memory management
    lesson([
      "A process can release every request object and still keep most of its peak resident memory. Three questions need separate evidence. Which objects remain reachable? Which allocator regions remain reserved? Which physical pages are actually resident and private to this worker?",
      "Start with a repeatable workload, a warm baseline and fixed observation points. A leak grows across equivalent cycles after expected cache warm-up. A high-water plateau might be retained capacity, fragmentation, a bounded cache or simply the metric’s definition."
    ],[
      "Small allocations share pools. A few long-lived blocks distributed across pools can prevent arenas from becoming empty. Larger native allocations, thread stacks and memory mappings follow different paths. Returning memory to a Python allocator, returning it to the operating system and reducing RSS are separate events.",
      table(["Signal","Interpretation and blind spot"],
        ["tracemalloc current / peak","Live traced allocations since tracing began and a high-water value. Native code can allocate outside traced domains."],
        ["Snapshot difference","Net live blocks by traceback or line between two instants. It hides churn that was freed between them."],
        ["RSS","Resident pages mapped into this process. Shared pages can count in multiple workers."],
        ["PSS / private pages","PSS apportions shared pages. Private clean and dirty values help diagnose copy-on-write loss on Linux."],
        ["ru_maxrss","A historical maximum, with platform-specific units. It cannot prove current residency."]),
      "Fork initially shares physical pages using copy-on-write. A write to a shared page can create a private copy. Traversal metadata updates by cyclic GC can dirty inherited pages even when application data is logically read-only. Ordinary reference-count writes, cache fills and mutation can still dirty pages after gc.freeze()."
    ],[
      py("retention_probe.py · compare two bounded workload windows",`
from collections import deque
from pathlib import Path
import gc
import tracemalloc as tm

def resident_kib() -> str:
    try:
        lines = Path("/proc/self/status").read_text().splitlines()
    except OSError:
        return "unavailable"
    return next((s for s in lines if s.startswith("VmRSS:")), "unavailable")

def window(cache: deque[bytes], count: int) -> None:
    for i in range(count):
        cache.append(i.to_bytes(8) + bytes(4088))

def sample() -> None:
    cache: deque[bytes] = deque(maxlen=256)
    tm.start(8)
    try:
        window(cache, 512)
        gc.collect()
        before = tm.take_snapshot()
        tm.reset_peak()
        window(cache, 4096)
        gc.collect()
        current, peak = tm.get_traced_memory()
        after = tm.take_snapshot()
        print("current", current, "peak", peak, resident_kib())
        for stat in after.compare_to(before, "lineno")[:5]:
            print(stat)
        assert len(cache) == 256
    finally:
        tm.stop()

if __name__ == "__main__":
    sample()
`),
      "Run once as written. Then change the deque to an unbounded deque in an isolated test and replace the length assertion with the expected total. The retained payload difference should be about 16 MiB for the second window before overhead. The bounded run retains roughly 1 MiB of payload across both snapshots. Inspect net size and count together.",
      h("A controlled prefork experiment"),
      py("prefork_probe.py · standalone, single-threaded POSIX process only",`
import gc
import os
import sys

def run_probe() -> int:
    if not hasattr(os, "fork") or not sys._is_gil_enabled():
        print("Requires a conventional GIL build with fork support")
        return 0
    was_enabled = gc.isenabled()
    gc.disable()
    try:
        catalog = [(i, str(i)) for i in range(50_000)]
        gc.freeze()
        pid = os.fork()
        if pid == 0:
            try:
                gc.enable()
                gc.collect()
                ok = catalog[42] == (42, "42")
            except BaseException:
                os._exit(1)
            os._exit(0 if ok else 1)
        _, status = os.waitpid(pid, 0)
        return os.waitstatus_to_exitcode(status)
    finally:
        gc.unfreeze()
        if was_enabled:
            gc.enable()

if __name__ == "__main__":
    raise SystemExit(run_probe())
`),
      "This isolated process starts without an existing frozen generation. Disable automatic collection early in the parent to limit holes, build long-lived state, freeze immediately before fork, then re-enable collection for new objects in the child. The example waits before unfreezing the parent. In a server use the process manager’s lifecycle hooks and compare worker PSS and Private_Dirty from /proc/PID/smaps_rollup under equal traffic.",
      note("Run this probe only as a fresh standalone process on a fork-safe platform such as Linux. Do not fork a multithreaded application or a live notebook. With spawn or fork followed by exec, the preloaded Python graph does not survive into the new interpreter.")
    ],[
      "gc.freeze moves tracked objects into a permanent generation ignored by future cyclic collections. It neither makes objects immutable nor prevents normal reference-count reclamation. A newly unreachable cycle involving frozen objects may remain until unfreeze. Freezing request caches can preserve exactly the graph you meant to discard.",
      "Snapshot collection and deeper traceback histories consume time and memory. Establish a tracing budget and consider a canary worker. Forced GC changes the measurement, so use the same policy on both sides and separately record normal production behavior.",
      "For an allocator comparison start a fresh process with PYTHONMALLOC=malloc on a compatible conventional build. Keep Python version, request mix and worker count fixed. A lower idle RSS can come with a throughput penalty. Do not deploy allocator changes on a single peak reading."
    ],[
      ask("Worker RSS increases by 200 MiB while traced live bytes stay flat. What do you measure next?",
        "Check current resident memory rather than a high-water mark. Inspect private dirty pages, mapped files, thread count and native allocations. Compare fresh workers under the same load with native codecs disabled. A flat trace cannot distinguish native leaks from fragmentation or copy-on-write loss."),
      ask("A team multiplies one worker’s RSS by 16 and rejects a prefork deployment. Is the estimate defensible?",
        "It can count shared pages 16 times. Sum proportional set sizes across the parent and workers, inspect actual container memory and replay representative writes. Budget for simultaneous private peaks and rolling restarts. Re-test after traffic has dirtied pages.")
    ])
  ]);
})();

