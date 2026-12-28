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
  const list = (...items) => ({list:items});
  const steps = (...items) => ({steps:items});
  const takeaway = (...items) => ({takeaway:items.length===1?items[0]:items});
  const glossary = (...pairs) => ({glossary:pairs});
  const ex = (number, title, difficulty, prompt, hint, solution) => ({exercise:{number,title,difficulty,prompt,hint,solution}});
  const quiz = (...items) => ({quiz:items});
  const mcq = (question, options, answer, explanation) => ({question, options, answer, explanation});
  const lesson = (...sections) => ({sections});

  PythonGuide.register(1, [
    // 1. Execution model
    lesson([
      "When you run a Python script, it does not simply read one line of text at a time and guess what it means. Python goes through distinct phases: **parsing** checks grammar and structure, **compilation** analyzes variable scopes and turns syntax into bytecode instructions, and **execution** creates live objects, runs imports, and executes your logic. That is why a deployment can pass a quick syntax check and still crash before serving its very first request.",
      "A helpful mental model is **sheet music versus a live performance**. The reusable instructions live in a **code object** (the sheet music). A **function** binds that code object to a specific environment — global variables, default argument values, and optional closure cells (the orchestra and concert hall). Calling the function creates temporary state for one execution (one performance). Two different tenants can share the exact same instructions yet observe completely different settings.",
      glossary(
        ["AST (Abstract Syntax Tree)", "A tree representation of your program's grammatical structure after comments and most formatting whitespace are removed."],
        ["code object", "An immutable compiled bundle of bytecode instructions, constants (`co_consts`), variable names (`co_names`, `co_varnames`), and source locations."],
        ["function", "A runtime object wrapping a code object together with globals, default arguments, and any captured closure cells."],
        ["PVM (Python Virtual Machine)", "The evaluation loop inside the interpreter that steps through bytecode instructions. It is not a separate operating-system process."],
        [".pyc file", "A cached bytecode file saved in `__pycache__` that skips re-parsing and re-compiling unchanged source, though the module body still executes on import."]
      ),
      note("The examples in this module target **CPython 3.13.5**. Internal layouts, instruction names, thresholds, and allocator policies are implementation details. Always run probes on your actual deployment build before making capacity decisions.")
    ],[
      h("The five stages from source text to running code"),
      "In CPython, source code flows through a clear pipeline before a single line of your program produces a result:",
      steps(
        "**Decode and lex** (`Parser/`): raw source bytes are decoded into Unicode text and split into tokens, including `INDENT` and `DEDENT` tokens for Python's block structure.",
        "**PEG parser** (`Parser/`): grammar rules turn tokens into an **Abstract Syntax Tree (AST)**. Comments and most formatting disappear here.",
        "**Symbol analysis** (`Python/symtable.c`): the compiler scans every scope to classify each name as **local**, **global**, **free**, or **cell**.",
        "**Code generation** (`Python/compile.c`): AST nodes become a control-flow graph of bytecode instructions. Optimization and assembly resolve jumps, constants, line positions, and exception tables.",
        "**Evaluation** (`Python/ceval.c`): `_PyEval_EvalFrameDefault` runs generated instruction handlers (derived from `Python/bytecodes.c`) against a frame, a value stack, and a namespace."
      ),
      table(["Stage","What crosses the boundary","Diagnostic question"],
        ["Decode and lex","Source bytes become characters and tokens including `INDENT` and `DEDENT`.","Is the source encoding valid?"],
        ["PEG parser","Grammar actions construct an abstract syntax tree. Comments and most formatting disappear.","Does the expression group as intended?"],
        ["Symbol analysis","Bindings establish local, global, free, and cell variables.","Will a later assignment make an earlier read local?"],
        ["Code generation","Instructions form a control-flow graph. Optimization and assembly resolve jumps, constants, positions, and exception regions.","Which work survives compilation?"],
        ["Evaluation","The interpreter dispatches instructions against a frame, value stack, and namespace.","Which operation invokes user code or raises?"]),
      h("How definitions and imports execute"),
      "A nested `def` statement does **not** run the inner function body during compilation. Instead, compiling the outer scope stores the inner function's **code object** inside the parent's `co_consts` tuple. At runtime, executing the `def` statement creates a fresh **function object** wrapping that code object.",
      "When you import a module for the first time in an interpreter, a valid `.pyc` file lets Python skip decoding, parsing, and compilation — **not execution**. The module body still runs top to bottom on first load. Later ordinary imports in the same interpreter usually return the cached module object already stored in `sys.modules`."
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
      h("Step-by-step walkthrough"),
      steps(
        "**`prepare()` parses and checks the AST**: `ast.parse(source, filename, mode=\"exec\")` turns the source string into an AST without executing it. Walking the tree rejects any `import` or `from ... import` node before compilation begins.",
        "**`compile()` produces a reusable `CodeType` object**: `dont_inherit=True` avoids inheriting compiler `__future__` flags from the caller. Keeping the logical filename (`\"policy_v7.py\"`) ensures tracebacks point to the deployed revision.",
        "**Executing the same code object in two namespaces**: the loop runs `exec(unit, namespace)` twice with different `ceiling` values (`10` and `100`). Each run executes the `def admit(...)` statement, producing a new `FunctionType` bound to its own `namespace` dictionary.",
        "**Shared code, isolated behavior**: `low.__code__ is high.__code__` passes because both functions wrap the exact same compiled instructions, yet `low(30)` returns `False` and `high(30)` returns `True` because each reads `ceiling` from its own globals dict.",
        "**Reading the disassembly**: `low.__code__.co_names` prints `('ceiling',)`. In the bytecode, `RESUME` sets up execution, `LOAD_FAST` pushes the local argument `cost`, `LOAD_GLOBAL` resolves `ceiling` from globals (then builtins if absent), `COMPARE_OP` compares them with `<=`, and `RETURN_VALUE` returns the boolean. The numeric operand `42` is specific to this bytecode version."
      ),
      "Try changing `source` to a module-level `return 1` statement in a scratch file: `ast.parse()` succeeds because the grammar allows a `return` node, yet `compile()` fails with `SyntaxError: 'return' outside function` because symbol/code analysis enforces scope rules."
    ],[
      h("Common mistakes and caveats"),
      list(
        "**Treating AST checks as a security sandbox**: The example executes **trusted** release artifacts only. Blocking `Import` and `ImportFrom` nodes still leaves function calls, attribute traversal, and existing capabilities open. Never run untrusted user expressions with `exec()`.",
        "**Surprise `UnboundLocalError` from conditional assignments**: In Python, assigning to a name *anywhere* inside a function body normally marks that name as **local** for the entire function during symbol analysis. Reading it before that branch executes raises `UnboundLocalError` even if a global variable with the same name exists. A syntax or compile check will not catch this cold-path bug.",
        "**Assuming `.pyc` files skip startup side effects**: Default argument expressions, decorators, and top-level calls run when the module executes — not during compilation. Bytecode caching will never eliminate a network call hidden inside a decorator or module body. Always measure cold imports separately from steady-state request latency."
      )
    ],[
      takeaway(
        "Parsing checks syntax; compilation resolves scopes and emits bytecode; execution creates objects and runs module/function bodies.",
        "A **code object** holds reusable instructions; a **function** binds those instructions to globals, defaults, and closures.",
        "Valid `.pyc` files skip re-compilation, never module-level execution — isolate expensive startup work from imports."
      ),
      ask("A service ships warm .pyc files. Why does every spawned worker still open a database connection during startup?",
        "Each worker imports the module in a fresh interpreter. The `.pyc` cache skips **compilation**, while the **module body** still executes top to bottom and constructs the client. Move connection ownership into explicit worker startup and teardown hooks, and measure import time and connection latency independently."),
      ask("Can you replace a policy function by swapping only its __code__?",
        "That is risky. Existing globals, defaults, and closure bindings survive the swap, and mismatched free-variable counts can raise `ValueError`. Instead, build a complete replacement function, validate it, and publish the new callable behind a synchronization boundary so in-flight calls finish on their original revision.")
    ],[
      ex(1, "Spot the phase that fails", "Easy",
        [
          "Classify which stage — **parsing**, **compilation**, or **execution** — first raises an error for each snippet:",
          steps(
            "`if x == 1 print(x)`",
            "`def f(): return x` followed by calling `f()` when `x` is undefined",
            "A top-level `return 42` at module scope"
          )
        ],
        "Ask yourself: is the sentence grammatically broken, grammatically valid but illegal in this scope, or valid bytecode that only discovers a missing object while running?",
        [
          "1. **Parsing** (`SyntaxError`): missing colon breaks Python's grammar rules.",
          "2. **Execution** (`NameError`): `f` parses and compiles cleanly because `x` might be defined globally before `f()` is called. The error occurs only when `LOAD_GLOBAL` runs.",
          "3. **Compilation** (`SyntaxError: 'return' outside function`): `ast.parse()` accepts the node structure, while code generation rejects `return` outside a function scope."
        ]
      ),
      ex(2, "Diagnose a cold-path UnboundLocalError", "Medium",
        [
          "Explain why this function fails when `flag` is `False`, even though `LIMIT` is defined at module level:",
          py("snippet.py", `
LIMIT = 10

def check(x: int, flag: bool) -> bool:
    if flag:
        LIMIT = 5
    return x <= LIMIT
`)
        ],
        "Think about the **symbol analysis** stage. Does Python decide whether `LIMIT` is local at runtime or at compile time?",
        [
          "During **symbol analysis**, Python sees the assignment `LIMIT = 5` inside `check()`. That marks `LIMIT` as a **local variable** for the entire function body — even when `flag` is `False`. When the `if` branch is skipped, `return x <= LIMIT` executes `LOAD_FAST` on an unset local slot and raises `UnboundLocalError`.",
          py("fixed.py", `
LIMIT = 10

def check(x: int, flag: bool) -> bool:
    effective_limit = 5 if flag else LIMIT
    return x <= effective_limit
`)
        ]
      ),
      ex(3, "Reuse one compiled unit across isolated configs", "Challenging",
        "Using `compile()` and `exec()`, compile the formula `def score(n): return n * weight + bias` **once**, then create two functions — `light` (`weight=2, bias=1`) and `heavy` (`weight=10, bias=5`) — and verify with assertions that they share the same `__code__` object while producing different outputs for `n = 4`.",
        "Execute the compiled code object in two separate dictionaries, each pre-populated with its own `weight` and `bias` keys.",
        [
          py("solution.py", `
unit = compile("def score(n): return n * weight + bias", "scoring.py", "exec")
ns_light = {"weight": 2, "bias": 1}
ns_heavy = {"weight": 10, "bias": 5}
exec(unit, ns_light)
exec(unit, ns_heavy)

light = ns_light["score"]
heavy = ns_heavy["score"]

assert light.__code__ is heavy.__code__
assert light(4) == 9
assert heavy(4) == 45
`),
          "Because `def score` is executed inside each dictionary, both functions wrap the exact same compiled `CodeType` object while holding references to separate `__globals__` dictionaries."
        ]
      )
    ],[
      quiz(
        mcq("A developer deploys code that passed `ast.parse()` without errors, yet importing the module raises `SyntaxError: 'return' outside function`. Why?",
          ["AST parsing only checks syntax and ignores scope legality, which compilation validates.",
           "`.pyc` files automatically rewrite misplaced `return` statements during caching.",
           "`ast.parse()` executes module bodies in a sandbox that hides scope errors.",
           "CPython skips symbol analysis when a module has no `import` statements."],
          0,
          "`ast.parse()` checks grammar structure only. Scope rules such as disallowing `return` outside a function are enforced later during symbol analysis and code generation (`compile()`)."),
        mcq("Two functions `low` and `high` are produced by running `exec(unit, namespace)` twice with different `ceiling` values. Which statement is true?",
          ["`low` and `high` share the same `__globals__` dict because they share `unit`.",
           "Each function must recompile `source` from text whenever it is called.",
           "`low.__code__ is high.__code__` is `True`, and each reads `ceiling` from its own globals dict.",
           "`low` and `high` copy the value of `ceiling` into `co_consts` during `exec()`."],
          2,
          "The compiled code object is reusable instructions (`low.__code__ is high.__code__`). Executing `def` creates distinct function objects, each bound to the namespace dictionary passed to `exec()`."),
        mcq("Your CI build pre-compiles all modules into `.pyc` files. What work does a fresh Python worker STILL perform on its first `import config`?",
          ["Lexing and PEG parsing of the `.py` source file.",
           "Executing the top-level statements in the module body.",
           "Re-generating the control-flow graph for every nested function.",
           "Skipping the module completely until a function inside it is called."],
          1,
          "A valid `.pyc` skips source decoding, parsing, and compilation. The interpreter still executes the module body the first time that interpreter imports it."),
        mcq("Why is rejecting `ast.Import` and `ast.ImportFrom` insufficient to safely execute untrusted user code with `exec()`?",
          ["Python ignores `ast.walk()` results inside `compile()`.",
           "Compiled bytecode automatically re-enables imports at runtime.",
           "Because `dont_inherit=True` disables all AST validation rules.",
           "User code can still invoke existing builtins, callables, and attribute chains to access capabilities."],
          3,
          "AST import filtering is only a review aid for trusted artifacts. Without OS/process isolation, arbitrary calls and attribute access remain available to executed code.")
      )
    ]),

    // 2. CPython architecture
    lesson([
      "When estimating how much memory a Python data structure uses, **follow ownership, not surface size**. Think of a list like a row of coat-check claim tickets: a list of 100,000 references to *one* shared jacket owns 100,000 tickets and 1 jacket. A list of 100,000 separate jackets owns 100,000 tickets *and* 100,000 jackets. Both lists look identical from the outside (`len(items) == 100_000`, same shallow `sys.getsizeof(items)`), yet their real memory footprint is completely different.",
      "CPython wraps every Python value in a standard C header so the runtime can ask *any* object what type it is and what operations it supports. **How** that object's memory is allocated is a separate layer: two objects with identical Python behavior can live in very different backing storage.",
      glossary(
        ["PyObject", "The standard C header on every Python object. On a typical 64-bit release GIL build, it stores `ob_refcnt` and `ob_type` (commonly 16 bytes together)."],
        ["PyVarObject", "An extended header adding `ob_size` for variable-length objects such as lists, tuples, and bytes."],
        ["pymalloc", "CPython's specialized small-object allocator (used for requests up to 512 bytes on conventional builds) that manages memory in blocks, pools, and arenas."],
        ["shallow size", "The bytes occupied by an object itself (header plus immediate fields/slots), excluding the separate objects it references."]
      )
    ],[
      h("Read the header before estimating the payload"),
      "On a typical 64-bit release GIL build, `PyObject` starts with a **reference count** (`ob_refcnt`) and a **type pointer** (`ob_type`), usually 16 bytes together. The type struct supplies C function pointers (**slots**) such as `tp_call` (calling an object) and `tp_dealloc` (cleaning it up). `PyVarObject` adds `ob_size` for a type-specific logical length.",
      list(
        "**`list`**: stores an `ob_item` pointer to a **separately allocated** array of object pointers, plus an `allocated` capacity field. Its length can be smaller than its capacity (spare room avoids reallocating on every `append()`).",
        "**`tuple`**: stores its element pointers **inline** right inside the tuple allocation — no separate pointer array and no spare growth capacity.",
        "**GC and build differences**: containers tracked by the cyclic garbage collector may carry extra metadata *before* the visible `PyObject` header. Debug builds and free-threaded builds change these exact header layouts."
      ),
      h("How pymalloc organizes small allocations"),
      "Frequent small allocations directly through the OS allocator would be slow and fragmented. CPython's `pymalloc` layers them into three units:",
      table(["pymalloc unit","Role in a typical 64-bit GIL build"],
        ["Block","One small allocation rounded up to a size class. The small-request cutoff is **512 bytes**."],
        ["Pool","A region split into blocks of one size class at a time. A completely empty pool can be repurposed for another class."],
        ["Arena","A **1 MiB** region on standard 64-bit builds (**256 KiB** on 32-bit builds). Even one live pool can pin an entire arena."],
        ["Larger request","Requests over 512 bytes fall through to the underlying raw allocator. The cutoff applies to each *individual request*, not the whole graph."]),
      "The C API cleanly separates **raw**, **memory**, and **object** allocation domains. Every allocation must be freed with the matching family — for example, memory from `PyMem_Malloc` must be released with `PyMem_Free`. **Free-threaded Python 3.13** replaces `pymalloc` with **mimalloc** for Python objects and enforces stricter domain rules."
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
      h("Step-by-step walkthrough"),
      steps(
        "**Iterative graph walk with deduplication**: `batch_bytes()` uses a `deque` as an explicit work stack (avoiding Python recursion limits) and a `seen` set of `id(value)` values so each distinct object is counted **only once**.",
        "**Counting shallow sizes**: for every unvisited object, it adds `sys.getsizeof(value)`. If the object is a `list` or `tuple`, it pushes its child references onto `pending`.",
        "**Two batches with identical list sizes**: both `shared` and `separate` contain 4,096 `(int, bytes)` tuples, so the outer list costs **33,048 bytes** in both cases.",
        "**Why the totals diverge by over 4.3 MB**: `shared` points every tuple at the single `payload` object. `separate` allocates **4,095 extra** `bytes(1024)` objects at **1,057 bytes** each (1,024 payload bytes plus 33 bytes of header/terminator overhead on this build)."
      ),
      "Remember: these numbers are **shallow-size sums** for this specific graph, not total process memory. The `seen` set itself takes memory proportional to the number of nodes, and this restricted estimator only traverses `list` and `tuple` containers — run tools like this off the hot request path."
    ],[
      h("Common mistakes and caveats"),
      list(
        "**Confusing `sys.getsizeof()` with total memory owned**: `sys.getsizeof()` asks the object's type for its shallow size and adds applicable GC header overhead. It does **not** follow child references, and it cannot see external ownership such as an `mmap` region, a shared NumPy base buffer, or a C database cache.",
        "**Overcounting shared objects**: Even a full graph walk can overstate incremental cost if the objects it visits were already kept alive somewhere else in the process.",
        "**Linear extrapolation from tiny samples**: Multiplying a 10-record sample by 1,000,000 misses list capacity over-allocation, `pymalloc` size-class rounding, and payload sharing. Always test with representative high-cardinality and repeated-key inputs.",
        "**Hard-coding struct offsets in C extensions**: Always use public C-API accessors such as `Py_TYPE()` instead of assuming fixed byte offsets — headers change between GIL, debug, and free-threaded builds."
      )
    ],[
      takeaway(
        "`sys.getsizeof()` reports an object's **shallow size** only — follow ownership through the object graph to estimate real memory cost.",
        "Lists own a separate resizable pointer array; tuples store references inline without spare growth capacity.",
        "`pymalloc` groups small requests (<= 512 bytes) into blocks, pools, and arenas; free-threaded 3.13 uses `mimalloc` instead."
      ),
      ask("After switching to tuples the graph estimate drops by 8%, but container memory barely moves. What do you check?",
        "Compare equal live batches and their backing buffers, then measure allocator retention and private resident pages. Tuples save some per-container metadata and spare list capacity, but **payloads** often dominate. Fix payload duplication first if the experiment reveals a big gap."),
      ask("Would pooling every short-lived record reduce memory?",
        "Not necessarily. A strong object pool holds onto peak memory, delays arena release, and forces you to carefully reset every field before reuse. Benchmark a bounded pool only when constructor or native allocation cost is genuinely significant — and compare idle memory *after* a burst, not just peak throughput.")
    ],[
      ex(1, "Compare list and tuple storage", "Easy",
        "In Python, create a 100-element `list` and a 100-element `tuple` containing the same integers. Compare `sys.getsizeof()` on both, then append 1 element to the list and check `sys.getsizeof()` again. Explain why the list's size may jump by more than 8 bytes.",
        "Remember that lists allocate spare **capacity** in their separate `ob_item` pointer array so repeated appends stay amortized O(1).",
        [
          py("compare_containers.py", `
import sys

t = tuple(range(100))
lst = list(t)
print("tuple:", sys.getsizeof(t))
print("list before:", sys.getsizeof(lst))
lst.append(100)
print("list after:", sys.getsizeof(lst))
`),
          "A tuple stores its 100 pointers inline with zero spare slots, so it is smaller. When `lst` grows past its current capacity, CPython over-allocates several extra pointer slots (8 bytes each on 64-bit) at once, causing `sys.getsizeof(lst)` to jump by more than 8 bytes."
        ]
      ),
      ex(2, "Extend the graph size estimator for dicts", "Medium",
        "The `batch_bytes()` function in this lesson only descends into `list` and `tuple`. Modify it so it also traverses **both keys and values** of `dict` objects without double-counting shared objects or crashing on self-referential cycles.",
        "Check `isinstance(value, dict)` and extend `pending` with both `value.keys()` and `value.values()` — while still relying on `seen` (`id(value)`) to break cycles.",
        [
          py("dict_bytes.py", `
import sys
from collections import deque

def graph_bytes(root: object) -> int:
    pending: deque[object] = deque([root])
    seen: set[int] = set()
    total = 0
    while pending:
        value = pending.pop()
        obj_id = id(value)
        if obj_id in seen:
            continue
        seen.add(obj_id)
        total += sys.getsizeof(value)
        if isinstance(value, (list, tuple, set, frozenset)):
            pending.extend(value)
        elif isinstance(value, dict):
            pending.extend(value.keys())
            pending.extend(value.values())
    return total

d: dict[str, object] = {"a": bytes(512)}
d["self"] = d
print("shallow:", sys.getsizeof(d), "graph:", graph_bytes(d))
`),
          "Because `seen` records `id(value)` before pushing children, `d[\"self\"] = d` is visited once and never loops infinitely."
        ]
      ),
      ex(3, "Spot the arena pinning problem", "Challenging",
        "Imagine a service creates 100,000 tiny 64-byte objects during a traffic spike, filling many 1 MiB `pymalloc` arenas. After the spike, it deletes **99%** of them, keeping 1% alive at random positions. Why might process memory barely drop even though almost every object was freed?",
        "Check the hierarchy in the `pymalloc` table: **block -> pool -> arena**. What must happen before an arena can be returned?",
        [
          "On a standard 64-bit GIL build, a 64-byte request fits inside a **block** belonging to a **pool** carved from a **1 MiB arena**. An arena can only be released back to the OS when **every pool inside it is completely empty**. If the surviving 1% of objects happen to be scattered across most of the arenas, each arena still has at least one live block, pinning the entire 1 MiB arena in memory."
        ]
      )
    ],[
      quiz(
        mcq("Two lists both contain 4,096 `(int, bytes)` tuples and report `sys.getsizeof(batch) == 33048`, yet one graph uses 378 KB and the other uses 4.7 MB. What explains the gap?",
          ["`sys.getsizeof()` returns a cached estimate for lists longer than 1,000 items.",
           "One list holds references to one shared `bytes` object; the other owns 4,096 distinct `bytes` objects.",
           "Tuples automatically compress identical byte strings when stored inside lists.",
           "CPython moves lists over 1,000 items out of `pymalloc` into disk swap."],
          1,
          "`sys.getsizeof()` on a list reports only the shallow size of the list header and its pointer array. Sharing vs. duplicating the `bytes` payloads accounts for the ~4.3 MB difference."),
        mcq("In a standard 64-bit CPython 3.13 GIL build, where does a single 1,024-byte `bytes` allocation go?",
          ["Into a `pymalloc` pool for 1 KiB blocks.",
           "Directly into the parent tuple's inline storage.",
           "It exceeds the 512-byte small-object cutoff, so it falls through to the underlying raw allocator.",
           "Into an immortal arena shared across all threads."],
          2,
          "`pymalloc`'s small-request cutoff is **512 bytes**. Each individual request above that limit bypasses `pymalloc` pools and goes to the underlying raw allocator."),
        mcq("Why does CPython wrap every value in a `PyObject` header containing `ob_refcnt` and `ob_type`?",
          ["So the runtime can inspect any object's type slots and ownership count uniformly.",
           "To guarantee that all objects are the same byte size in memory.",
           "To store each object's variable name inside the object itself.",
           "To prevent tuples from holding references to mutable objects."],
          0,
          "A uniform header lets CPython dispatch operations (`tp_call`, `tp_dealloc`, etc.) and track ownership on arbitrary values without knowing their concrete type ahead of time."),
        mcq("Which statement accurately describes `pymalloc` vs. free-threaded CPython 3.13?",
          ["Free-threaded 3.13 increases the `pymalloc` arena size from 1 MiB to 64 MiB.",
           "Both builds require `PyMem_Malloc` memory to be freed with `PyObject_Free`.",
           "Conventional builds shrink `PyObject` to 8 bytes by removing `ob_type`.",
           "Free-threaded 3.13 uses `mimalloc` for Python objects and enforces stricter allocation-domain rules."],
          3,
          "Free-threaded 3.13 switches object allocation from `pymalloc` to `mimalloc`, and in all builds every allocation must be paired with the matching deallocator family.")
      )
    ]),

    // 3. Stack and heap
    lesson([
      "Picture a **call stack** as a neat stack of sticky notes representing your active function calls. Each note tracks where to return when the function finishes, intermediate calculation values, and local variable names. **Crucial twist:** those local variables usually do *not* hold large data directly — they hold **references** (addresses) pointing to objects sitting on the **heap**. Returning a huge list or `bytes` object just hands back the address; it does **not** copy the payload.",
      "Now remember the catch: **an inactive computation can still pin memory alive.** A paused generator, a waiting coroutine, or a captured exception traceback keeps its frame's local references intact long after the request moved on.",
      glossary(
        ["call stack / frame", "Active execution state for one function call: instruction pointer, locals, cells/free variables, and operand evaluation stack."],
        ["heap", "The memory region storing actual Python objects (`int`, `str`, `list`, `bytes`, etc.), referenced by pointers stored in frames and containers."],
        ["interning", "Reusing a single canonical `str` object for equal text values (for example via `sys.intern()`), while references stay alive."],
        ["memoryview", "A zero-copy window onto a buffer-supporting object (like `bytes` or `bytearray`). Even a tiny slice keeps the entire underlying buffer alive."]
      )
    ],[
      h("Where frames live in modern CPython"),
      "Modern CPython normally places ordinary interpreter frames (`_PyInterpreterFrame`) on a **per-thread data stack**, separate from the native C call stack. Each frame stores instruction state plus a `locals-plus` array containing fast locals, closure cells, free variables, and evaluation-stack slots. Since Python 3.11, most Python-to-Python calls avoid recursively calling the C evaluator function.",
      "A Python-visible `PyFrameObject` is created on demand when you inspect or trace frames. Generators and coroutines carry their own resumable frame state on the heap. Note a key 3.13 detail: in optimized scopes, `frame.f_locals` is a **write-through proxy**, whereas calling `locals()` returns a fresh snapshot dictionary.",
      table(["Code metadata","Interpretation"],
        ["`co_varnames`","Names of local slots, starting with parameters. Values live in each individual invocation."],
        ["`co_cellvars` / `co_freevars`","Names captured here by nested functions (`co_cellvars`) and names captured from enclosing functions (`co_freevars`)."],
        ["`co_stacksize`","Compiler estimate of required operand-stack depth, measured in **slots**, not bytes."],
        ["`co_consts`","Shared constants and nested code objects. Constant reuse can produce surprising `is` identity results."]),
      h("Small-integer caching and string interning"),
      "CPython normally shares integer objects from **-5 through 256** and automatically interns selected identifier-like strings. You can also call `sys.intern()` explicitly to canonicalize equal strings while references survive. Never rely on these optimizations to compare values with `is` — they are internal implementation details, and interning only pays off for bounded vocabularies backed by measurement."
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
      h("Step-by-step walkthrough"),
      steps(
        "**Inspecting local slots**: `decode_packet.__code__.co_varnames` prints `('packet', 'header')` — the function's parameter and local variable live in fast local slots, pointing to `bytes` objects on the heap.",
        "**Triggering an error with a 2 MB input**: passing `bytes(2_000_000)` fails the `b\"EVT1\"` header check and raises `ValueError`. The exception's `__traceback__` attaches the live frame, which still holds `packet`.",
        "**Formatting safely**: `TracebackException.from_exception(error, capture_locals=False)` extracts only location metadata and formatted message strings — **not** references to the frame or `packet`.",
        "**Releasing the payload**: `diagnose()` returns a `tuple` of plain strings. Once `diagnose()` exits, nothing keeps the exception, frame, or 2 MB buffer alive. (For remote telemetry, still redact file paths, source lines, and sensitive messages as needed.)"
      )
    ],[
      h("Common mistakes and caveats"),
      list(
        "**Storing exception objects or `inspect.stack()` results globally**: An exception holds a traceback -> the traceback holds frames -> frames hold every local variable (like a 2 MB request payload). Disabling cyclic GC will *not* free a traceback sitting inside a global error queue.",
        "**Pinning huge buffers with tiny `memoryview` slices**: Regular `bytes` slicing copies into a new object. A `memoryview` slice avoids copying, which is great during transient processing — but caching a 32-byte `memoryview` pins the entire multi-megabyte backing exporter alive.",
        "**Using `is` for string or integer values**: Constant folding and interning can make `a is b` pass in unit tests while failing on live JSON or database strings. Always use `==` for values; reserve `is` for singletons (`None`) or private sentinels.",
        "**Blindly raising `sys.setrecursionlimit()`**: Ordinary Python calls share the per-thread data stack, but native C callbacks still consume the fixed OS C stack and can segfault if pushed too deep."
      )
    ],[
      takeaway(
        "Frames hold **references** in local slots; actual objects live on the **heap**. Returning a large object moves a reference, not a copy.",
        "Stored tracebacks, generators, coroutines, and `memoryview` slices can keep large heap objects alive unexpectedly.",
        "Format errors with `TracebackException(..., capture_locals=False)` before queuing them, and copy small long-lived fragments out of `memoryview`s."
      ),
      ask("A 32-byte token cached from each upload pins several megabytes. Which experiment isolates the cause?",
        "Compare storing `memoryview` slices against storing `bytes(view)` on the same inputs and cache size. Inspect the underlying exporter via `view.obj`. If retained memory drops dramatically with owned copies, keep `memoryview` for transient parsing and store owned `bytes` in the cache."),
      ask("Why does a string identity test pass in a unit test and fail on a live JSON request?",
        "In a unit test, the compiler may reuse identical literal strings inside `co_consts`. At runtime, a JSON decoder builds a **new** `str` object on the heap. Always compare protocol values with `==`, reserving `is` for `None` or private sentinel objects.")
    ],[
      ex(1, "Inspect code-object metadata", "Easy",
        [
          "Predict what `co_varnames` and `co_freevars` will contain for `inner`, then verify by running it in Python:",
          py("inspect_meta.py", `
def outer(prefix: str):
    tag = prefix.upper()
    def inner(name: str) -> str:
        return f"{tag}:{name}"
    return inner

fn = outer("svc")
print("varnames:", fn.__code__.co_varnames)
print("freevars:", fn.__code__.co_freevars)
`)
        ],
        "Parameters and local assignments go in `co_varnames`; variables read from an enclosing function go in `co_freevars`.",
        [
          "Output: `varnames: ('name',)` and `freevars: ('tag',)`. Meanwhile, `outer.__code__.co_cellvars` contains `('tag',)` because `outer` is the scope that provides the captured cell."
        ]
      ),
      ex(2, "Fix a memoryview retention bug", "Medium",
        [
          "This cache stores a 4-byte magic header from each 5 MB upload, yet caching 100 uploads consumes ~500 MB. Fix it without losing the fast zero-copy parsing:",
          py("cache_bug.py", `
cache: list[object] = []

def ingest(upload: bytes) -> None:
    view = memoryview(upload)
    header = view[:4]
    cache.append(header)
`)
        ],
        "Keep `view` for temporary inspection, but what should you store inside `cache` so `upload` can be freed?",
        [
          py("cache_fixed.py", `
cache: list[bytes] = []

def ingest(upload: bytes) -> None:
    view = memoryview(upload)
    header = view[:4]
    cache.append(bytes(header))  # owned 4-byte copy; upload can now be freed
`),
          "A 4-byte `memoryview` still points to `upload` via `header.obj`. Converting to `bytes(header)` copies just 4 bytes and releases the 5 MB buffer when `ingest()` returns."
        ]
      ),
      ex(3, "Design a leak-free error recorder", "Challenging",
        "Write a function `record_error(fn, payload)` that runs `fn(payload)`, catches any `ValueError`, appends a formatted summary (including traceback lines, without keeping local variables or the exception object alive) to a module-level list `errors`, and verify with a `weakref.ref` (on a custom wrapper object around `payload`) that `payload` is released as soon as `record_error` returns.",
        "Use `TracebackException.from_exception(err, capture_locals=False)` and store only `tuple(report.format())`.",
        [
          py("safe_errors.py", `
from traceback import TracebackException
import gc
import weakref

class Envelope:
    def __init__(self, data: bytes) -> None:
        self.data = data

errors: list[tuple[str, ...]] = []

def process(env: Envelope) -> None:
    if not env.data.startswith(b"OK"):
        raise ValueError("bad envelope")

def record_error(env: Envelope) -> None:
    try:
        process(env)
    except ValueError as err:
        report = TracebackException.from_exception(err, capture_locals=False)
        errors.append(tuple(report.format()))

def run_once() -> weakref.ReferenceType[Envelope]:
    env = Envelope(bytes(1_000_000))
    ref = weakref.ref(env)
    record_error(env)
    return ref

ref = run_once()
gc.collect()
assert ref() is None
assert len(errors) == 1
`),
          "Because `errors` stores plain formatted strings instead of the exception object or its traceback, the `Envelope` is freed immediately after `run_once()` exits."
        ]
      )
    ],[
      quiz(
        mcq("A service queues caught `Exception` objects in an in-memory retry list for logging later. Request memory climbs rapidly even after disabling cyclic GC. Why?",
          ["Formatted exception strings secretly copy the entire heap.",
           "Each exception holds a `__traceback__` referencing frames whose locals still pin request payloads.",
           "Python moves caught exceptions onto the C stack where GC cannot scan them.",
           "`co_stacksize` doubles every time an exception is raised."],
          1,
          "A traceback holds references to stack frames, and those frames hold strong references to local variables such as large request payloads. Disabling cyclic GC cannot free objects that are still strongly reachable from your queue."),
        mcq("In CPython 3.13, what is the difference between `frame.f_locals` and calling `locals()` inside an optimized function scope?",
          ["`f_locals` is always empty in Python 3.13.",
           "`locals()` returns a write-through proxy while `f_locals` raises `TypeError`.",
           "`f_locals` is a write-through proxy to the frame, while `locals()` returns a fresh snapshot dictionary.",
           "Both return the exact same immutable `frozendict`."],
          2,
          "PEP 667 in Python 3.13 defines `frame.f_locals` as a write-through proxy for optimized scopes, whereas `locals()` returns an independent snapshot dict."),
        mcq("Why does `co_stacksize` report a number like `4` for a function that handles a 10 MB `bytes` object?",
          ["It counts operand-stack **slots** (references), not the byte size of referenced heap objects.",
           "CPython automatically compresses `bytes` objects over 1 MB to 4 bytes on the stack.",
           "It measures the number of lines in the function divided by two.",
           "The stack shrinks dynamically during `LOAD_FAST`."],
          0,
          "`co_stacksize` is the compiler's estimate of maximum evaluation-stack depth in pointer slots. The 10 MB `bytes` object sits on the heap."),
        mcq("You cache `view[:16]` from a 50 MB `memoryview` in a dictionary. What happens to the 50 MB buffer after the request finishes?",
          ["Only the 16-byte slice is kept; the rest is trimmed by the allocator.",
           "`memoryview` slices are automatically converted to `bytes` inside dicts.",
           "`pymalloc` moves the 16 bytes into `co_consts`.",
           "The entire 50 MB exporter stays alive because the tiny `memoryview` holds a reference to it."],
          3,
          "A `memoryview` is a zero-copy view referencing its exporter (`view.obj`). Store `bytes(view[:16])` if you need a small, independent long-lived copy.")
      )
    ]),

    // 4. Reference counting
    lesson([
      "Think of a **strong reference** like a coat-check ticket that gives someone an ownership claim on an object. Assigning a variable (`y = x`) hands out another ticket for the **same** object; putting it inside a `list` or `dict` gives the container a ticket; `del x` tears up **only** `x`'s ticket. In conventional CPython, when the very last ticket for a normal, acyclic object is torn up, the object is usually destroyed right away.",
      "Still, treat **prompt destruction as a bonus optimization**, never as your resource-management contract. Files, locks, database transactions, and network sockets deserve an explicit release boundary (such as a `with` statement). Other Python runtimes and newer CPython builds can retire objects later.",
      glossary(
        ["strong reference", "An ownership claim that keeps an object alive until released."],
        ["weak reference", "A non-owning pointer (`weakref.ref`) that lets you inspect an object without keeping it alive — returns `None` once the object is gone."],
        ["immortal object (PEP 683)", "A long-lived object (such as `None` or small constants) marked so normal reference-count increments and decrements are skipped."],
        ["borrowed reference", "In the C API, a raw pointer obtained without incrementing the refcount — unsafe to retain if another owner might delete it."]
      )
    ],[
      h("How CPython tracks ownership under the hood"),
      "In the conventional GIL build, the C macros `Py_INCREF` and `Py_DECREF` adjust `ob_refcnt`. When the count drops to zero, CPython calls the type's deallocator (`tp_dealloc`). That deallocator can release child references and run **arbitrary Python callbacks** (such as `__del__` or weakref callbacks). That is why C code must leave containers in a consistent state *before* decrementing an old entry — `Py_CLEAR(slot)` helps by setting the slot to `NULL` before releasing the reference.",
      h("Why a raw reference count can surprise you"),
      table(["Mechanism","Why a count can mislead"],
        ["`sys.getrefcount(x)`","Passing `x` as an argument adds a temporary owner! Debuggers, REPL history (`_`), and tracing tools can add others."],
        ["Immortality · PEP 683","Selected long-lived objects bypass ordinary refcount updates. A huge count does **not** measure how many variables use it."],
        ["Biased counting · PEP 703","An owning thread updates a cheap local count; other threads adjust shared atomic state. Merging happens separately."],
        ["Deferred counting","Some stack-held references to eligible objects skip immediate updates; the collector accounts for live stacks at a safe point."]),
      "Keep these concepts distinct: **biased counting** changes *where* counts are updated; **deferred counting** skips selected updates; **immortality** opts objects out of normal lifetime accounting. None of these is a **weak reference**, which intentionally holds *zero* ownership."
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
      h("Step-by-step walkthrough"),
      steps(
        "**Enabling weak references on a slotted class**: `@dataclass(slots=True, weakref_slot=True)` adds the `__weakref__` slot so `weakref.ref(item)` works on `Chunk` instances.",
        "**Measuring a *delta*, not an absolute count**: `baseline` records `sys.getrefcount(item)` before inserting into `cache`. After `cache[\"latest\"] = item`, the difference prints **`1`** on a typical conventional build — ignoring temporary argument/debugger noise.",
        "**Dropping the local name**: `del item` removes the local variable binding, yet `probe() is cache[\"latest\"]` still passes because `cache` holds a strong reference.",
        "**Proving full release**: `cache.clear()` removes the last strong owner. After returning `probe` and running `gc.collect()`, `assert probe() is None` proves no stray owner kept the 1 MB `Chunk` alive. Try keeping a second reference in another dict to watch the assertion catch the leak!"
      )
    ],[
      h("Common mistakes and caveats"),
      list(
        "**Assuming `refcount == 1` means thread-exclusive access**: Borrowed references, debuggers, or deferred counting can hide active readers. Always protect shared mutable state with ownership discipline or a lock.",
        "**Holding borrowed references across mutations in C extensions**: Storing a borrowed pointer past the owner's lifetime risks a use-after-free crash. On concurrently mutable lists in Python 3.13, use `PyList_GetItemRef()` (returns a strong reference) instead of fetching a borrowed pointer and incrementing it later.",
        "**Running finalizers while an index is half-updated**: Replacing a dict/list slot can drop the old value's refcount to zero and invoke Python code immediately. Save the displaced object in a local variable, finish updating every index (and release locks), then let the local go out of scope."
      )
    ],[
      takeaway(
        "Assignment and container insertion add strong references; `del` deletes only a binding, not the object.",
        "Measure lifetime leaks with **`weakref.ref` probes** and refcount **deltas** — never assert exact `sys.getrefcount()` values.",
        "On Python 3.13, C extensions should use strong-reference APIs like `PyList_GetItemRef()` rather than borrowed pointers."
      ),
      ask("The count on None is enormous. Is a request leaking references?",
        "No — `None` can be **immortal** (PEP 683), so its refcount is intentionally pinned to a huge sentinel value. Track your *application* objects with `weakref.ref` probes and measure retained allocations across equal workloads instead."),
      ask("A cache replacement triggers a callback that sees a half-updated index. How could a simple assignment cause that?",
        "Dropping the displaced value's last reference can invoke its finalizer synchronously. Hold the displaced object in a local variable until *every* index is consistent, then release it outside any locks when possible. Test with a reentrant callback that reads the index.")
    ],[
      ex(1, "Track ownership with a weakref", "Easy",
        "Create a small class `Packet` (with `slots=True, weakref_slot=True`), create two strong references `a` and `b` to the same instance, and create a `weakref.ref` named `w`. Delete `a` and check `w() is None`, then delete `b` and check again.",
        "Remember: deleting one name removes only one ownership ticket.",
        [
          py("weak_check.py", `
from dataclasses import dataclass
import weakref

@dataclass(slots=True, weakref_slot=True)
class Packet:
    size: int

a = Packet(128)
b = a
w = weakref.ref(a)

del a
assert w() is b  # still alive because b owns a reference
del b
assert w() is None  # last owner dropped
`),
          "Once both `a` and `b` are deleted, the acyclic `Packet` reaches refcount 0 and is reclaimed immediately on conventional CPython."
        ]
      ),
      ex(2, "Write a leak-check helper using deltas", "Medium",
        "Write a test function `assert_no_extra_owner(obj, action)` that records `sys.getrefcount(obj)` before and after calling `action(obj)`, and raises `AssertionError` if `action` left an extra strong reference behind (e.g., appended it to a hidden list).",
        "Compute `delta = sys.getrefcount(obj) - before` after `action(obj)` returns. Notice `sys.getrefcount` adds its own temporary reference symmetrically on both calls!",
        [
          py("delta_check.py", `
import sys
from collections.abc import Callable

def assert_no_extra_owner(obj: object, action: Callable[[object], None]) -> None:
    before = sys.getrefcount(obj)
    action(obj)
    after = sys.getrefcount(obj)
    assert after == before, f"leaked {after - before} reference(s)"

stash: list[object] = []
x = object()
assert_no_extra_owner(x, lambda o: None)  # passes
try:
    assert_no_extra_owner(x, stash.append)  # fails!
except AssertionError as exc:
    print("Caught:", exc)
`),
          "Measuring `after - before` cancels out the temporary argument reference created by `sys.getrefcount` itself."
        ]
      ),
      ex(3, "Make cache replacement reentrancy-safe", "Challenging",
        [
          "When `cache.put(\"k\", new_val)` replaces an entry whose destructor reads `cache.stats()`, a naive update can expose inconsistent state between `self._data` and `self._count`. Fix `put()` so `self._data` and `self._count` are always consistent before the old value is released:",
          py("reentrant_cache.py", `
class Cache:
    def __init__(self) -> None:
        self._data: dict[str, object] = {}
        self._replacements = 0

    def put(self, key: str, value: object) -> None:
        if key in self._data:
            self._data[key] = value  # triggers old value's __del__ RIGHT HERE!
            self._replacements += 1  # too late if __del__ reads stats()
        else:
            self._data[key] = value
`)
        ],
        "Capture the displaced object in a local variable (`old`), update both `_data` and `_replacements`, and only then drop `old`.",
        [
          py("reentrant_cache_fixed.py", `
class Cache:
    def __init__(self) -> None:
        self._data: dict[str, object] = {}
        self._replacements = 0

    def put(self, key: str, value: object) -> None:
        old = self._data.get(key)
        self._data[key] = value  # old is still alive in local variable!
        if old is not None:
            self._replacements += 1
        del old  # state is now consistent before any __del__ runs
`),
          "Because the local variable `old` holds a strong reference while `_data` and `_replacements` are updated, any callback triggered by `del old` observes a completely consistent cache."
        ]
      )
    ],[
      quiz(
        mcq("Why does `sys.getrefcount(x)` return `2` right after `x = object()` in a normal script?",
          ["Every new object automatically starts with a backup reference in `gc`.",
           "One reference is `x`, and the second is the temporary parameter reference inside `sys.getrefcount`.",
           "CPython doubles reference counts for objects smaller than 512 bytes.",
           "Object headers reserve one bit for immortality."],
          1,
          "Passing `x` to `sys.getrefcount(x)` creates a temporary strong reference for the call frame, adding 1 to the count during the call."),
        mcq("A production dashboard shows `sys.getrefcount(None)` is a huge constant number. What should you conclude?",
          ["A request handler is leaking references to `None`.",
           "The garbage collector is stuck in generation 2.",
           "`None` can be an immortal object (PEP 683), so its count does not reflect application demand.",
           "Every `return` statement permanently leaks one reference to `None`."],
          2,
          "Under PEP 683, immortal objects like `None` bypass normal refcount accounting and display a large sentinel value."),
        mcq("In Python 3.13, why should a C extension prefer `PyList_GetItemRef()` over a borrowed-reference lookup when reading a shared list?",
          ["Borrowed pointers cannot be incremented if another thread concurrently removes the item first.",
           "`PyList_GetItemRef()` automatically locks the entire interpreter forever.",
           "Borrowed references always convert list items into tuples.",
           "`PyList_GetItemRef()` disables reference counting for the returned item."],
          0,
          "If another thread deletes the element before the reader increments a borrowed pointer, the reader can touch freed memory. `PyList_GetItemRef()` safely returns a strong reference."),
        mcq("Which statement accurately distinguishes **weak references** from **biased/deferred reference counting**?",
          ["Weak references skip refcount updates to make local loops faster.",
           "Biased counting automatically sets references to `None` when memory is low.",
           "Deferred counting prevents cyclic garbage collection from ever running.",
           "Weak references hold zero ownership and return `None` after collection; biased and deferred counting still keep objects strongly alive."],
          3,
          "Biased and deferred counting are optimizations for *strong* references. Weak references intentionally do not own their referent.")
      )
    ]),

    // 5. Garbage collection
    lesson([
      "Reference counting handles 99% of cleanup instantly, **except for reference cycles**. Picture two friends holding onto each other's jackets after everyone else has left the room: each still has 1 hand holding their jacket, so neither count reaches 0 — even though nobody outside the pair can reach them! CPython's **cyclic garbage collector (GC)** solves this by asking a different question: *which candidate containers still have support from **outside** the candidate set?*",
      "Just as important: a **reachable cycle** is completely normal live data. If a cache, callback registry, or pending task still points to that cycle, running `gc.collect()` a thousand times will never free it — collecting more often cannot fix an ownership bug.",
      glossary(
        ["reference cycle", "A loop of strong references (e.g., `a -> b -> a` or `node.self = node`) that keeps refcounts >= 1 even when unreachable."],
        ["generation (0, 1, 2)", "Buckets used by conventional CPython's generational GC. Most objects die young, so generation 0 is scanned most often."],
        ["resurrection", "When a finalizer (`__del__`) stores a new external reference to an object during collection, rescuing it from destruction."],
        ["WeakSet / WeakKeyDictionary", "Containers that hold weak references to their members so registry membership does not keep objects alive."]
      )
    ],[
      h("How the cyclic collector finds isolated cycles"),
      "In conventional CPython 3.13, tracked container objects carry a `PyGC_Head` right before their `PyObject` header for GC linked-list pointers and temporary scratch counts. Simple atomic values like `int` or `bytes` cannot contain references, so they are **not** tracked at all (and some tuples/dicts become untracked when their contents are all atomic).",
      steps(
        "**Copy refcounts**: for all objects in the candidate generation, copy each object's `ob_refcnt` into a temporary GC count.",
        "**Subtract internal edges**: walk each candidate's outgoing Python references via `tp_traverse`, subtracting 1 from the target's temporary count for every edge *inside* the candidate set.",
        "**Propagate external reachability**: any candidate whose remaining temporary count is still `> 0` must be referenced from *outside* the set. Mark it and everything reachable from it as **live**.",
        "**Break isolated cycles**: anything still unmarked is unreachable garbage. The collector clears internal links via `tp_clear`, dropping refcounts to 0 so normal deallocation frees the objects."
      ),
      h("Generational collections in conventional CPython 3.13"),
      table(["Conventional CPython 3.13","Collection scope"],
        ["`gc.collect(0)`","Young tracked objects. Survivors advance to generation 1."],
        ["`gc.collect(1)`","Young and middle generations. Survivors advance to generation 2."],
        ["`gc.collect(2)`","Full collection, including older candidates. Also clears several type free lists."]),
      "Automatic collection triggers when `allocations - deallocations` exceeds `threshold0`. Higher thresholds control how often older generations run (with an extra heuristic for long-lived objects). Inspect them with `gc.get_threshold()`, `gc.get_count()`, and `gc.get_stats()` — remembering that these counts are **object counts**, not bytes or latency guarantees. Note: **free-threaded Python 3.13** uses a **non-generational** cyclic collector; always recheck semantics on newer minors.",
      h("Finalization and resurrection"),
      "Under **PEP 442**, weak references to objects in an isolated cycle are cleared and their callbacks run, and finalizers like `__del__` execute *before* internal links are broken. Afterward, the collector re-checks isolation because a `__del__` method could **resurrect** an object by attaching it to a global. Never rely on the order in which `__del__` runs across objects in a cycle."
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
      h("Step-by-step walkthrough"),
      steps(
        "**Creating an isolated cycle**: `first` and `second` point at each other (`first.peer, second.peer = second, first`). When `connect()` returns, both local names disappear, leaving an unreachable cycle.",
        "**Registering without owning**: `registry` is a `weakref.WeakSet`, so adding `first` and `second` does *not* increase their strong refcounts. (In real code, a live subscription still needs a separate strong owner somewhere.)",
        "**Safe fallback cleanup**: `weakref.finalize(first, closed.append, first.name)` passes a detached method (`closed.append`) and string (`\"east\"`) — never a reference to `first` itself.",
        "**Verifying collection**: `gc.collect()` finds and breaks the cycle, empties `registry`, clears `probe()`, and triggers `closed.append(\"east\")`. Try replacing `WeakSet` with a regular `set` to watch the cycle stay permanently pinned!"
      ),
      {lab:"memory"}
    ],[
      h("Common mistakes and caveats"),
      list(
        "**Pinning objects inside `weakref.finalize` callbacks**: Writing `weakref.finalize(obj, obj.close)` passes a **bound method** that holds a strong reference to `obj` — preventing `obj` from ever being collected! Pass a standalone function and detached resource state instead, and use context managers for normal cleanup.",
        "**Leaving `gc.DEBUG_SAVEALL` enabled**: This debug flag dumps every collected unreachable object into `gc.garbage` so you can inspect it — which *manufactures* a memory leak if accidentally left on during load tests.",
        "**Running `gc.collect()` blindly in production**: Forced collections distort latency, allocator state, and promotion timing. Always run diagnostic experiments in an isolated process."
      )
    ],[
      takeaway(
        "Cyclic GC reclaims **isolated** reference cycles by subtracting internal edges and checking what still has external support.",
        "Use `WeakSet` / `WeakKeyDictionary` for non-owning registries, and never close over `obj` inside `weakref.finalize(obj, ...)`.",
        "If `gc.collect()` frees 0 objects during a leak, look for reachable owners (caches, task lists, tracebacks) or native allocations."
      ),
      ask("A full collection frees zero objects during a memory incident. What evidence would change your diagnosis?",
        "Check whether task registries, tracebacks, or caches still strongly reach the objects. Compare `tracemalloc` snapshots with process RSS. If traced Python memory is flat while private pages keep rising, investigate **native allocators or memory mappings** — a zero GC result alone proves very little."),
      ask("Should you disable cyclic GC to improve p99 latency?",
        "Not without hard evidence. First correlate GC start/stop events with actual tail spikes, then measure unreachable memory growth and peak RSS under realistic traffic. Prefer reducing allocation pressure or scheduling collections at idle boundaries — and always keep a rollback threshold for private memory and pause duration.")
    ],[
      ex(1, "Break a simple cycle manually vs. via GC", "Easy",
        "Use the **Interactive lab** above or write a short script creating two dicts `a` and `b` that reference each other (`a[\"peer\"] = b`, `b[\"peer\"] = a`). Keep a `weakref.ref` to a small wrapper object inside `a`, delete `a` and `b`, verify the wrapper survives until `gc.collect()` runs, and confirm it is `None` afterward.",
        "Remember: without a wrapper class with weakref support, plain `dict` objects do not support `weakref.ref` directly.",
        [
          py("cycle_demo.py", `
import gc
import weakref

class Node:
    def __init__(self) -> None:
        self.peer: Node | None = None

gc.disable()
try:
    a, b = Node(), Node()
    a.peer, b.peer = b, a
    ref = weakref.ref(a)
    del a, b
    assert ref() is not None  # cycle keeps refcounts at 1!
    gc.collect()
    assert ref() is None      # cyclic GC breaks and frees it
finally:
    gc.enable()
`),
          "Disabling automatic GC temporarily guarantees no background run interferes before the explicit `gc.collect()`."
        ]
      ),
      ex(2, "Spot the leak in weakref.finalize", "Medium",
        [
          "Why does this `finalize` call prevent `Resource` from ever being garbage collected, and how do you fix it?",
          py("bad_finalize.py", `
import gc
import weakref

class Resource:
    def __init__(self, label: str) -> None:
        self.label = label
        weakref.finalize(self, self.cleanup)

    def cleanup(self) -> None:
        print("closed", self.label)

r = Resource("db-1")
ref = weakref.ref(r)
del r
gc.collect()
assert ref() is not None  # leaked!
`)
        ],
        "What does the bound method `self.cleanup` secretly hold a strong reference to?",
        [
          "`self.cleanup` is a **bound method** whose `__self__` points strongly to `self`. Because `weakref.finalize` keeps the callback alive until `self` dies — and the callback keeps `self` alive — it creates an immortal pin! Fix it by passing a standalone function (or `@staticmethod`) plus only detached state like `label`:",
          py("good_finalize.py", `
import gc
import weakref

def _cleanup_label(label: str) -> None:
    print("closed", label)

class Resource:
    def __init__(self, label: str) -> None:
        self.label = label
        weakref.finalize(self, _cleanup_label, label)

r = Resource("db-1")
ref = weakref.ref(r)
del r
gc.collect()
assert ref() is None
`)
        ]
      ),
      ex(3, "Trace survivor promotion across generations", "Challenging",
        "Using `gc.disable()`, `gc.collect(0)`, and `gc.collect(1)`, reproduce the scenario from the Interactive lab: create an unreachable cycle `a <-> b` *after* forcing both into generation 1 via `gc.collect(0)`, then prove that calling `gc.collect(0)` again does **not** reclaim it, while `gc.collect(1)` **does**.",
        "Store a `weakref.ref(a)` while `a` and `b` are still reachable, call `gc.collect(0)` to promote them to generation 1, then delete `a` and `b` and test `gc.collect(0)` vs `gc.collect(1)`.",
        [
          py("gen_probe.py", `
import gc
import weakref

class Node:
    def __init__(self) -> None:
        self.peer: Node | None = None

gc.disable()
try:
    gc.collect()  # start clean
    a, b = Node(), Node()
    a.peer, b.peer = b, a
    probe = weakref.ref(a)

    gc.collect(0)  # both survive and promote to generation 1
    del a, b       # now unreachable, sitting in gen 1

    gc.collect(0)
    assert probe() is not None, "gen-0 scan skips gen-1 objects"

    gc.collect(1)
    assert probe() is None, "gen-1 scan collects the cycle"
finally:
    gc.enable()
`),
          "This demonstrates why older unreachable cycles wait until generation 1 or 2 runs — and why `gc.collect(0)` alone cannot clear promoted garbage."
        ]
      )
    ],[
      quiz(
        mcq("During cyclic collection, how does CPython tell the difference between a *live* cycle and an *isolated* garbage cycle?",
          ["It deletes any object that points to itself, regardless of external owners.",
           "It subtracts internal edges inside the candidate set and checks which objects still have positive external support.",
           "It checks whether the objects were created inside a `def` or a `class` block.",
           "It waits until `sys.getrefcount()` drops below zero."],
          1,
          "By discounting internal edges (`tp_traverse`), any remaining positive count proves an external reference exists. Everything reachable from external owners stays alive; the rest is isolated garbage."),
        mcq("Why does `weakref.finalize(obj, obj.close)` stop `obj` from ever being reclaimed?",
          ["`weakref.finalize` forces `gc.DEBUG_SAVEALL` on for that object.",
           "`close()` automatically registers `obj` in `sys.modules`.",
           "The bound method `obj.close` holds a strong reference to `obj`, keeping it alive forever.",
           "Finalizers only run when `gc.collect(0)` is called twice."],
          2,
          "Bound methods retain `__self__` strongly. Always pass a standalone function (or staticmethod) and detached data to `weakref.finalize`."),
        mcq("In a production leak where `gc.collect(2)` frees 0 objects, which conclusion is **best** supported?",
          ["The leak cannot be in Python because GC freed nothing.",
           "There are zero reference cycles anywhere in the process.",
           "Enabling `gc.DEBUG_SAVEALL` will release the stuck memory.",
           "The memory may be strongly reachable (caches/tracebacks/registries) or allocated natively outside Python's GC."],
          3,
          "GC can only reclaim *isolated* Python container cycles. Strongly reachable graphs and native allocations are untouched by `gc.collect(2)`."),
        mcq("Which objects are **not** tracked by conventional CPython's cyclic GC?",
          ["Atomic immutable values like `int` and `bytes` that cannot reference other objects.",
           "User-defined class instances with `__dict__`.",
           "Lists containing nested lists.",
           "Self-referential dictionaries."],
          0,
          "Values that cannot hold references to other Python objects can never participate in a reference cycle, so CPython skips tracking overhead for them.")
      )
    ]),

    // 6. Global interpreter lock
    lesson([
      "In the **conventional** CPython build, the **Global Interpreter Lock (GIL)** is like a single microphone in a conference room with multiple speakers. Only one attached thread can hold the microphone and execute Python bytecode at any instant. That simplifies CPython's internal bookkeeping — **but it does not make your application logic automatically thread-safe**. If two threads take turns reading a balance, checking it, and updating it, the room can still double-spend.",
      "To reason clearly about concurrency, separate **three different bottlenecks**: (1) **waiting on I/O** (network, disk, `sleep`), (2) **executing Python bytecode**, and (3) **running native C code**. Threads happily overlap I/O waits. Native libraries can run in true parallel *if* they release the GIL. Adding more Python threads to a saturated pure-Python loop mostly adds switching overhead.",
      glossary(
        ["GIL (Global Interpreter Lock)", "A mutex in conventional CPython that lets only one attached thread execute Python bytecode in a given interpreter at a time."],
        ["switch interval", "The cooperative wait threshold (`sys.getswitchinterval()`, default 5 ms) after which a waiting thread asks the active thread to release the GIL."],
        ["detach / release the GIL", "Temporarily dropping the GIL around blocking I/O or heavy C math (`Py_BEGIN_ALLOW_THREADS` / `Py_END_ALLOW_THREADS`) so other Python threads can run."],
        ["compound invariant", "A multi-step rule (like check-then-update) that can break if another thread runs between the steps — requires your own lock or transaction."]
      )
    ],[
      h("How GIL switching actually works"),
      "A competing thread does **not** forcibly yank the GIL mid-instruction. After waiting for `sys.getswitchinterval()`, it sets a drop request. The running thread checks for that request at interpreter **checkpoints** (selected calls and backward loop branches). Therefore, the switch interval is *not* a hard time slice: a single slow native C call that forgets to release the GIL can stall every other Python thread far longer than 5 ms.",
      "Well-behaved blocking operations (like socket reads or `time.sleep`) detach the thread state while waiting so other threads keep moving. In C extensions, `Py_BEGIN_ALLOW_THREADS` and `Py_END_ALLOW_THREADS` wrap code that touches **no** ordinary Python objects; the extension must re-attach before calling back into Python.",
      table(["Dominant cost","Starting design","Measure before increasing concurrency"],
        ["Network wait","Threads for blocking clients, or async I/O for many sockets","Queue wait, connection limits, timeout rate"],
        ["Python CPU","Processes (`multiprocessing`), or a validated free-threaded build","Serialization cost, working set, CPU utilization"],
        ["Native numeric kernel","Threads *if* the kernel releases the GIL","Native worker count and memory bandwidth"])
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
      h("Step-by-step walkthrough"),
      steps(
        "**Inspecting the runtime state**: `sys._is_gil_enabled()` reports whether the GIL is active right now, and `sys.getswitchinterval()` shows the cooperative handoff threshold (commonly `0.005` seconds).",
        "**Comparing *wall* time vs *CPU* time**: `perf_counter()` measures elapsed real-world time; `process_time()` sums CPU time across threads in the process.",
        "**I/O-bound (`wait_for_peer`)**: `sleep(0.015)` releases the GIL, so 4 threads run waits concurrently — wall time drops sharply (roughly ~4x faster) while CPU time stays near zero.",
        "**CPU-bound (`scan`)**: pure Python loops contend for the single GIL, so 4 threads rarely beat 1 thread on a conventional build — and total CPU time often *rises* due to context-switching overhead. (Note: `trial()` includes pool startup; reuse warm pools when planning real capacity.)"
      )
    ],[
      h("Common mistakes and caveats"),
      list(
        "**Lowering `sys.setswitchinterval()` as a silver bullet**: Shorter intervals can improve responsiveness at the cost of extra handoff overhead, and still **cannot** interrupt an uncooperative C extension holding the GIL. Profile thread stacks before tuning it.",
        "**Assuming a single line of Python is atomic**: One visible expression can invoke `__hash__`, `__eq__`, or a descriptor — running arbitrary Python code mid-statement and dropping the GIL. Always guard check-then-update invariants with a lock or transaction.",
        "**Misreading >100% CPU graphs on GIL builds**: Seeing 700% CPU does *not* prove the GIL is broken. Native libraries (image decoders, BLAS, compression) release the GIL and often spawn their own C thread pools."
      )
    ],[
      takeaway(
        "The GIL serializes **Python bytecode execution** — I/O waits and GIL-releasing C extensions still run concurrently.",
        "Always measure **wall time** and **CPU time** separately to distinguish waiting from CPU saturation.",
        "The GIL never protects multi-step application invariants — use explicit locks or atomic storage transactions."
      ),
      ask("A threaded image service uses 700% CPU on a GIL build. Is the graph wrong?",
        "Usually not! Native image decoders release the GIL and libraries often spawn their own internal worker threads. Compare Python and native stack samples, check if your dashboard sums across processes, and cap nested thread pools under fixed CPU quotas."),
      ask("One compression request stalls a heartbeat thread for two seconds. What would you test first?",
        "Check whether that specific codec releases the GIL for that call and input size. Compare heartbeat delay with running the codec inside a separate process. If the C extension holds the GIL, isolate it in a worker process or switch to a GIL-releasing implementation.")
    ],[
      ex(1, "Choose the right concurrency model", "Easy",
        [
          "Match each workload to the best starting concurrency design on a **conventional GIL build**:",
          steps(
            "Fetching 50 HTTP URLs with a blocking client",
            "Hashing 1,000,000 passwords with a pure-Python function",
            "Running NumPy matrix multiplications that release the GIL"
          )
        ],
        "Ask: is the thread waiting on I/O, running Python bytecode, or inside a GIL-releasing native kernel?",
        [
          "1. **Threads (or async I/O)**: network waits release the GIL, so threads overlap cleanly.",
          "2. **Processes** (`ProcessPoolExecutor`, or a validated free-threaded build): pure Python CPU work cannot parallelize across GIL threads.",
          "3. **Threads**: when the native kernel releases the GIL, threads share memory cleanly and run on multiple cores."
        ]
      ),
      ex(2, "Prove check-then-update isn't GIL-safe", "Medium",
        "Write a short threaded script where 4 threads each increment a shared `counter` 1,000 times using a deliberately split read/sleep/write (`tmp = counter; sleep(0); counter = tmp + 1`). Assert or print the final value to prove the GIL does **not** protect compound updates, then fix it with `threading.Lock`.",
        "`time.sleep(0)` immediately releases the GIL right between reading and writing `counter`.",
        [
          py("gil_race.py", `
import threading
import time

def run(use_lock: bool) -> int:
    counter = 0
    lock = threading.Lock()

    def worker() -> None:
        nonlocal counter
        for _ in range(1000):
            if use_lock:
                with lock:
                    tmp = counter
                    time.sleep(0)
                    counter = tmp + 1
            else:
                tmp = counter
                time.sleep(0)
                counter = tmp + 1

    threads = [threading.Thread(target=worker) for _ in range(4)]
    for t in threads: t.start()
    for t in threads: t.join()
    return counter

print("unlocked:", run(False))  # typically far less than 4000
print("locked:  ", run(True))   # always 4000
`),
          "Even though every single bytecode step runs under the GIL, another thread sneaks in between read and write whenever the GIL is released."
        ]
      ),
      ex(3, "Diagnose wall time vs. CPU time", "Challenging",
        "Extend the idea in `capacity_probe.py`: suppose a job spends 20 ms waiting on `sleep(0.02)` and 10 ms doing pure-Python CPU work. On a 4-core machine with a GIL build, estimate the minimum total wall time for **8 jobs** run with `workers=1` vs. `workers=8`, and verify with a quick timing script.",
        "With 8 threads, all eight 20 ms waits overlap, while the eight 10 ms CPU segments must still run one at a time.",
        [
          "With **`workers=1`**: `8 * (20 ms + 10 ms) = ~240 ms` wall time, `~80 ms` CPU time.",
          "With **`workers=8`**: all eight 20 ms waits overlap (20 ms), while the eight 10 ms CPU bursts serialize under the GIL (80 ms) -> minimum **`~100 ms` wall time**, `~80 ms` CPU time (plus overhead).",
          "This shows why mixed I/O + CPU workloads still benefit from threads up to the point where serialized CPU time becomes the bottleneck."
        ]
      )
    ],[
      quiz(
        mcq("In `capacity_probe.py`, why does running `wait_for_peer` with 4 threads speed up **wall time** while `scan` does not?",
          ["`sleep()` releases the GIL so waits overlap; `scan` runs pure-Python bytecode that serializes on the GIL.",
           "`ThreadPoolExecutor` automatically routes `scan` onto a single process.",
           "`perf_counter()` ignores work done inside generator expressions.",
           "The GIL only applies to functions that return integers."],
          0,
          "Blocking calls like `sleep()` detach from the GIL, letting threads wait in parallel. Pure-Python loops hold the GIL and serialize on one core."),
        mcq("A C extension runs for 2 seconds without releasing the GIL, while `sys.getswitchinterval()` is 5 ms. What happens to other Python threads?",
          ["CPython forcibly preempts the C function every 5 ms.",
           "They wait until the C extension releases the GIL or returns.",
           "CPython automatically spawns a second GIL for the other threads.",
           "They raise `TimeoutError` after 5 ms."],
          1,
          "GIL switching is cooperative at interpreter checkpoints. An uncooperative C call holding the GIL stalls all other Python threads in that interpreter."),
        mcq("Which statement is **false** about `sys.getswitchinterval()`?",
          ["It defaults to a cooperative threshold in seconds (commonly 5 ms).",
           "Waiting threads request a GIL drop after that interval.",
           "It guarantees the OS will switch Python threads strictly at every bytecode boundary.",
           "Setting it too low can increase handoff overhead without speeding up C extensions."],
          2,
          "The switch interval is a cooperative request threshold checked at interpreter checkpoints, not a hard preemption quantum."),
        mcq("Why does `if key not in cache: cache[key] = compute()` still need synchronization under the GIL?",
          ["Because `dict` objects are never thread-safe even for single lookups.",
           "Because `compute()` releases the GIL automatically on every call.",
           "Because `in` always runs on a background thread.",
           "Because checking and inserting are separate steps, and a thread switch can happen between them."],
          3,
          "A compound check-then-update can interleave across threads — even more easily if `compute()`, `__hash__`, or `__eq__` runs Python code.")
      )
    ]),

    // 7. Free-threaded Python
    lesson([
      "Free-threaded Python removes the conference room's single microphone — now **multiple threads can run Python bytecode at the exact same time on multiple CPU cores**. That unlocks real parallelism for Python CPU work, but it also puts **your own data ownership boundaries** under a spotlight. Think of a booking system: a `set` can safely protect its internal buckets from corrupting, yet two threads can *still* both check `len(seats) < 32`, see `31`, and sell the last seat twice! You decide which multi-step business invariant must be indivisible.",
      "In **CPython 3.13**, free threading is shipped as an **experimental separate build** (often `python3.13t`). Remember that **build capability** and **runtime GIL state** are two separate facts: a free-threaded executable can start with the GIL enabled — or automatically re-enable it when you import an extension module that does not declare free-threading support.",
      glossary(
        ["PEP 703", "The Python proposal making the GIL optional in CPython using biased refcounting, immortal objects, deferred refcounting, and per-object locking."],
        ["python3.13t", "Common Unix executable name for the experimental free-threaded CPython 3.13 build (packaging varies by platform)."],
        ["Py_GIL_DISABLED", "Build configuration flag (`sysconfig.get_config_var('Py_GIL_DISABLED')`) telling you whether the interpreter was *compiled* without requiring the GIL."],
        ["Py_MOD_GIL_NOT_USED", "A declaration made by audited C extensions signaling they are safe to import without re-enabling the GIL."]
      )
    ],[
      h("What replaces the GIL inside CPython 3.13t"),
      "PEP 703 combines several coordinated techniques so CPython stays fast and safe without a global lock:",
      list(
        "**Biased & deferred reference counting + immortality**: avoids a global cache-line bottleneck on hot objects.",
        "**`mimalloc` allocator**: replaces `pymalloc` in free-threaded 3.13 for scalable concurrent allocation.",
        "**Stop-the-world GC pauses**: the cyclic collector can briefly pause threads to safely scan live stacks and objects.",
        "**Per-object locks**: protect the *internal structure* of `list`, `dict`, and `set` (some reads proceed optimistically) — **not** arbitrary multi-step sequences. Always lock shared iteration or publish an immutable snapshot, and keep user callbacks/network I/O outside locks."
      ),
      h("How to check build capability vs. active GIL state"),
      table(["Deployment signal","What it establishes"],
        ["`python3.13t`","Common Unix executable name for the optional build. Packaging differs by platform."],
        ["`sysconfig.get_config_var('Py_GIL_DISABLED')`","**Build capability** — was this binary compiled for free threading?"],
        ["`sys._is_gil_enabled()`","**Actual runtime state** right now. Probe *after* production imports!"],
        ["`-X gil=1` or `PYTHON_GIL=1`","Runs the `t` build with the GIL turned back on for clean A/B comparisons."]),
      h("What C extensions must do"),
      "An audited multi-phase C extension declares `Py_mod_gil` with `Py_MOD_GIL_NOT_USED` (single-phase modules use `PyUnstable_Module_SetGIL`). That declaration is a **promise**, not magic thread safety: extension authors must audit global caches, borrowed references, direct struct access, and `PyDict_Next` iteration, switch to strong-reference APIs and critical sections, and publish wheels built for the `t` ABI."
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
      h("Step-by-step walkthrough"),
      steps(
        "**Checking both flags**: prints whether the binary supports free threading (`Py_GIL_DISABLED`) and whether the GIL is currently active (`sys._is_gil_enabled()`).",
        "**Protecting the entire business invariant**: `with self._lock:` wraps **all three steps** together — (1) duplicate check, (2) capacity check, and (3) insertion. Even when `self._ids` is internally locked by CPython 3.13t, omitting `self._lock` would let two threads both pass `len(self._ids) >= self.capacity` and oversell!",
        "**Idempotent retry behavior**: checking `request_id in self._ids` *before* checking capacity lets a retried winner still return `True` even once the ledger is full.",
        "**Single-process scope**: this `Lock` coordinates threads inside *one* process only (no durability or cross-worker coordination)."
      ),
      {code:"python3.13 reservations.py\npython3.13t -X gil=1 reservations.py\npython3.13t -X gil=0 reservations.py",lang:"bash",caption:"Comparison matrix · requires both interpreters and compatible dependencies"}
    ],[
      h("Common mistakes and caveats"),
      list(
        "**Forcing `-X gil=0` on unsupported C extensions**: Python re-enables the GIL on import to protect *you* from memory corruption in un-audited binaries. Forcing it off silences that safety net — audit and isolate dependencies first, and check `sys._is_gil_enabled()` after lazy imports too.",
        "**Trading the GIL for one giant hot lock**: Putting a single lock around every operation erases multi-core scaling. Partition independent resources (e.g., one lock per inventory SKU) when quotas are independent — remembering that a single global quota across shards requires an explicit coordination protocol.",
        "**Testing throughput without testing invariants**: Always stress-test correctness under contention and compare single-thread overhead, multi-thread throughput, tail latency, and RSS."
      )
    ],[
      takeaway(
        "Build capability (`Py_GIL_DISABLED`) and live state (`sys._is_gil_enabled()`) are independent — check **after** all imports.",
        "Per-object container locks protect container *internals*, not multi-step check-then-update business logic.",
        "Never force `-X gil=0` over un-audited C extensions; benchmark single-thread overhead, scaling, tail latency, and RSS together."
      ),
      ask("A new metrics library silently flattens scaling. How do you distinguish GIL fallback from lock contention?",
        "Log `Py_GIL_DISABLED` and `sys._is_gil_enabled()` both **before and after** importing the library, and inspect warnings and wheel ABI tags. If the GIL stayed **off**, profile lock wait time and exporter overhead against a no-export baseline — never force unsupported native code into concurrent execution."),
      ask("Will the reservation lock prevent overselling across eight web workers?",
        "No! Each worker *process* owns its own independent `Reservations` object and `Lock`. Move the invariant into a shared transactional store using an idempotency key and a conditional capacity update inside the same transaction, and test retries after commit but before acknowledgement.")
    ],[
      ex(1, "Distinguish build flag from runtime flag", "Easy",
        "You launch `python3.13t -X gil=1` and import a pure-Python module. What do `bool(sysconfig.get_config_var('Py_GIL_DISABLED'))` and `sys._is_gil_enabled()` return? Explain why they differ.",
        "One asks *how Python was compiled*; the other asks *what the GIL is doing right now*.",
        [
          "`bool(sysconfig.get_config_var('Py_GIL_DISABLED'))` returns **`True`** (the binary is a free-threaded build), while `sys._is_gil_enabled()` returns **`True`** (the GIL is currently active because `-X gil=1` turned it on)."
        ]
      ),
      ex(2, "Audit a free-threaded inventory counter", "Medium",
        [
          "In Python 3.13t, `dict` has internal per-object locking. Does that make this `deduct()` method safe under 8 concurrent threads? Fix it if not:",
          py("inventory.py", `
stock = {"widget": 10}

def deduct(sku: str, qty: int) -> bool:
    if stock[sku] >= qty:
        stock[sku] -= qty
        return True
    return False
`)
        ],
        "Think about the gap between reading `stock[sku] >= qty` and executing `stock[sku] -= qty`.",
        [
          "**No!** Even though each individual `dict` lookup and write is internally protected, two threads can both observe `stock[\"widget\"] == 10`, pass the check, and oversell. Protect the whole check-and-deduct with a `Lock` (or one lock per SKU for better parallelism):",
          py("inventory_fixed.py", `
from threading import Lock

stock = {"widget": 10}
locks = {"widget": Lock()}

def deduct(sku: str, qty: int) -> bool:
    with locks[sku]:
        if stock[sku] >= qty:
            stock[sku] -= qty
            return True
        return False
`)
        ]
      ),
      ex(3, "Design a GIL-audit startup probe", "Challenging",
        "Write a small function `check_runtime_gil(module_names)` that imports each module name in order using `importlib.import_module()`, records `sys._is_gil_enabled()` before and after each import, and reports the exact first module that caused the GIL to re-enable (if any).",
        "Track `was_enabled = sys._is_gil_enabled()` before the loop and compare after each `importlib.import_module(name)` call.",
        [
          py("gil_audit.py", `
import importlib
import sys
import sysconfig

def check_runtime_gil(module_names: list[str]) -> str | None:
    print("build supports free threading:", bool(sysconfig.get_config_var("Py_GIL_DISABLED")))
    was_enabled = sys._is_gil_enabled()
    for name in module_names:
        importlib.import_module(name)
        now_enabled = sys._is_gil_enabled()
        if not was_enabled and now_enabled:
            print(f"GIL re-enabled by importing: {name}")
            return name
        was_enabled = now_enabled
    return None
`),
          "Remember to run this probe against **lazy** imports as well as startup imports, since importing a legacy C extension inside a request handler can still flip the GIL back on."
        ]
      )
    ],[
      quiz(
        mcq("After launching `python3.13t -X gil=0`, importing `legacy_ext` causes `sys._is_gil_enabled()` to switch from `False` to `True`. Why?",
          ["`-X gil=0` only disables the GIL during module compilation.",
           "`legacy_ext` did not declare `Py_MOD_GIL_NOT_USED`, so CPython re-enabled the GIL for safety.",
           "Free-threaded Python automatically re-enables the GIL after 10 imports.",
           "`sys._is_gil_enabled()` returns `True` whenever `sysconfig` is imported."],
          1,
          "Importing a C extension that does not declare free-threading compatibility causes CPython 3.13t to re-enable the GIL to avoid unsynchronized C data races."),
        mcq("Why does `Reservations.reserve()` in the worked example still need `self._lock` on `python3.13t` even though `set` has internal locking?",
          ["`set` locking only works for strings, not integer request IDs.",
           "Free-threaded Python disables `set.add()` unless a `Lock` is held.",
           "Checking duplicates, checking capacity, and inserting must execute as one indivisible transaction.",
           "`ThreadPoolExecutor` ignores per-object locks."],
          2,
          "Per-object locks keep a `set`'s internal hash table intact, not multi-step invariants spanning `in`, `len()`, and `add()`."),
        mcq("Your app imports a third-party `t`-build extension and sees scaling drop to 1x, yet `sys._is_gil_enabled()` is still `False`. What is the most likely next check?",
          ["Force `-X gil=0` to override the hidden GIL.",
           "Switch to `sys.setswitchinterval(0.0001)`.",
           "Rebuild Python with `Py_GIL_DISABLED=0`.",
           "Profile lock contention and exporter time inside the library against a baseline without it."],
          3,
          "When the GIL stays off, flat scaling points to contention (hot locks), memory bandwidth, or native bottlenecks rather than GIL fallback."),
        mcq("Why does a single `threading.Lock` inside `Reservations` fail to prevent overselling across 8 Gunicorn worker processes?",
          ["Each process has its own separate memory space, `set`, and `Lock` instance.",
           "`Lock` objects automatically unlock when forked.",
           "Python's `set` loses items when more than 4 processes run.",
           "`ThreadPoolExecutor` only works in single-process scripts."],
          0,
          "A Python `Lock` coordinates threads inside *one* process only. Cross-process invariants require a shared transactional store.")
      )
    ]),

    // 8. Mutability and identity
    lesson([
      "Every Python variable is a name pointing to an object. **Identity (`is`)** asks: *are these two names pointing at the exact same object in memory?* **Equality (`==`)** asks: *do their values count as equal under the type's rules?* Picture two identical printed copies of the same receipt: they are **equal** (`==`), yet they are **not the same physical sheet of paper** (`is`). **Mutation** changes the contents written on one sheet while keeping its identity unchanged — which can silently change equality!",
      "Also watch out for **shallow immutability**: a `tuple` locks *which object references* sit in its slots, **not** whether those objects themselves can mutate. A `tuple` containing a `list` still lets the inner list grow. Similarly, a `@dataclass(frozen=True)` stops field reassignment (`obj.x = 2`) without recursively freezing a `dict` passed inside.",
      glossary(
        ["identity (is / id())", "Whether two references point to the exact same object. In CPython, `id()` is commonly the object's address, which can be reused after destruction."],
        ["equality (==)", "Value comparison via `__eq__`. May execute custom Python code or return `NotImplemented` to try the other operand."],
        ["hashable", "An object with a stable `__hash__()` across its lifetime plus compatible `__eq__()`: equal objects *must* have equal hashes."],
        ["hash randomization", "CPython normally mixes a random per-process seed into `str`/`bytes` hashes to defend against hash-collision attacks — never persist `hash(x)` across runs."]
      )
    ],[
      h("Why dictionary keys must stay immutable"),
      "A Python `dict` places a key into a bucket using `hash(key)`, then resolves collisions by checking equality (`==`). If a key **mutates after insertion** and its hash changes, future lookups probe the *wrong* bucket — the entry is still inside the dict when you iterate over it, yet `d[key]` raises `KeyError`!",
      "To protect you from this bug, defining `__eq__` without defining a matching `__hash__` automatically sets `__hash__ = None` (making the class unhashable). Plain classes without custom `__eq__` remain hashable by identity even if unrelated attributes change. A `tuple` is hashable *only* when all of its elements are hashable.",
      table(["Operation","Consequence"],
        ["`a is b`","Identity check. CPython commonly uses an address for `id()`, which may be reused after destruction."],
        ["`a == b`","Rich comparison; may run custom code. Returning `NotImplemented` lets Python try the other operand's comparison."],
        ["`items += more`","On a `list`, extends **in place** — every alias sees the change."],
        ["`items = items + more`","On a `list`, allocates a **new outer list** — inner element references are still shared."]),
      "One classic quirk: `1`, `True`, and `1.0` are equal **and** share the same hash! A dictionary storing `{1: 'a', True: 'b', 1.0: 'c'}` has **just one entry** (`{1: 'c'}`). If your protocol distinguishes `bool` from `int`, enforce the type check *before* inserting."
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
      h("Step-by-step walkthrough"),
      steps(
        "**Converting mutable input to a canonical immutable shape**: `RouteKey.build()` converts the caller's mutable `dict` into a sorted **tuple of `(key, value)` string tuples** — completely hashable and unaffected by dictionary insertion order (O(k log k) construction cost).",
        "**Decoupling from caller mutation**: after storing `key` in `routes`, the caller mutates `labels[\"tier\"] = \"trial\"`. The cached `RouteKey` is untouched.",
        "**Order-independent lookup**: building `equivalent` with keys reversed (`\"tier\"` before `\"region\"`) produces an equal `RouteKey` with the exact same hash, hitting `\"priority\"`.",
        "**No ghost mismatch**: `RouteKey.build(\"store-42\", labels)` represents the mutated labels and cleanly misses the cache."
      )
    ],[
      h("Common mistakes and caveats"),
      list(
        "**Persisting `hash(key)` as a shard ID or cache key across processes**: Because `str` and `bytes` hashing uses a random per-process seed (`PYTHONHASHSEED`), two workers compute *different* hashes for the same string. Use a deterministic digest (like SHA-256 / BLAKE2b) and canonical byte encoding for cross-process routing.",
        "**Assuming exceptions roll back partial mutations**: In `pair = ([1],); pair[0] += [2]`, the inner list mutates to `[1, 2]` *before* the tuple rejects item reassignment with `TypeError`! Compute a new value cleanly before committing multi-step updates.",
        "**Treating `@dataclass(frozen=True)` as deeply immutable**: It blocks attribute reassignment (`key.tenant = ...`), not mutating a `list` or `dict` stored inside a field. Convert mutable collections to tuples or immutable mappings at the boundary."
      )
    ],[
      takeaway(
        "`is` checks **identity** (same object); `==` checks **equality** (same value). Mutation preserves identity.",
        "Immutability is **shallow** by default — convert caller dicts/lists into tuples before using them as dict keys.",
        "Never store `hash(x)` across processes; `str`/`bytes` hashes are randomized per interpreter run."
      ),
      ask("A dictionary reports thousands of keys during iteration, but a subset cannot be retrieved. What would you inspect?",
        "Check custom `__hash__` and `__eq__` implementations for fields that **changed after insertion**. Rebuild the dict from authoritative records using immutable canonical keys (defining how to handle duplicates), and test that every allowed mutation leaves key lookup intact."),
      ask("Should a request cache key use a frozenset of header values?",
        "Only if header order, header names, and duplicate counts genuinely do not matter! Usually paired `(name, value)` entries, repetition, and tenant isolation *do* matter — derive a canonical key directly from protocol semantics and test both equivalent and deliberately distinct requests.")
    ],[
      ex(1, "Predict the dict length with 1, True, and 1.0", "Easy",
        "Without running Python first, predict the output of `len({1: 'int', True: 'bool', 1.0: 'float'})` and which **key** and **value** survive. Then verify in Python.",
        "Check `1 == True == 1.0` and `hash(1) == hash(True) == hash(1.0)`. When a dict overwrites an equal key, does it keep the *first* key object or the *last*?",
        [
          py("key_collision.py", `
d = {1: "int", True: "bool", 1.0: "float"}
print(len(d), d)  # 1 {1: 'float'}
`),
          "The length is **`1`**. Python keeps the **original key object** (`1`) and overwrites its **value** with the latest assignment (`'float'`)."
        ]
      ),
      ex(2, "Explain the mutating tuple surprise", "Medium",
        [
          "Predict what happens when you run these three lines, including what `pair` contains after catching the exception:",
          py("tuple_surprise.py", `
pair = (["a"], "ok")
try:
    pair[0] += ["b"]
except TypeError as exc:
    print("Error:", exc)
print("pair:", pair)
`)
        ],
        "`+=` on a list executes two separate steps: first `list.__iadd__()` mutates in place and returns `self`, then Python attempts `pair[0] = result`.",
        [
          "Output: `Error: 'tuple' object does not support item assignment` **and** `pair: (['a', 'b'], 'ok')`! The list mutated *before* the tuple rejected reassigning slot `0`. Never assume an exception rolled back an earlier in-place mutation."
        ]
      ),
      ex(3, "Build a deterministic cross-process shard function", "Challenging",
        "Replace `hash(key) % shards` (which breaks across restarts because of randomized string hashing) with a pure function `shard_for(tenant: str, key: str, shards: int) -> int` that returns the exact same shard across processes and cleanly avoids ambiguity between `(\"ab\", \"c\")` and `(\"a\", \"bc\")`.",
        "Use `hashlib.blake2b` or `sha256` on an unambiguous canonical byte encoding (e.g., length-prefixed UTF-8 or JSON array).",
        [
          py("shard.py", `
import hashlib
import json

def shard_for(tenant: str, key: str, shards: int) -> int:
    if shards <= 0:
        raise ValueError("shards must be positive")
    canonical = json.dumps([tenant, key], separators=(",", ":")).encode("utf-8")
    digest = hashlib.blake2b(canonical, digest_size=8).digest()
    return int.from_bytes(digest, "big") % shards

assert shard_for("ab", "c", 16) == shard_for("ab", "c", 16)
assert json.dumps(["ab", "c"]) != json.dumps(["a", "bc"])
`),
          "Using `json.dumps([tenant, key])` eliminates delimiter collisions, and `blake2b` gives identical results across processes and platforms."
        ]
      )
    ],[
      quiz(
        mcq("Why does defining `__eq__` on a class without defining `__hash__` automatically set `__hash__ = None`?",
          ["To prevent equal objects from accidentally inheriting different identity-based hashes.",
           "Because Python classes cannot define both `__eq__` and `__hash__`.",
           "To force instances to be stored inside tuples only.",
           "Because `__eq__` automatically freezes all attributes on the instance."],
          0,
          "Python's hash contract requires equal objects to share equal hashes. Custom `__eq__` invalidates default `id()`-based hashing, so Python disables hashing unless you provide a compatible `__hash__`."),
        mcq("A `RouteKey` is decorated with `@dataclass(frozen=True)`. If a caller passes a plain `dict` inside one of its fields, what is still true?",
          ["The dataclass automatically converts every nested `dict` into a `frozendict`.",
           "The caller can still mutate that nested `dict`, breaking immutability and hashing.",
           "`frozen=True` rejects any `dict` argument with `TypeError` at creation time.",
           "The `dict` becomes read-only only while `RouteKey` is inside another `dict`."],
          1,
          "`frozen=True` prevents field *reassignment* on the dataclass itself — it is shallow and does not recursively freeze nested mutable objects."),
        mcq("Two separate Python worker processes run `hash(\"user-42\") % 8` and route the same user to different shards. Why?",
          ["The `%` operator behaves differently on even and odd PIDs.",
           "`int` hashing uses the current timestamp in Python 3.13.",
           "String hashing uses a randomized per-process seed by default.",
           "Modulo results are cached inside `sys.modules`."],
          2,
          "Hash randomization changes `hash(str)` and `hash(bytes)` on every process start. Use a stable cryptographic digest (like BLAKE2b or SHA-256) for cross-process sharding."),
        mcq("Which statement accurately contrasts `items += more` and `items = items + more` when `items` is a `list`?",
          ["`+=` creates a deep copy of every element; `+` does not.",
           "Both create a new outer list whenever `more` is non-empty.",
           "`items = items + more` mutates all aliases in place.",
           "`items += more` normally mutates the list in place (visible to aliases); `items = items + more` creates a new outer list."],
          3,
          "`list.__iadd__` (`+=`) extends the existing list in place, whereas `list.__add__` (`+`) allocates a new outer list containing shared element references.")
      )
    ]),

    // 9. Shallow and deep copying
    lesson([
      "Copying is really a **design choice about which edges in an object graph are allowed to stay shared**. Picture photocopying a binder of recipes: **assignment (`b = a`)** just puts two sticky notes on the *same* binder; a **shallow copy** puts photocopied tab dividers in a new binder but slips the *same* original recipe cards inside; a **deep copy** photocopies the binder *and* every card inside — using a **memo** checklist so if two tabs point to the same card, it photocopies that card once and preserves the internal sharing!",
      "Before copying a complex object or workflow, classify every dependency: **mutable execution state** needs isolation, **immutable rules** can be safely shared, and **live resources** (sockets, locks, DB clients) need an explicit ownership policy — no generic copy algorithm can guess those rules for you.",
      glossary(
        ["shallow copy (copy.copy)", "Builds a new outer container while keeping references to the original child objects."],
        ["deep copy (copy.deepcopy)", "Recursively clones mutable descendants so changes to nested state do not leak back to the original."],
        ["memo", "An `id -> clone` dictionary passed through `copy.deepcopy()` so shared subgraphs stay shared in the copy and reference cycles do not recurse infinitely."],
        ["copy.replace (3.13)", "A Python 3.13 helper that creates a modified copy of supported types (dataclasses, namedtuples, etc.) while letting unchanged nested state remain shared."]
      )
    ],[
      h("How copy.copy, copy.deepcopy, and the memo work"),
      "Calling `copy.copy(x)` delegates to `x.__copy__()` when defined. Calling `copy.deepcopy(x, memo)` passes an `id`-keyed `memo` dictionary to `x.__deepcopy__(memo)`. To survive **reference cycles**, always follow the golden order inside `__deepcopy__`: create the empty shell clone, **register `memo[id(self)] = clone` immediately**, and *only then* recursively deep-copy child fields.",
      table(["Strategy","Typical cost and boundary"],
        ["Assignment (`b = a`)","O(1) binding. Every mutation remains visible through all aliases."],
        ["Shallow list copy","O(n) in reference slots. Child objects remain shared."],
        ["Deep graph copy","Proportional to visited vertices and edges plus memo space. Custom hooks can dominate."],
        ["`copy.replace` in 3.13","Produces an updated record for supported types (dataclasses, named tuples). Unchanged nested state stays shared."]),
      "Immutable atomic leaves (like `int` or `str`) may be returned directly without allocating. Remember what `memo` does and doesn't do: it prevents cloning the *same* object twice during **one** traversal, but it never merges two *distinct* equal objects into one."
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
      h("Step-by-step walkthrough"),
      steps(
        "**Building a cyclic aliased graph**: `root.edges` points to `retry` *twice* (internal aliasing), and `retry.edges` loops back to `root` (a cycle).",
        "**Shallow copy (`__copy__`)**: creates a new `Stage` and copies only the outer `edges` list (`self.edges.copy()`). `shallow.edges is not root.edges`, yet `shallow.edges[0]` is still the original `retry` object.",
        "**Deep copy with memo registration (`__deepcopy__`)**: stores `memo[id(self)] = clone` *before* copying `self.edges`. That prevents infinite recursion on the back edge `retry -> root` and maps both entries of `root.edges` to the **same** cloned `retry` node.",
        "**Sharing immutable rules intentionally**: `isolated.rules is root.rules` stays `True` because tuples of strings are immutable — zero wasted copying, while `isolated` and its graph are completely isolated from `root`."
      )
    ],[
      h("Common mistakes and caveats"),
      list(
        "**Creating a fresh `memo` per field or reusing one across requests**: Passing `{}` inside a hook splits shared children into unrelated duplicates. Conversely, reusing a single `memo` across independent requests retains old objects and returns stale snapshots. Keep one `memo` strictly scoped to one logical copy call.",
        "**Deep-copying live mutable state across threads**: Copying a graph while another thread mutates it can capture a torn mix of old and new revisions. Publish immutable snapshots or copy under a lock.",
        "**Hitting recursion limits on huge acyclic chains**: Recursive `__deepcopy__` hooks can trigger `RecursionError` on very deep linked graphs. Use an explicit queue/stack for unbounded graphs."
      )
    ],[
      takeaway(
        "Assignment shares everything; shallow copy replaces the outer container; deep copy clones descendants using a `memo`.",
        "In custom `__deepcopy__`, always register `memo[id(self)] = clone` **before** recursing into children to handle cycles and preserve internal aliasing.",
        "Do not blindly copy live resources (sockets, locks, DB clients) — separate declarative plans from runtime capabilities."
      ),
      ask("A dry-run deployment accidentally wrote to the live sink after copying its workflow. How would you redesign it?",
        "Separate the **declarative plan** from **runtime capabilities**. Clone or `copy.replace` only the plan data, then wire up a fresh execution environment using a dry-run sink. Make copying live clients raise an explicit `TypeError`, and test that no production handle is reachable from the dry-run object graph."),
      ask("Should you replace deepcopy with JSON round-tripping to save time?",
        "Only if a plain JSON tree is genuinely your contract. JSON silently destroys or rejects cycles, aliasing, `tuple` vs `list` distinctions, `bytes`, and non-string dict keys. Usually a targeted copy of only the modified branch (keeping unchanged parts immutable) is both faster and safer.")
    ],[
      ex(1, "Predict shallow vs. deep copy behavior", "Easy",
        "Given `orig = [{\"tags\": [\"a\"]}]`, let `s = copy.copy(orig)` and `d = copy.deepcopy(orig)`. Append `\"b\"` to `s[0][\"tags\"]` and `\"c\"` to `d[0][\"tags\"]`. Predict `orig`, `s`, and `d`, then verify.",
        "A shallow copy of the outer list only creates a new list — it does **not** copy the inner dict or its list.",
        [
          py("copy_check.py", `
import copy

orig = [{"tags": ["a"]}]
s = copy.copy(orig)
d = copy.deepcopy(orig)

s[0]["tags"].append("b")
d[0]["tags"].append("c")

assert orig == [{"tags": ["a", "b"]}]
assert s == [{"tags": ["a", "b"]}]
assert d == [{"tags": ["a", "c"]}]
`),
          "Because `s[0]` is the exact same dict as `orig[0]`, mutating `s[0][\"tags\"]` mutates `orig`. `d` is fully isolated."
        ]
      ),
      ex(2, "Fix a broken cycle-handling __deepcopy__", "Medium",
        [
          "Calling `copy.deepcopy(a)` on this self-referential node hits `RecursionError`. Fix the one-line ordering bug inside `__deepcopy__`:",
          py("broken_copy.py", `
import copy

class Node:
    def __init__(self, name: str) -> None:
        self.name = name
        self.next: Node | None = None

    def __deepcopy__(self, memo: dict[int, object]) -> "Node":
        clone = type(self)(self.name)
        clone.next = copy.deepcopy(self.next, memo)
        memo[id(self)] = clone  # BUG: too late!
        return clone
`)
        ],
        "When does `memo` need to know that `self` already has a `clone`?",
        [
          "Move `memo[id(self)] = clone` **above** the recursive `copy.deepcopy(self.next, memo)` call. That way, when `self.next` loops back to `self`, `copy.deepcopy()` immediately returns `clone` from `memo` instead of recursing forever."
        ]
      ),
      ex(3, "Use copy.replace on a nested dataclass", "Challenging",
        "Using Python 3.13's `copy.replace()`, write a function `with_timeout(cfg, seconds)` that returns a new `Config(host, timeout, headers)` dataclass with an updated `timeout` while keeping `headers` unchanged and verifying `copy.replace` preserves identity of untouched immutable fields. Explain what would happen if a caller mutated `cfg.headers`.",
        "Import `replace` from `copy` (new in Python 3.13). Notice `copy.replace` works on dataclasses without importing `dataclasses.replace` separately.",
        [
          py("replace_demo.py", `
import copy
from dataclasses import dataclass

@dataclass(frozen=True)
class Config:
    host: str
    timeout: float
    headers: tuple[tuple[str, str], ...]

def with_timeout(cfg: Config, seconds: float) -> Config:
    return copy.replace(cfg, timeout=seconds)

c1 = Config("api.local", 5.0, (("accept", "application/json"),))
c2 = with_timeout(c1, 15.0)
assert c2.timeout == 15.0 and c1.timeout == 5.0
assert c2.headers is c1.headers
`),
          "Because `copy.replace()` shares untouched fields, storing `headers` as an immutable tuple of tuples ensures modifying `c2` cannot accidentally corrupt `c1`."
        ]
      )
    ],[
      quiz(
        mcq("In `workflow.py`, why must `memo[id(self)] = clone` run **before** `copy.deepcopy(self.edges, memo)`?",
          ["Without registering `clone` first, cyclic back-edges recurse infinitely and trigger `RecursionError`.",
           "Otherwise `copy.deepcopy()` clears `self.edges` during traversal.",
           "Python's `memo` dictionary only accepts empty objects.",
           "Registering afterward converts the `Stage` into a shallow copy."],
          0,
          "Inserting `clone` into `memo` before descending lets cyclic back-edges find the in-progress clone immediately and also preserves internal aliasing."),
        mcq("Two edges in `root.edges` both point to the same `retry` object. After `isolated = copy.deepcopy(root)`, what is `isolated.edges[0] is isolated.edges[1]`?",
          ["`False`, because deep copy clones every edge independently.",
           "`True`, because `memo` maps the same source `id(retry)` to one cloned `Stage`.",
           "`False`, unless `retry` is a tuple.",
           "`True`, because `isolated.edges[0]` still points to the original `retry`."],
          1,
          "`copy.deepcopy()` records `id(retry) -> retry_clone` in `memo` on first visit, so the second edge reuses `retry_clone`, preserving internal aliasing while isolating from the original."),
        mcq("What is the main risk of replacing `copy.deepcopy(obj)` with `json.loads(json.dumps(obj))`?",
          ["JSON round-tripping leaves all mutable lists shared with the original.",
           "JSON uses `copy.copy()` internally for nested dictionaries.",
           "JSON loses or rejects cycles, aliasing, `bytes`, tuples, and non-string dict keys.",
           "JSON round-tripping automatically triggers `RecursionError` on shallow dicts."],
          2,
          "JSON only represents a strict tree of basic types. It silently coerces tuples to lists and int keys to strings, breaks aliasing, and fails on cycles or `bytes`."),
        mcq("Which statement best describes Python 3.13's `copy.replace()`?",
          ["It deep-copies every field of any arbitrary Python object.",
           "It serializes and deserializes objects using pickle.",
           "It mutates an object's attributes in place without allocating.",
           "It creates a new copy with specified fields changed for supported types while leaving unchanged nested state shared."],
          3,
          "`copy.replace()` (introduced in Python 3.13) builds an updated copy of supported objects such as dataclasses and namedtuples without deeply cloning untouched fields.")
      )
    ]),

    // 10. Object lifecycle
    lesson([
      "Creating a Python object happens in **two distinct steps**: **construction (`__new__`)** allocates or selects the object, and **initialization (`__init__`)** fills in its starting state. Resource lifetime (open files, sockets, locks) is a *separate* contract from object memory lifetime: a wrapper object can stay alive after its file closes, or become unreachable while its finalizer has not run yet. Always define clear states and make `close()` safe to call more than once (**idempotent**).",
      "Use `__new__` only when the value must be fixed *before* initialization (most commonly when subclassing immutable types like `int`, `str`, or `tuple`). Use `__init__` for normal setup, and put network acquisition, pooling, or retries into an explicit **factory function** or **context manager** (`with`).",
      glossary(
        ["__new__", "Static creator method (`tp_new`) that allocates or returns an instance *before* `__init__` runs."],
        ["__init__", "Initializer method that configures an already-created instance. Must return `None`."],
        ["__slots__", "Class declaration reserving fixed instance slots for attributes instead of a per-instance `__dict__`."],
        ["__del__", "Fallback finalizer run during deallocation — unreliable for resource cleanup; exceptions inside it become unraisable warnings."],
        ["idempotent", "Safe to execute multiple times with the same effect (e.g., calling `file.close()` twice without raising)."]
      )
    ],[
      h("What happens when you call MyClass(*args)"),
      steps(
        "`type.__call__` invokes `MyClass.__new__(MyClass, *args)` (C slot `tp_new`).",
        "If `__new__` returns an instance of `MyClass` (or a subclass), Python automatically calls `obj.__init__(*args)`. Returning an **unrelated** type skips `__init__`! Returning a **cached** instance runs `__init__` *again* on the already-live object.",
        "`__init__` must return `None` (returning anything else raises `TypeError`).",
        "When the object is later reclaimed, its deallocator may invoke `__del__` — **even if `__init__` failed halfway through**! Because `__del__` can run during shutdown, on an unexpected thread, or as a side effect of another assignment, avoid locks and module-global dependencies inside it."
      ),
      h("Instance memory layouts and __slots__"),
      "In CPython, a normal object-valued slot reserves a fixed pointer offset directly inside the instance struct (the referenced value itself still has its own heap allocation). Accessing an unset slot raises `AttributeError`.",
      table(["Layout choice","Consequence"],
        ["Ordinary instance","Dynamic attributes, often using key sharing or managed dict storage. Accessing `__dict__` may materialize it."],
        ["`__slots__` with named fields","Fixed attribute set when no base class supplies a `__dict__`. Values still consume their own memory."],
        ["`__weakref__` slot","Enables `weakref.ref()` on slotted classes that would otherwise disallow weak references."],
        ["Subclass without `__slots__`","Usually re-adds dynamic `__dict__` storage! Add `__slots__ = ()` in subclasses that need no extra fields."])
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
      h("Step-by-step walkthrough"),
      steps(
        "**Validating an immutable subclass in `__new__`**: `Offset` subclasses `int`, whose value cannot change after creation. Using `__new__` rejects negatives and non-exact `int`s (like `bool`) *before* calling `super().__new__(cls, value)`. `__slots__ = ()` avoids adding a `__dict__`.",
        "**Explicit lexical resource ownership**: `Segment` declares `__slots__ = (\"_file\", \"__weakref__\")`, opens a `TemporaryFile` in `__init__`, and implements `__enter__` / `__exit__` so the `with` block guarantees `close()` runs even on exception.",
        "**Idempotent teardown**: calling `segment.close()` a second time after exiting the `with` block delegates to `TemporaryFile.close()`, which is safely idempotent."
      )
    ],[
      h("Common mistakes and caveats"),
      list(
        "**Partial initialization leaking resources**: If `__init__` acquires resource A, then acquiring resource B raises an exception, `__exit__` **never runs** because the `with` block was never entered! Stage multi-resource setup with `contextlib.ExitStack` and transfer ownership only after every step succeeds.",
        "**Treating `__slots__` as validation or immutability**: `__slots__` is strictly a memory/layout optimization. Always benchmark equal populations in fresh processes (including optional fields, weakrefs, pickling, and subclassing) before adding it everywhere.",
        "**Returning a cached instance from `__new__`**: Normal `MyClass()` calls `__init__` again on the cached object — silently overwriting existing auth tokens, counters, or connection state. Put caching inside an explicit factory function instead."
      )
    ],[
      takeaway(
        "`__new__` creates/selects the object; `__init__` initializes it (and runs again if `__new__` returns a cached instance of the same class).",
        "Use `with` / `ExitStack` for explicit, deterministic cleanup — treat `__del__` strictly as a last-resort fallback.",
        "`__slots__` saves instance dict overhead only if no base or subclass re-introduces `__dict__`."
      ),
      ask("A pooled client loses its authentication state whenever a second caller constructs it. Why?",
        "A caching `__new__` returned the existing client instance, and `type.__call__` automatically invoked `__init__` **again** on it, wiping the auth state. Move pooling into an explicit factory function that initializes once, synchronizes creation, and defines clear invalidation and close ownership."),
      ask("Why does adding slots show no savings in a framework subclass?",
        "Check whether a base class already defines `__dict__` or `__weakref__`, whether a subclass omits `__slots__ = ()`, or whether native/payload buffers dwarf the wrapper object itself. Benchmark total live memory in fresh processes rather than checking only the wrapper's shallow size.")
    ],[
      ex(1, "Validate an immutable str subclass", "Easy",
        "Write a class `NonEmptyName(str)` with `__slots__ = ()` that strips whitespace and raises `ValueError` if the result is empty. Verify `NonEmptyName(\"  alice  \") == \"alice\"` and that `NonEmptyName(\"   \")` raises `ValueError`.",
        "Override `__new__`, not `__init__` — a `str`'s value is already frozen before `__init__` runs.",
        [
          py("nonempty.py", `
from typing import Self

class NonEmptyName(str):
    __slots__ = ()

    def __new__(cls, value: str) -> Self:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("name must not be empty")
        return super().__new__(cls, cleaned)

assert NonEmptyName("  alice  ") == "alice"
try:
    NonEmptyName("   ")
except ValueError:
    print("rejected blank name")
`),
          "Using `__new__` lets you validate and normalize the string value before allocating the immutable `str` instance."
        ]
      ),
      ex(2, "Prove why caching __new__ re-runs __init__", "Medium",
        "Create a class `Session` with a class-level cache `_instance` returned by `__new__`, and an `__init__` that sets `self.authed = False`. Create `s1 = Session()`, set `s1.authed = True`, then create `s2 = Session()`. Assert `s1 is s2` and print `s1.authed` — then refactor caching into a `@classmethod` factory `get_shared()` that initializes only once.",
        "When `__new__` returns a `Session` instance, Python *always* calls `__init__` right after.",
        [
          py("session_factory.py", `
class Session:
    _shared: "Session | None" = None

    def __init__(self) -> None:
        self.authed = False

    @classmethod
    def get_shared(cls) -> "Session":
        if cls._shared is None:
            cls._shared = cls()
        return cls._shared

s1 = Session.get_shared()
s1.authed = True
s2 = Session.get_shared()
assert s1 is s2 and s2.authed is True
`),
          "Moving caching out of `__new__` into `get_shared()` ensures `__init__` runs **exactly once**."
        ]
      ),
      ex(3, "Guard partial construction with ExitStack", "Challenging",
        "Suppose a `Pair` class opens two temporary files in `__init__` (or a context-manager factory `open_pair()`). If opening the *second* file raises `OSError`, prove that a plain `with` statement never closes the first file unless you stage acquisition with `contextlib.ExitStack`.",
        "Use `with ExitStack() as stack:` and call `stack.enter_context(...)` for each resource. Transfer ownership out using `stack.pop_all()` only after both succeed.",
        [
          py("exitstack_init.py", `
from contextlib import ExitStack
from tempfile import TemporaryFile
from typing import BinaryIO

def open_pair(fail_second: bool = False) -> tuple[BinaryIO, BinaryIO]:
    with ExitStack() as stack:
        first = stack.enter_context(TemporaryFile())
        if fail_second:
            raise OSError("second file failed")
        second = stack.enter_context(TemporaryFile())
        stack.pop_all()  # transfer ownership to caller
        return first, second

try:
    open_pair(fail_second=True)
except OSError:
    print("failed cleanly — first file was closed automatically")

a, b = open_pair(fail_second=False)
a.close()
b.close()
`),
          "`ExitStack` unwinds every already-acquired resource automatically if a later step raises, and `pop_all()` prevents closing them on the happy path."
        ]
      )
    ],[
      quiz(
        mcq("When subclassing `int` to reject negative numbers (like `Offset` in the example), why must validation happen in `__new__` instead of `__init__`?",
          ["`int` is immutable, so its value is fixed during creation in `__new__` before `__init__` runs.",
           "`__init__` is never called for subclasses of built-in types.",
           "`__new__` automatically adds `__slots__ = ()` to the class.",
           "Raising `ValueError` inside `__init__` is silently ignored as unraisable."],
          0,
          "For immutable built-in subclasses (`int`, `str`, `tuple`), `__new__` receives and establishes the value; `__init__` runs after the object is already constructed."),
        mcq("A singleton class caches `cls._instance` inside `__new__` and returns it on every call. What happens when a second caller invokes `Singleton()`?",
          ["Python skips `__init__` because the object already exists.",
           "Python calls `__init__` **again** on the cached instance, potentially resetting its state.",
           "Python automatically raises `RuntimeError`.",
           "Python makes a shallow copy before calling `__init__`."],
          1,
          "Whenever `__new__` returns an instance of the requested class (or subclass), `type.__call__` runs `__init__` on that returned object. Use a factory method instead."),
        mcq("You add `__slots__ = ('x', 'y')` to a subclass of `Base`, where `Base` is a normal class without `__slots__`. What happens to per-instance `__dict__`?",
          ["`Base`'s `__dict__` is removed across all subclasses.",
           "Python raises `TypeError` at class definition time.",
           "Instances still inherit a `__dict__` from `Base`, eliminating most of the slot memory savings.",
           "`__slots__` automatically converts `x` and `y` into read-only properties."],
          2,
          "`__slots__` only avoids creating a per-instance `__dict__` when *no* base class provides one (and subclasses with no extra fields also declare `__slots__ = ()`)."),
        mcq("What happens if an exception is raised inside a `__del__` finalizer?",
          ["It aborts the entire Python process immediately.",
           "It re-raises inside the line of code that created the object.",
           "CPython rolls back the garbage collection cycle and keeps the object alive.",
           "It is reported as an **unraisable** exception (typically logged to stderr) and ignored by the caller."],
          3,
          "Because `__del__` can run at arbitrary times (including GC or interpreter shutdown), Python cannot reliably propagate exceptions from it and reports them as unraisable.")
      )
    ]),

    // 11. Python bytecode
    lesson([
      "**Bytecode** is the interpreter's step-by-step recipe for a code object. It uses a simple stack machine — push values onto the operand stack, run an operation that pops its inputs and pushes its result, branch, or return. Remember: **bytecode shows the plan, not the cost**. A single `BINARY_OP *` instruction can multiply two tiny integers in nanoseconds, multiply two huge NumPy matrices in milliseconds, or call a custom `__mul__` method that hits the network!",
      "Use disassembly (`dis`) to **form a hypothesis**, then **benchmark the real workload** to check whether it matters. Fewer bytecode instructions can still run slower if they allocate extra temporary objects or trigger polymorphic fallbacks.",
      glossary(
        ["bytecode", "Compact two-byte instruction units stored in `co_code` and executed by CPython's evaluation loop."],
        ["inline cache", "Hidden extra units placed after selected bytecode instructions to record observed types/locations for faster execution."],
        ["specialization (Tier 1)", "CPython's adaptive interpreter (PEP 659) replacing a generic instruction like `BINARY_OP` with a type-guarded fast path like `BINARY_OP_MULTIPLY_INT`."],
        ["Tier 2 / micro-ops (PEP 744)", "Optional experimental CPython 3.13 pipeline that optimizes hot traces into micro-operations (or JIT machine code when compiled with that option)."]
      )
    ],[
      h("Bytecode structure in CPython 3.13"),
      "CPython 3.13 encodes instructions in **2-byte units**, using `EXTENDED_ARG` when operands need more bits and placing **inline cache** entries right after eligible instructions. By default, `dis.dis()` hides raw cache entries and displays jump targets as logical labels; pass `show_offsets=True` when investigating exact offsets.",
      "As a function warms up, **Tier 1** specializes hot instruction sites based on observed operand types. Each specialized handler checks its type guard; a **miss** falls back to the generic implementation, and repeated misses trigger **deoptimization** (and later re-specialization). Notice that some combined instructions like `LOAD_FAST_LOAD_FAST` are emitted by the compiler even in the **cold** listing!",
      table(["View","What it answers"],
        ["`dis.dis(fn)`","Which baseline operations and control-flow paths did the compiler produce?"],
        ["`dis.dis(fn, adaptive=True, show_caches=True)`","What specialized operations and inline cache entries are visible in this execution?"],
        ["`dis.get_instructions(fn)`","How can a tool inspect structured instruction records without parsing text spacing?"],
        ["`dis.stack_effect(opcode, arg, jump=True)`","What net change occurs on the operand stack on the taken branch for this instruction?"]),
      "An optional experimental **Tier 2** pipeline in 3.13 translates hot traces into micro-operations and optimizes them (either interpreted by a Tier 2 interpreter or lowered by an optional JIT depending on build flags). Seeing Tier 1 specialization alone does **not** mean a JIT is active, and `fn.__code__.co_code` is always the *baseline* bytecode, never live native machine code."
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
      h("Step-by-step walkthrough"),
      steps(
        "**Cold baseline listing (`warm=False`)**: `RESUME` prepares the frame; `LOAD_FAST_LOAD_FAST` pushes both `units` and `rate` onto the operand stack (stack becomes `[units, rate]`); generic `BINARY_OP *` pops both and pushes the product; `RETURN_VALUE` returns it.",
        "**Warming the hot path**: calling `charge(i, 12)` 5,000 times feeds integer operands through the multiplication site consistently.",
        "**Adaptive listing (`warm=True`)**: `BINARY_OP *` has specialized into **`BINARY_OP_MULTIPLY_INT *`**, guarded by quick integer checks. (`RESUME` also specializes to `RESUME_CHECK`.) Inline cache details are omitted from the captured output because they can vary across runs."
      ),
      h("A second experiment"),
      "Try running the probe again with a loop that **alternates** `int` and `float` inputs at the same multiplication site (updating type hints and the assertion). Compare `adaptive=True` listings across several runs: the site may specialize, fall back, or stay generic. Never assert an exact opcode sequence inside application tests."
    ],[
      h("Common mistakes and caveats"),
      list(
        "**Patching raw `co_code` or assuming stable offsets across versions**: Opcode names, operand encodings, exception tables, and cache layouts change freely across minor releases (e.g., 3.12 -> 3.13). Use `dis` and public position APIs instead of slicing raw byte strings.",
        "**Debugging or cold-start artifacts skewing timings**: Debuggers, tracing hooks, and build flags can suppress specialization or alter paths. Always separate cold startup from warmed steady-state benchmarks.",
        "**Confusing a single bytecode line with thread safety**: Even specialized opcodes do not make check-then-update sequences atomic across callbacks, threads, or interpreters."
      )
    ],[
      takeaway(
        "Read `dis` output to form hypotheses, never to replace real workload benchmarks — one opcode can hide huge native or Python work.",
        "CPython 3.13 Tier 1 specializes hot sites (e.g., `BINARY_OP` -> `BINARY_OP_MULTIPLY_INT`); `co_code` still holds only the baseline bytecode.",
        "Never hard-code opcode offsets or patch `co_code` across Python minor versions."
      ),
      ask("An optimization removed two opcodes but production latency rose. How do you investigate?",
        "Compare identical input-type distributions **after warm-up**. Inspect allocation volume, native calls, and tail latency, then profile the real hot path. A new temporary container or polymorphic call site that stops specialization can easily outweigh saving two dispatch steps. Keep changes only when representative benchmarks improve."),
      ask("Can an observability library depend on exact bytecode offsets across 3.12 and 3.13?",
        "No. Use version-specific disassembly and public code-position or `sys.monitoring` interfaces. Test jumps, exception tables, and cache-bearing instructions on every supported minor version, and fail gracefully on unknown instructions instead of mapping samples to the wrong line.")
    ],[
      ex(1, "Trace the operand stack by hand", "Easy",
        "Trace the operand stack (bottom to top) after each instruction of `def add_one(x): return x + 1` assuming `x = 41`: `RESUME`, `LOAD_FAST (x)`, `LOAD_CONST (1)`, `BINARY_OP (+)`, `RETURN_VALUE`.",
        "Each `LOAD_*` pushes 1 item; `BINARY_OP` pops 2 items and pushes 1 result; `RETURN_VALUE` pops and returns the top item.",
        [
          steps(
            "`RESUME`: `[]`",
            "`LOAD_FAST (x)`: `[41]`",
            "`LOAD_CONST (1)`: `[41, 1]`",
            "`BINARY_OP (+)`: `[42]` (pops `41` and `1`, pushes `42`)",
            "`RETURN_VALUE`: `[]` (returns `42` to the caller)"
          )
        ]
      ),
      ex(2, "Observe specialization vs. polymorphism", "Medium",
        "Using `dis.get_instructions(fn, adaptive=True)`, warm `def mul(a, b): return a * b` with 5,000 integer pairs and print the `BINARY_OP` opname. Then call it 5,000 times alternating `int` and `float` (or `str * int`) and print the opname again.",
        "Watch how `op.opname` changes from `BINARY_OP_MULTIPLY_INT` when operand types stop staying homogeneous.",
        [
          py("poly_probe.py", `
import dis

def mul(a, b):
    return a * b

def op_name(fn):
    return [op.opname for op in dis.get_instructions(fn, adaptive=True) if "BINARY_OP" in op.opname]

for i in range(5000):
    mul(i, 3)
print("after ints:", op_name(mul))

for i in range(5000):
    mul(i, 3.0 if i % 2 else "x")
print("after mixed:", op_name(mul))
`),
          "Consistent types let Tier 1 lock in a specialized handler. Mixing unrelated types causes misses and deoptimization back toward generic `BINARY_OP`."
        ]
      ),
      ex(3, "Compute max stack effect using dis", "Challenging",
        "Write a helper `check_stack_effects(fn)` that iterates over `dis.get_instructions(fn)` and prints each instruction's `opname` alongside `dis.stack_effect(op.opcode, op.arg, jump=True)` (handling instructions where `op.arg` is `None`). Confirm why `LOAD_FAST_LOAD_FAST` has stack effect `+2` while `BINARY_OP` has `-1`.",
        "Remember: `dis.stack_effect()` takes `arg=None` for instructions without operands, and `jump=True` checks the taken-branch effect.",
        [
          py("stack_effects.py", `
import dis

def sample(a: int, b: int) -> int:
    return a * b

for op in dis.get_instructions(sample):
    effect = dis.stack_effect(op.opcode, op.arg, jump=True)
    print(f"{op.opname:22} effect={effect:+d}")
`),
          "`LOAD_FAST_LOAD_FAST` pushes two local values (`+2`). `BINARY_OP` pops two operands and pushes one result (`-2 + 1 = -1`). `RETURN_VALUE` pops the return value (`-1`)."
        ]
      )
    ],[
      quiz(
        mcq("In `billing_probe.py`, why did `BINARY_OP *` turn into `BINARY_OP_MULTIPLY_INT *` on the second inspection?",
          ["The compiler rewrote `charge` because of the `int` type annotations.",
           "CPython's Tier 1 adaptive interpreter observed repeated integer multiplications and specialized the instruction.",
           "`assert total == 149_970_000` forced JIT compilation of the entire module.",
           "`dis.dis(show_caches=True)` modifies the bytecode while printing it."],
          1,
          "Type annotations do not change CPython bytecode compilation. Calling `charge` thousands of times with `int` values triggered Tier 1 adaptive specialization (PEP 659)."),
        mcq("Does observing `BINARY_OP_MULTIPLY_INT` in `dis.dis(..., adaptive=True)` prove that CPython's JIT compiler is enabled?",
          ["Yes — specialized opcodes are only emitted by the JIT.",
           "Yes — `BINARY_OP_MULTIPLY_INT` is x86 machine code.",
           "No — Tier 1 bytecode specialization runs in the regular interpreter regardless of whether the optional Tier 2 JIT is built.",
           "No — only `LOAD_GLOBAL` can be JIT-compiled."],
          2,
          "Tier 1 specialization is built into standard CPython 3.13. The optional experimental Tier 2 pipeline/JIT is separate and depends on build configuration."),
        mcq("Why does `dis.dis(fn)` omit inline cache entries by default in Python 3.13?",
          ["Because Python 3.13 removed inline caches entirely.",
           "Because caches only exist inside `.pyc` files.",
           "Because `show_caches` only works on async functions.",
           "To keep disassembly readable; pass `show_caches=True` when you want to inspect cache units."],
          3,
          "Inline caches occupy extra 2-byte units right after cache-bearing opcodes. `dis.dis()` hides them by default for clarity and displays them with `show_caches=True`."),
        mcq("A developer optimizes a helper by eliminating 2 bytecode instructions, yet total latency gets *worse*. What is the most sensible explanation?",
          ["The new version may allocate extra objects or break specialization, outweighing dispatch savings.",
           "CPython always executes shorter functions more slowly.",
           "`RETURN_VALUE` costs more when fewer instructions precede it.",
           "Bytecode count directly equals CPU cycles in Python."],
          0,
          "Instruction count is only a rough proxy. Object allocations, polymorphic misses, and native work often dominate execution time over bytecode dispatch.")
      )
    ]),

    // 12. Memory management
    lesson([
      "A Python service can cleanly release *every* request object and still hold onto most of its peak RAM. Think of a warehouse after a holiday rush: you threw out 90% of the boxes, yet you still rent the giant building if a few boxes are scattered across every room! Diagnosing Python memory properly requires **three separate questions**: (1) **which Python objects are still reachable?** (2) **which allocator regions stay reserved?** and (3) **which physical RAM pages are resident and private to this process?**",
      "Always start with a **repeatable workload**, a **warm baseline**, and **fixed measurement points**. Memory that keeps climbing across identical cycles points to a leak; memory that rises once and flattens into a **plateau** may simply be retained capacity, fragmentation, a bounded cache, or a high-water metric like `ru_maxrss`.",
      glossary(
        ["RSS (Resident Set Size)", "Physical RAM pages mapped into this process — *includes* shared pages, so summing RSS across workers can double-count."],
        ["PSS (Proportional Set Size)", "Physical RAM pages with shared pages divided evenly across the processes sharing them (Linux `/proc/PID/smaps_rollup`)."],
        ["tracemalloc", "Built-in tracer recording live allocations made through Python's memory domains, with line-level traceback snapshots."],
        ["copy-on-write (CoW)", "After `fork()`, parent and child share the same physical pages until either process *writes* to a page, forcing the OS to copy it."],
        ["gc.freeze()", "Moves currently tracked objects into a permanent generation skipped by future cyclic GC runs — helpful before `fork()`, risky on request caches."]
      )
    ],[
      h("Why freeing objects doesn't always shrink RSS"),
      "Returning memory from a Python object to `pymalloc`, returning an empty arena from `pymalloc` to the OS allocator, and seeing OS **RSS** drop are **three separate events**. A few long-lived small blocks scattered across pools can pin entire 1 MiB arenas. Meanwhile, large native buffers, thread stacks, and memory mappings follow entirely different allocation paths outside `pymalloc`.",
      h("Choosing the right memory signal"),
      table(["Signal","Interpretation and blind spot"],
        ["`tracemalloc` current / peak","Live traced allocations since tracing began and a high-water value. Native code can allocate outside traced domains."],
        ["Snapshot difference","Net live blocks by traceback or line between two instants. Hides temporary churn that was freed in between."],
        ["RSS","Resident pages mapped into this process. Shared pages can count in *multiple* workers."],
        ["PSS / private pages","PSS apportions shared pages. Private clean and dirty values help diagnose copy-on-write loss on Linux."],
        ["`ru_maxrss`","A historical maximum (with platform-specific units). It cannot prove current residency."]),
      h("Prefork and copy-on-write"),
      "When a POSIX server forks workers, the OS shares physical pages via **copy-on-write (CoW)**. If a worker writes to *even one byte* on a shared page, the OS duplicates that entire page as private memory (`Private_Dirty`). Because cyclic GC updates header metadata during traversal, running GC on inherited objects can dirty shared pages even when your app only *reads* them! Calling `gc.freeze()` before `fork()` avoids GC-traversal writes on preloaded state — though ordinary refcount writes, cache fills, and mutations can still dirty pages."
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
      h("Step-by-step walkthrough · retention_probe.py"),
      steps(
        "**Warming up before the baseline**: `window(cache, 512)` fills the bounded `deque(maxlen=256)` so the baseline snapshot `before` captures the *warm* steady state (~1 MiB of payload).",
        "**Running a second 16 MiB window**: `tm.reset_peak()` clears the peak tracker, then `window(cache, 4096)` pushes 4,096 × 4 KiB objects through the deque. Old entries are evicted continuously.",
        "**Reading both *current* and *peak***: `after.compare_to(before, \"lineno\")` shows net retained difference (~0 growth for the bounded deque). Try changing `deque(maxlen=256)` to an unbounded `deque()` in an isolated run: you will immediately see **~16 MiB** of retained payload growth between the two snapshots — inspect net **size** and **count** together."
      ),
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
      h("Step-by-step walkthrough · prefork_probe.py"),
      steps(
        "**Building shared read-only state before fork**: `gc.disable()` reduces holes before building the 50,000-item `catalog`.",
        "**Freezing right before `os.fork()`**: `gc.freeze()` moves `catalog` out of the normal GC generations so the child's future `gc.collect()` calls do not touch `catalog`'s GC headers.",
        "**Re-enabling GC in the child only for new objects**: the child calls `gc.enable()` and `gc.collect()` safely, verifies `catalog[42]`, and exits via `os._exit()` (bypassing parent cleanup handlers).",
        "**Measuring in real servers**: use your process manager's lifecycle hooks (e.g., post-fork hooks) and compare worker **PSS** and **`Private_Dirty`** from `/proc/PID/smaps_rollup` under equal traffic."
      ),
      note("Run `prefork_probe.py` **only** as a fresh standalone process on a fork-safe platform such as Linux. Never fork a multithreaded process or a live notebook. With `spawn` or `fork+exec`, the preloaded Python object graph does not carry over into the child interpreter.")
    ],[
      h("Common mistakes and caveats"),
      list(
        "**Freezing the wrong objects**: `gc.freeze()` skips cyclic collection for frozen objects — it does **not** make them immutable or stop refcount cleanup. Worse, if you freeze a request cache or create a new unreachable cycle involving frozen objects, it can stay trapped until `gc.unfreeze()`.",
        "**Forgetting the cost of `tracemalloc`**: Deeper traceback frames consume substantial CPU and RAM. Set a small frame limit (e.g., `tm.start(8)`) or run tracing on a single canary worker, and keep forced `gc.collect()` policies identical when comparing before/after runs.",
        "**Changing allocators based on one peak reading**: Testing `PYTHONMALLOC=malloc` in a fresh process can sometimes lower idle RSS at the cost of lower throughput. Keep Python version, request mix, and worker count fixed when comparing."
      )
    ],[
      takeaway(
        "Always separate **reachable Python objects** (`tracemalloc`), **allocator retention**, and **OS residency** (RSS vs. PSS / `Private_Dirty`).",
        "Sum **PSS** — never raw RSS — when budgeting prefork workers that share copy-on-write pages.",
        "Call `gc.freeze()` right before `fork()` to reduce GC-driven CoW page dirties, and re-enable GC in each child."
      ),
      ask("Worker RSS increases by 200 MiB while traced live bytes stay flat. What do you measure next?",
        "Check **current** resident memory (not a high-water mark like `ru_maxrss`). Inspect `Private_Dirty` pages, mapped files, thread stacks, and native C allocations. Replay the workload in a fresh worker with native codecs disabled — flat `tracemalloc` cannot distinguish native leaks from fragmentation or copy-on-write loss."),
      ask("A team multiplies one worker’s RSS by 16 and rejects a prefork deployment. Is the estimate defensible?",
        "No — multiplying one worker's RSS by 16 can **count shared copy-on-write pages 16 times**. Sum **PSS** across the parent and all workers, check real container memory, and replay representative traffic that dirties pages (including rolling restarts and peak concurrency).")
    ],[
      ex(1, "Interpret tracemalloc current vs. peak", "Easy",
        "A workload allocates a temporary 10 MB list inside a function, sorts it, and returns a single integer. Right after the function returns, what do `tracemalloc.get_traced_memory()`'s `current` and `peak` values approximately show?",
        "`current` is what is *still live right now*; `peak` remembers the *highest live total* since `start()` or `reset_peak()`.",
        [
          "`current` drops back near **0** (assuming no extra references survived), while `peak` remains at **~10 MB** until `tracemalloc.reset_peak()` is called. Always inspect both — a high `peak` with flat `current` means transient spike, not a leak."
        ]
      ),
      ex(2, "Verify bounded vs. unbounded deque with tracemalloc", "Medium",
        "Modify `window()` from `retention_probe.py` into a self-contained test that compares `deque(maxlen=100)` against `deque()` over 2,000 items of 2 KiB each. Assert that `current` traced bytes stays under 500 KiB for the bounded deque and exceeds 3 MiB for the unbounded deque.",
        "Call `tm.reset_peak()` after warm-up (or start tracing right before the loop) and run `gc.collect()` before reading `tm.get_traced_memory()`.",
        [
          py("deque_mem.py", `
from collections import deque
import gc
import tracemalloc as tm

def measure(maxlen: int | None) -> int:
    q: deque[bytes] = deque(maxlen=maxlen)
    tm.start(4)
    try:
        for i in range(2000):
            q.append(i.to_bytes(8) + bytes(2040))
        gc.collect()
        current, _ = tm.get_traced_memory()
        return current
    finally:
        tm.stop()

bounded = measure(100)
unbounded = measure(None)
print("bounded:", bounded, "unbounded:", unbounded)
assert bounded < 500_000
assert unbounded > 3_000_000
`),
          "Remember to check both **net byte size** and **block count** when hunting real leaks with `after.compare_to(before, \"lineno\")`."
        ]
      ),
      ex(3, "Spot the subtle gc.freeze() cycle trap", "Challenging",
        "Suppose you create a cycle `a <-> b`, call `gc.freeze()`, then delete `a` and `b` and call `gc.collect(2)`. Explain why `a` and `b` remain alive — and what happens if you later call `gc.unfreeze()` and `gc.collect(2)`.",
        "What does `gc.freeze()` do to objects' membership in the normal GC generations?",
        [
          "`gc.freeze()` moves `a` and `b` into the **permanent generation**, which `gc.collect()` skips entirely. Even after `del a, b` drops external references, the cycle's internal refcounts remain `1`, so normal refcounting *and* `gc.collect(2)` both leave it alive. Only after `gc.unfreeze()` moves them back into generation 2 can `gc.collect(2)` break and reclaim the cycle."
        ]
      )
    ],[
      quiz(
        mcq("In `retention_probe.py`, `tracemalloc` reports **current** bytes staying flat across repeated 16 MiB windows, yet process RSS stays near the peak. What is a likely reason?",
          ["`tracemalloc` automatically freezes every deque after 256 items.",
           "`pymalloc` arenas or the OS allocator may retain freed pages, or native code may hold memory outside traced domains.",
           "CPython never frees `bytes` objects until the process exits.",
           "Calling `gc.collect()` doubles RSS on every invocation."],
          1,
          "Freeing a Python object, returning an arena to the OS, and reducing RSS are separate steps — fragmentation, pinned arenas, or untraced native allocations keep RSS high while `tracemalloc` stays flat."),
        mcq("Why does multiplying one prefork worker's RSS by 16 often *overestimate* total container memory?",
          ["`fork()` compresses Python objects by 16x automatically.",
           "Only worker 1 allocates Python objects; the other 15 use swap.",
           "RSS counts shared copy-on-write pages in every worker; PSS divides shared pages proportionally.",
           "`VmRSS` is reported in bits instead of bytes."],
          2,
          "Shared read-only pages (interpreter, stdlib, frozen catalogs) show up inside every worker's RSS. Summing **PSS** prevents counting the same physical page 16 times."),
        mcq("What is the main purpose of calling `gc.freeze()` right before `os.fork()` in a prefork server?",
          ["To make all preloaded dicts and lists deeply immutable.",
           "To compress preloaded objects into `.pyc` bytecode.",
           "To disable reference counting inside child processes.",
           "To stop future cyclic GC scans in child workers from writing GC header metadata onto shared copy-on-write pages."],
          3,
          "`gc.freeze()` moves preloaded objects into the permanent generation so GC traversal does not dirty shared CoW pages. Refcount updates and normal mutations can still dirty pages."),
        mcq("Which memory metric only tracks a **historical high-water mark** and cannot prove how much RAM a process uses *right now*?",
          ["`ru_maxrss`",
           "`VmRSS`",
           "PSS from `/proc/PID/smaps_rollup`",
           "`tracemalloc.get_traced_memory()[0]` (current)"],
          0,
          "`ru_maxrss` records the peak resident set size reached during the process's lifetime (with platform-specific units) and never goes back down.")
      )
    ])
  ]);
})();
