/* Python Field Guide · Module 3 · CPython 3.13
   Use fresh files for each listing. The Cython pair shares a directory.
   Reading map: https://docs.python.org/3.13/library/concurrency.html
   https://docs.python.org/3.13/library/asyncio-task.html
   https://docs.python.org/3.13/library/multiprocessing.shared_memory.html
   https://docs.python.org/3.13/library/tracemalloc.html
   https://docs.python.org/3.13/library/profile.html
   https://numpy.org/doc/stable/user/basics.broadcasting.html
   https://cython.readthedocs.io/en/latest/src/userguide/nogil.html
   https://numba.readthedocs.io/en/stable/user/jit.html */
(() => {
  "use strict";
  const lesson = (...sections) => ({sections});
  const py = (caption, code) => ({caption, lang:"python", code:code.trim()});
  const bash = (caption, code) => ({caption, lang:"bash", code:code.trim()});
  const output = (caption, code) => ({caption, lang:"text", code:code.trim()});
  const cython = (caption, code) => ({caption, lang:"python", code:code.trim()});
  const table = (...rows) => ({table:rows});
  const ask = (question, ...answer) => ({question, answer});
  const note = text => ({note:text});
  const h = heading => ({heading});
  const list = (...items) => ({list:items});
  const steps = (...items) => ({steps:items});
  const takeaway = (...items) => ({takeaway:items.length === 1 ? items[0] : items});
  const glossary = (...pairs) => ({glossary:pairs});
  const ex = (number, title, difficulty, prompt, hint, solution) => ({exercise:{number, title, difficulty, prompt, hint, solution}});
  const quiz = (...items) => ({quiz:items});
  const mcq = (question, options, answer, explanation) => ({question, options, answer, explanation});

  PythonGuide.register(3, [
    // =========================================================================
    // 1. Multithreading
    // =========================================================================
    lesson([
      note("All Module 3 listings are also in `examples/module3/` in the Phase 4 ZIP. Use Python 3.13 and run each file as a standalone program. The numerical examples use NumPy. Native kernels and external profiling tools have separate prerequisites described in their lessons."),
      "A **thread** gives a blocking call its own execution path while sharing the same process memory (heap) with every other thread in that Python program. Think of threads like multiple chefs working in the same kitchen: they share the fridge, pantry, and stove, so they can easily pass bowls around, and when one chef waits 10 minutes for a pot of water to boil, another chef can chop vegetables using the same counter.",
      "That analogy also captures the core limitation on a conventional CPython **GIL build**. If a storage client spends **90 ms waiting** on the network and **10 ms decoding** in Python, another thread can productively run during the 90 ms wait. If all **100 ms are pure Python math**, the GIL allows only one thread to execute Python bytecode at a time, giving little opportunity for parallel speedups inside the same interpreter.",
      "Just as important is separating the **lifetime of a thread** from the **lifetime of a request**. A thread pool can reuse one long-lived worker thread for thousands of different users or tenants. A network connection can safely belong to that worker thread, while an authorization decision, trace ID, or tenant label belongs to **exactly one operation** and must never leak into the next request.",
      glossary(
        ["Thread", "An independent flow of execution inside a process that shares the process's memory space (heap) with sibling threads."],
        ["GIL (Global Interpreter Lock)", "A mutex in conventional CPython builds that allows only one thread to execute Python bytecode at a time. Blocking I/O commonly releases it."],
        ["PyThreadState", "CPython's internal C structure storing runtime state (frame stack, exception state, context) for an attached OS thread."],
        ["threading.local", "A storage helper giving each OS thread its own private attribute dictionary. Reused pool threads retain old values unless cleared."],
        ["ContextVar", "A context-scoped variable whose active value depends on the current execution context rather than the OS thread running it."],
        ["Daemon thread", "A background thread that Python does not wait for at shutdown; it can be terminated abruptly with work still unfinished."]
      )
    ], [
      h("How CPython schedules threads and releases the GIL"),
      "CPython links Python runtime state to each attached OS thread through a `PyThreadState`. It helps to separate two different constraints: **operating-system scheduling** (which thread gets a CPU core) and **GIL ownership** (which thread has permission to execute Python bytecode).",
      steps(
        "A thread starts running Python bytecode while holding the GIL.",
        "When it enters a blocking socket or sleep operation, CPython commonly detaches the thread state and **releases the GIL**.",
        "While the first thread waits on the operating system, another ready thread can acquire the GIL and run Python code.",
        "When the I/O finishes, the first thread must **reacquire the GIL** before resuming Python execution."
      ),
      "Be careful with third-party native (C/C++) extensions: some release the GIL during heavy work, while others hold the GIL straight through a slow operation, stalling every other Python thread.",
      h("Keeping per-request data isolated across reused threads"),
      "When a worker thread is reused across requests, choosing the right state carrier prevents cross-tenant data leaks. In Python 3.13, **do not assume** a plain `Thread` or `ThreadPoolExecutor.submit` automatically copies the caller's `ContextVar` values.",
      table(
        ["State carrier", "Lifetime and propagation", "Failure to test"],
        ["`threading.local`", "Different attribute dictionaries per OS thread. A reused worker keeps its old values.", "Request B inherits request A's tenant."],
        ["`ContextVar`", "Value resolved against the active context. `asyncio` tasks normally copy context at creation.", "An unreset binding remains in the caller."],
        ["`copy_context().run`", "Explicitly enter a snapshot for a synchronous submission. Make one snapshot per submission.", "Entering one `Context` concurrently raises `RuntimeError`."],
        ["`asyncio.to_thread`", "Propagates the active context when its coroutine starts executing.", "Delaying the `await` until after a reset changes the captured value."]
      ),
      "One subtle trap: a context snapshot copies the **bindings** (which variable points to which object), not deep copies of mutable objects. If two contexts bind to the same `list`, mutating that list affects both. Always store **immutable metadata** (like strings, tuples, or frozen dataclasses) in a `ContextVar`."
    ], [
      py("thread_context.py · isolate trace IDs across reused workers", `
from concurrent.futures import Future, ThreadPoolExecutor
from contextvars import ContextVar, copy_context
from threading import local
from time import sleep

trace = ContextVar[str]("trace", default="unbound")
worker = local()

def read_partition(key: str) -> tuple[str, str, int]:
    worker.calls = getattr(worker, "calls", 0) + 1
    sleep(0.002)  # stand-in for a blocking storage read
    return trace.get(), key, worker.calls

def submit(pool: ThreadPoolExecutor, key: str,
           request_id: str) -> Future[tuple[str, str, int]]:
    token = trace.set(request_id)
    try:
        return pool.submit(copy_context().run, read_partition, key)
    finally:
        trace.reset(token)

with ThreadPoolExecutor(max_workers=1, thread_name_prefix="storage") as pool:
    jobs = [submit(pool, "invoices", name) for name in ("r1", "r2")]
    rows = [job.result(timeout=5) for job in jobs]
    assert pool.submit(trace.get).result(timeout=5) == "unbound"
assert rows == [("r1", "invoices", 1), ("r2", "invoices", 2)]
assert trace.get() == "unbound"
print(rows)
`),
      h("Step-by-step walkthrough"),
      steps(
        "We define a `ContextVar` named `trace` (defaulting to `\"unbound\"`) for **per-request** metadata and a `threading.local()` object named `worker` for **per-thread** state.",
        "In `submit(...)`, `trace.set(request_id)` binds the new ID and returns a reset `token`. We then call `copy_context().run` through `pool.submit(...)` so the worker receives a fresh snapshot containing that request's `trace`.",
        "The `finally: trace.reset(token)` restores the submitting thread's previous `trace` immediately after scheduling, before the worker even has to finish.",
        "Setting `max_workers=1` **forces** the same OS thread to handle both `\"r1\"` and `\"r2\"`. Notice `worker.calls` increments from `1` to `2` (because thread-local state persists on the reused worker), while `trace.get()` returns `\"r1\"` then `\"r2\"` (isolated per request).",
        "A final plain `pool.submit(trace.get)` confirms the worker thread itself is still `\"unbound\"` after both jobs complete, and the main thread is also `\"unbound\"`."
      ),
      "Try repeating this with `max_workers=4` and checking each `(trace, key)` mapping rather than assuming a single global `worker.calls` count. In a real storage client, also pass explicit connect and read deadlines to the underlying socket or client call."
    ], [
      h("Common beginner mistakes"),
      list(
        "**Relying on daemon threads for real work:** Daemon threads can be abandoned mid-write when Python exits. For work that must finish cleanly, use a non-daemon thread, signal a `threading.Event`, unblock pending reads with finite deadlines, and call `join(timeout=...)`.",
        "**Forgetting to check `is_alive()` after a timed `join()`:** Calling `thread.join(timeout=5)` returns `None` whether the thread finished or timed out. Always inspect `thread.is_alive()` before declaring shutdown successful.",
        "**Assuming `future.result(timeout=...)` cancels a running thread:** A timeout only stops the *caller* from waiting. Python cannot forcibly kill a running thread, and exiting a `with ThreadPoolExecutor(...)` block still waits for running tasks to finish. Put timeouts inside the blocking I/O operation itself.",
        "**Letting thread-local clients retain credentials:** Reusing a connection pool or `threading.local` client is great for performance, but storing user tokens or tenant headers on it can leak credentials across tenants."
      ),
      h("Trade-offs"),
      list(
        "**More threads ≠ more throughput:** Every thread adds stack memory, context-switching cost, and contention on shared dependencies like connection pools or rate-limited APIs.",
        "**Manual context snapshots add boilerplate:** `copy_context().run` creates a small object per submission, which is negligible for I/O calls but worth keeping tidy behind a small helper function like `submit()`."
      )
    ], [
      takeaway(
        "Use threads when work spends most of its time **waiting on blocking I/O**; on conventional GIL builds, pure Python CPU work gains little from multithreading.",
        "Separate **worker lifetime** (`threading.local`) from **request lifetime** (`ContextVar` + a fresh `copy_context().run` snapshot per submission).",
        "Timeouts on `Future.result()` or `Thread.join()` do not stop running threads—always enforce finite deadlines inside the blocking calls and check `is_alive()` on shutdown."
      ),
      ask("Throughput rose with 16 threads and collapsed with 128. What do you measure first?",
        "Measure each stage separately: **executor queue delay**, **connection checkout time**, **upstream latency**, and **Python CPU usage**. Often a fixed connection pool or rate limit means extra threads simply pile up in a more expensive queue. Cap concurrency at the bottleneck dependency and compare tail latency under a fixed load."),
      ask("Why does a logging context disappear with run_in_executor after working with to_thread?",
        "`asyncio.to_thread` captures and propagates the active context automatically when its coroutine begins running, whereas lower-level executor submissions do not guarantee the same propagation. Capture a snapshot with `copy_context()` in the submitting task and invoke the blocking callable with `ctx.run(...)`. Test both concurrent requests and worker reuse.")
    ], [
      ex(1, "Isolate mutable request tags safely", "Easy",
        "Why is storing a plain `list` of tags inside a `ContextVar` risky when calling `copy_context().run(...)`, and what one-line change makes it safe for worker reuse?",
        "Remember what `copy_context()` actually copies: does it clone the objects inside variables, or only the variable bindings?",
        [
          "Calling `copy_context()` copies the **mapping of variables to objects** (bindings), not the mutable objects themselves. If the caller later calls `tags.append(\"extra\")`, the worker thread reading that `ContextVar` sees the mutation too.",
          py("safe_tags.py · store immutable metadata in ContextVar", `
from contextvars import ContextVar, copy_context

tags_var: ContextVar[tuple[str, ...]] = ContextVar("tags", default=())

def read_tags() -> tuple[str, ...]:
    return tags_var.get()

token = tags_var.set(("tenant-a", "read"))
try:
    ctx = copy_context()
finally:
    tags_var.reset(token)

assert ctx.run(read_tags) == ("tenant-a", "read")
assert tags_var.get() == ()
`),
          "Store an immutable `tuple[str, ...]` (or a frozen dataclass) and replace the binding with `set(...)` instead of mutating a shared list in place."
        ]),
      ex(2, "Graceful non-daemon worker shutdown", "Medium",
        "Write a small worker loop that reads a `threading.Event` called `stop_event`, does brief simulated work, shuts down cleanly without leaving a daemon thread behind, and verifies termination using `is_alive()`.",
        "Use `stop_event.wait(timeout=...)` inside the loop instead of `time.sleep(...)` so signaling the event wakes the worker immediately.",
        [
          py("clean_worker.py · signal, join, and verify shutdown", `
from threading import Event, Thread

stop_event = Event()
completed = 0

def worker() -> None:
    global completed
    while not stop_event.is_set():
        completed += 1
        stop_event.wait(timeout=0.01)

t = Thread(target=worker, name="bg-worker", daemon=False)
t.start()
stop_event.wait(timeout=0.05)
stop_event.set()
t.join(timeout=2.0)
assert not t.is_alive(), "worker failed to exit within deadline"
print("clean exit after", completed, "iterations")
`),
          "Using `stop_event.wait(timeout=0.01)` wakes up as soon as `stop_event.set()` is called rather than sleeping blindly. Because `join(timeout=...)` always returns `None`, `assert not t.is_alive()` is what actually confirms the thread exited."
        ]),
      ex(3, "Multi-worker context leak detector", "Challenging",
        "Extend the idea of `thread_context.py` to submit 20 requests across a `ThreadPoolExecutor(max_workers=4)`, where each request has a unique `request_id` (`\"req-0\"` .. `\"req-19\"`) and a tiny random or staggered sleep. Verify that every result matches its exact submitted `request_id` and that none of the worker threads retain any leftover `trace` binding afterwards.",
        "Record `(request_id, job)` pairs, wait for all jobs, then run a quick check task on the pool (or check inside the worker after resetting) to confirm `trace.get() == \"unbound\"`. Keep in mind `copy_context()` must be created **once per submission**.",
        [
          py("leak_check.py · verify zero cross-request context leakage", `
from concurrent.futures import Future, ThreadPoolExecutor
from contextvars import ContextVar, copy_context
from time import sleep

trace = ContextVar[str]("trace", default="unbound")

def handle(idx: int) -> tuple[int, str]:
    sleep(0.001 * ((idx % 3) + 1))
    return idx, trace.get()

def submit(pool: ThreadPoolExecutor, idx: int) -> Future[tuple[int, str]]:
    req_id = f"req-{idx}"
    token = trace.set(req_id)
    try:
        ctx = copy_context()  # fresh snapshot per submission
        return pool.submit(ctx.run, handle, idx)
    finally:
        trace.reset(token)

with ThreadPoolExecutor(max_workers=4) as pool:
    jobs = [(i, submit(pool, i)) for i in range(20)]
    for i, job in jobs:
        got_idx, got_id = job.result(timeout=5)
        assert got_idx == i and got_id == f"req-{i}"
    # Verify workers still see the default binding after all requests
    checks = [pool.submit(lambda: (sleep(0.002), trace.get())[1]) for _ in range(4)]
    assert all(c.result(timeout=5) == "unbound" for c in checks)
assert trace.get() == "unbound"
print("all 20 requests isolated across 4 workers")
`),
          "Creating a separate `copy_context()` per call guarantees two workers never try to enter the same `Context` simultaneously (which raises `RuntimeError`). Because `ctx.run` exits the context as soon as `handle` returns, every worker thread reverts cleanly to `\"unbound\"`."
        ])
    ], [
      quiz(
        mcq(
          "On a conventional CPython 3.13 GIL build, which workload benefits most from adding threads?",
          [
            "Sorting 10 million integers in pure Python.",
            "Computing SHA-256 hashes in a tight pure-Python loop with no I/O.",
            "Fetching 50 independent web endpoints where each call spends 90 ms waiting on the network.",
            "Running recursive Fibonacci across 8 CPU cores."
          ],
          2,
          "Blocking network I/O commonly releases the GIL while waiting, allowing other threads to make progress during the 90 ms wait. Pure Python CPU loops contend for the GIL."
        ),
        mcq(
          "What happens if you pass the **same** `Context` object from a single `copy_context()` call to two concurrent worker threads?",
          [
            "Entering the same `Context` concurrently raises a `RuntimeError`.",
            "Python automatically clones it for the second thread.",
            "The second thread waits silently until the first finishes.",
            "The variables merge using last-write-wins semantics."
          ],
          0,
          "A `Context` instance can only be entered by one thread at a time; entering the same snapshot concurrently raises `RuntimeError`. Always call `copy_context()` once per submission."
        ),
        mcq(
          "A caller runs `job.result(timeout=0.5)` on a thread-pool `Future` and catches `TimeoutError`. What is the state of the worker thread?",
          [
            "The worker thread is immediately terminated by CPython.",
            "The worker thread receives a `CancelledError` at the next line.",
            "The executor automatically destroys and replaces the worker thread.",
            "The worker thread keeps running until its blocking call returns or hits its own deadline."
          ],
          3,
          "A timeout on `Future.result()` only stops the caller from waiting; Python cannot forcibly stop a running thread. Always configure deadlines on the blocking I/O call itself."
        ),
        mcq(
          "Why is `worker.calls` safe to store in `threading.local()` while a user's `request_id` belongs in a `ContextVar`?",
          [
            "`threading.local()` is read-only inside thread pools.",
            "`threading.local()` is tied to the OS thread's lifetime (which gets reused), whereas a `ContextVar` snapshot scopes state to a single logical operation.",
            "`ContextVar` objects are automatically encrypted across tenants.",
            "`threading.local()` is shared across all threads while `ContextVar` is process-wide."
          ],
          1,
          "A pooled thread handles many requests over its lifetime, so `threading.local()` is appropriate for per-worker state like counters or reusable connections, while `ContextVar` isolates per-request values."
        )
      )
    ]),

    // =========================================================================
    // 2. Multiprocessing
    // =========================================================================
    lesson([
      "A **process** gives CPU-heavy Python work its own separate interpreter, GIL, and private memory address space. Using our kitchen analogy: instead of adding more chefs to one crowded kitchen, multiprocessing builds a second kitchen down the hall. Both kitchens can cook completely in parallel—zero fighting over the same stove—but every ingredient and finished dish has to be boxed up and carried between them.",
      "That shipping cost is **IPC (inter-process communication)**. If transforming a chunk of data takes **2 ms**, moving it across a process pool can actually be *slower* if serializing (pickling) and copying the input takes **5 ms each way**.",
      "The key design principle is to **separate the control plane from the data plane**. Sending a short name, a shape, and a slice range `(start, stop)` between processes is nearly free. Large read-only datasets can sit in **shared memory** while workers read their slice and return only tiny summary results (like a subtotal). Just make sure the owner of the shared memory keeps it alive until every reader has finished.",
      glossary(
        ["Process", "An OS-level execution unit with its own private memory space and its own Python interpreter and GIL."],
        ["IPC (Inter-Process Communication)", "Mechanisms like pipes, queues, sockets, or shared memory used to pass data or signals between separate processes."],
        ["Pickle", "Python's built-in serialization format used by `multiprocessing` to turn objects into bytes and reconstruct them in another process. Safe only for trusted inputs."],
        ["spawn / fork / forkserver", "The three ways `multiprocessing` starts a child process, differing in whether the child starts fresh or inherits parent memory."],
        ["SharedMemory", "A named region of OS memory that multiple processes can map directly into their address spaces without copying large payloads through pipes."],
        ["Control plane vs. data plane", "Sending small metadata (offsets, region names) over queues/pipes while keeping large bulk bytes in shared storage."]
      )
    ], [
      h("Choosing how child processes start"),
      "Start-method defaults differ by operating system and Python version. Query `multiprocessing.get_all_start_methods()` and select a context explicitly (for example `get_context(\"spawn\")`) so your code behaves reproducibly everywhere. Libraries should accept a context argument rather than changing the global default.",
      table(
        ["Start method", "Initial state", "Operational consequence"],
        ["`spawn`", "Starts a fresh interpreter and reconstructs work by importing modules and unpickling arguments.", "Portable across OSes. Guard the entry point with `if __name__ == \"__main__\":` and keep callables importable. Startup can dominate short jobs."],
        ["`fork`", "On supported POSIX hosts, inherits a copy-on-write view of the parent. Only the calling thread survives.", "Inherited locks, file descriptors, and native thread pools may be stuck or inconsistent. Avoid forking multithreaded parents."],
        ["`forkserver`", "On supported POSIX systems, asks a dedicated clean server process to fork a child.", "Avoids inheriting much of the application process. Preloaded modules and server state still matter."]
      ),
      h("How queues and shared memory actually move bytes"),
      list(
        "**`multiprocessing.Queue`:** Normally pickles each item and uses a background feeder thread to push bytes over a pipe. Mutating a mutable object right after calling `put()` can race with serialization. `ProcessPoolExecutor` also serializes tasks even when workers were forked.",
        "**`SharedMemory` handles:** `SharedMemory` exposes a `memoryview` (`.buf`) over a named region. Calling `close()` releases only **this process's handle**. Calling `unlink()` requests deletion of the underlying named object and must happen from a **single owner**.",
        "**Platform differences and Python 3.13:** On Windows, the OS deletes the region after the last handle closes. On POSIX, Python 3.13 adds a `track` parameter for resource tracking. Independently launched processes can have separate resource trackers, so the first process to exit may unlink the name too soon if tracking isn't managed deliberately."
      )
    ], [
      py("shared_scan.py · distribute offsets instead of copying the payload", `
from concurrent.futures import ProcessPoolExecutor
from multiprocessing import get_context
from multiprocessing.shared_memory import SharedMemory

def subtotal(name: str, start: int, stop: int) -> int:
    region = SharedMemory(name=name)
    try:
        with region.buf[start:stop] as view:
            return sum(view)
    finally:
        region.close()

def main() -> None:
    data = bytes(range(256)) * 4096
    region = SharedMemory(create=True, size=len(data))
    try:
        region.buf[:len(data)] = data
        mid = len(data) // 2
        with ProcessPoolExecutor(max_workers=2,
                                 mp_context=get_context("spawn")) as pool:
            jobs = [pool.submit(subtotal, region.name, lo, hi)
                    for lo, hi in ((0, mid), (mid, len(data)))]
            total = sum(job.result(timeout=20) for job in jobs)
        assert total == sum(data)
        print(len(data), total)
    finally:
        try:
            region.close()
        finally:
            region.unlink()

if __name__ == "__main__":
    main()
`),
      h("Step-by-step walkthrough"),
      steps(
        "The parent allocates a **1 MiB** (`256 * 4096` bytes) `SharedMemory` segment once and copies `data` into `region.buf`.",
        "Instead of sending 1 MiB to each worker, it sends only three tiny values: the region's `name` string, a `start` offset, and a `stop` offset.",
        "Each spawned worker opens the existing region by name, wraps its slice in `with region.buf[start:stop] as view:` so the memoryview is released immediately, sums the bytes, and calls `region.close()` (never `unlink()`!).",
        "The `with ProcessPoolExecutor(...)` context manager exits and waits for both workers to finish **before** the parent runs its `finally` block to `close()` and then `unlink()` the segment.",
        "The output prints `1048576 133693440`, matching `sum(data)`."
      ),
      "Always run this as a standalone file (`if __name__ == \"__main__\":`). Note that this listing teaches **ownership and IPC**, not a raw throughput win for a tiny 1 MiB sum. Always benchmark a serial baseline against both cold and warm pools across several payload sizes."
    ], [
      h("Common beginner mistakes"),
      list(
        "**Forgetting the `if __name__ == \"__main__\":` guard under `spawn`:** Each spawned child re-imports your main script. Without the guard, children recursively spawn more children until your machine runs out of memory or raises `RuntimeError`.",
        "**Unpickling untrusted data:** `pickle` can execute arbitrary code during deserialization. Only use `multiprocessing` queues/executors between trusted processes.",
        "**Treating shared bytes as typed objects:** Raw shared memory carries no length, `dtype`, byte order, shape, or stride metadata—and no transactions. Communicate metadata explicitly, validate bounds before slicing, and synchronize or partition any writes.",
        "**Deadlocking on a full result queue:** Calling `join()` on a child process that is blocked trying to flush a large item into a pipe hangs forever if the parent stopped draining the queue. Consume expected results before joining."
      ),
      h("Trade-offs"),
      list(
        "**Startup vs. parallelism:** `spawn` is safer and portable, especially with multithreaded apps, but starting fresh interpreters has noticeable overhead. Reuse a long-lived pool for repeated batches.",
        "**False sharing on mutable writes:** Even when workers write to *different* counters in shared memory, if those counters sit on the same CPU cache line, cores bounce the cache line back and forth and slow down.",
        "**Resource tracker safety:** Do not turn off resource tracking unless another explicit owner reliably cleans up after crashes."
      )
    ], [
      takeaway(
        "Use processes to achieve true multi-core parallelism for **CPU-bound Python** when tasks are large enough to outweigh startup and IPC overhead.",
        "Keep large read-only inputs in **shared memory** and send only lightweight **control metadata** (region name, offsets, shapes) through the executor.",
        "Explicitly choose a start method (`spawn` is safest and portable), guard entry points with `if __name__ == \"__main__\":`, and ensure **one owner** calls `unlink()` after all workers finish."
      ),
      ask("A notebook process pool works on one Linux host and fails after moving to spawn. What should change?",
        "Linux defaults can hide `spawn` requirements when `fork` is used. Move worker functions and classes into an importable `.py` module, put process startup behind `if __name__ == \"__main__\":`, and pass serializable configuration instead of live clients or sockets. Add a standalone `spawn` integration test to CI."),
      ask("A 500 MiB payload is sent to each of eight workers for every batch. Where is the likely bottleneck?",
        "Copying 500 MiB × 8 = 4 GiB per batch through pickle/pipes will usually dominate runtime. Measure **serialization**, **transport**, **deserialization**, and **actual computation** separately. Place the immutable dataset in shared memory or a memory-mapped file and pass slice ranges, accounting for the initial copy, cleanup, memory bandwidth, and worker startup.")
    ], [
      ex(1, "Slice partitioning helper", "Easy",
        "Write a pure function `partition_ranges(total: int, chunks: int) -> list[tuple[int, int]]` that splits a buffer of length `total` into `chunks` contiguous, non-overlapping `(start, stop)` ranges covering every byte exactly once—even when `total` is not evenly divisible by `chunks`.",
        "Use `divmod(total, chunks)` to get the base chunk size and remainder, giving the first `remainder` chunks one extra byte.",
        [
          py("partition_ranges.py · even contiguous byte slices", `
def partition_ranges(total: int, chunks: int) -> list[tuple[int, int]]:
    if total < 0 or chunks < 1:
        raise ValueError("invalid size or chunk count")
    base, extra = divmod(total, chunks)
    ranges: list[tuple[int, int]] = []
    start = 0
    for i in range(chunks):
        size = base + (1 if i < extra else 0)
        ranges.append((start, start + size))
        start += size
    return ranges

assert partition_ranges(10, 3) == [(0, 4), (4, 7), (7, 10)]
assert partition_ranges(2, 4) == [(0, 1), (1, 2), (2, 2), (2, 2)]
print(partition_ranges(10, 3))
`),
          "Every slice meets the previous slice with zero gaps and zero overlaps. You can skip empty `(x, x)` ranges before submitting jobs to avoid unnecessary IPC."
        ]),
      ex(2, "Parallel byte threshold counter", "Medium",
        "Adapt `shared_scan.py` so each spawned worker counts how many bytes in its slice are greater than or equal to a `threshold` integer (e.g., `200`). Verify the total matches a single-process calculation on `bytes(range(256)) * 2048`.",
        "Inside `subtotal`, replace `sum(view)` with `sum(1 for b in view if b >= threshold)` and pass `threshold` as an extra picklable argument to `pool.submit`.",
        [
          py("shared_count.py · count bytes >= threshold across spawned workers", `
from concurrent.futures import ProcessPoolExecutor
from multiprocessing import get_context
from multiprocessing.shared_memory import SharedMemory

def count_at_least(name: str, start: int, stop: int, threshold: int) -> int:
    region = SharedMemory(name=name)
    try:
        with region.buf[start:stop] as view:
            return sum(1 for b in view if b >= threshold)
    finally:
        region.close()

def main() -> None:
    data = bytes(range(256)) * 2048
    region = SharedMemory(create=True, size=len(data))
    try:
        region.buf[:len(data)] = data
        mid = len(data) // 2
        with ProcessPoolExecutor(max_workers=2,
                                 mp_context=get_context("spawn")) as pool:
            jobs = [pool.submit(count_at_least, region.name, lo, hi, 200)
                    for lo, hi in ((0, mid), (mid, len(data)))]
            total = sum(job.result(timeout=20) for job in jobs)
        expected = (256 - 200) * 2048
        assert total == expected
        print("count >= 200:", total)
    finally:
        try:
            region.close()
        finally:
            region.unlink()

if __name__ == "__main__":
    main()
`),
          "Each worker receives only 4 tiny arguments (`name`, `start`, `stop`, `threshold`). The parent stays the sole owner responsible for calling `unlink()` after the executor closes."
        ]),
      ex(3, "Shared-memory worker cleanup on error", "Challenging",
        "Write a version of `shared_scan.py` where one worker deliberately raises `ValueError(\"corrupt slice\")` if `start > 0`. Confirm that (a) the exception propagates cleanly to the caller, (b) the worker still closes its `SharedMemory` handle, and (c) the parent still closes and unlinks the segment without leaking.",
        "Keep `region.close()` inside each worker's `finally` block, and keep the parent's `close()`/`unlink()` inside nested `finally` blocks *outside* the `with ProcessPoolExecutor(...)` block. Catch `ValueError` outside the pool block or inside the `try` block to assert it arrived.",
        [
          py("shared_error.py · exception-safe shared memory lifetime", `
from concurrent.futures import ProcessPoolExecutor
from multiprocessing import get_context
from multiprocessing.shared_memory import SharedMemory

def faulty_scan(name: str, start: int, stop: int) -> int:
    region = SharedMemory(name=name)
    try:
        if start > 0:
            raise ValueError("corrupt slice")
        with region.buf[start:stop] as view:
            return sum(view)
    finally:
        region.close()

def main() -> None:
    data = bytes([1, 2, 3, 4])
    region = SharedMemory(create=True, size=len(data))
    seg_name = region.name
    caught = False
    try:
        region.buf[:len(data)] = data
        try:
            with ProcessPoolExecutor(max_workers=2,
                                     mp_context=get_context("spawn")) as pool:
                jobs = [pool.submit(faulty_scan, seg_name, 0, 2),
                        pool.submit(faulty_scan, seg_name, 2, 4)]
                for job in jobs:
                    job.result(timeout=10)
        except ValueError as exc:
            assert str(exc) == "corrupt slice"
            caught = True
    finally:
        try:
            region.close()
        finally:
            region.unlink()
    assert caught
    print("error propagated and segment unlinked:", seg_name)

if __name__ == "__main__":
    main()
`),
          "Because both worker and parent wrap their handles in `try/finally`, an exception inside a worker cannot leak either the worker's handle or the parent's named segment."
        ])
    ], [
      quiz(
        mcq(
          "A function transforms a 200 KB input in 1.5 ms, and pickling + transferring it to a worker pool takes 4 ms each way. What happens if you move it to a `ProcessPoolExecutor` with 2 workers?",
          [
            "It always runs 2× faster because two cores execute simultaneously.",
            "Python automatically disables pickling for small payloads.",
            "It uses shared memory automatically under `spawn`.",
            "It can become **slower** than serial execution because IPC (8 ms round-trip) outweighs the 1.5 ms computation."
          ],
          3,
          "Multiprocessing only wins when computation work is large enough to amortize serialization and transport overhead."
        ),
        mcq(
          "Why is `fork` dangerous inside a multithreaded parent process?",
          [
            "`fork` refuses to copy integers and strings.",
            "Only the calling thread survives in the child, so locks held by vanished threads can stay permanently locked and native thread pools can be left inconsistent.",
            "`fork` disables exception handling in the child.",
            "`fork` shares the GIL between parent and child."
          ],
          1,
          "When a multithreaded process forks, other threads disappear in the child while their locks and internal state remain frozen as they were at fork time."
        ),
        mcq(
          "In `shared_scan.py`, why do worker processes call `region.close()` while only the parent calls `region.unlink()`?",
          [
            "`close()` releases only that process's local handle; `unlink()` requests deletion of the shared object name, which needs a single owner after all readers finish.",
            "Workers do not have permission to import `unlink`.",
            "`close()` deletes the segment only on Linux.",
            "`unlink()` copies the result back to the parent."
          ],
          0,
          "Every process opening a `SharedMemory` segment should call `close()` when done; only the single designated owner should call `unlink()` once all workers have exited."
        ),
        mcq(
          "What happens if you mutate a Python `dict` immediately after passing it to `multiprocessing.Queue.put(d)`?",
          [
            "It is guaranteed to be safe because `put()` blocks until bytes reach the child.",
            "The dict becomes permanently immutable.",
            "It can race with the queue's background feeder thread that pickles the object asynchronously.",
            "The child receives both the old and new versions automatically."
          ],
          2,
          "`multiprocessing.Queue` commonly uses a feeder thread to serialize items through a pipe, so mutating an object right after `put()` can corrupt the serialized snapshot."
        )
      )
    ]),

    // =========================================================================
    // 3. AsyncIO
    // =========================================================================
    lesson([
      "**AsyncIO** lets a **single thread** juggle thousands of concurrent I/O operations using **cooperative multitasking**. Picture one skilled barista taking orders from a long line: when an espresso shot takes 25 seconds to pull, the barista doesn't stare frozen at the machine—they turn around, steam milk, and start the next customer's pour-over, then come right back when the shot finishes.",
      "Three core objects make this work: a **coroutine** describes the pausable computation, a **Task** schedules and drives it on the event loop, and a **Future** represents a result that will arrive later. Crucially, merely calling an `async def` function returns a coroutine object—it **does not start running** until you `await` it or wrap it in a task.",
      "Modern Python 3.11+ encourages **structured concurrency** via `asyncio.TaskGroup`. Think of a `TaskGroup` as a parent scope that clearly owns every child task created inside it: the block refuses to exit until every child finishes or finishes cleaning up, and if one child fails, siblings are cancelled automatically instead of leaking into the background.",
      "Use the interactive timeline below to compare how a blocking loop, GIL threads, free-threaded Python, and async tasks schedule two jobs (`A` and `B`).",
      {lab: "schedule"},
      glossary(
        ["Coroutine", "A pausable computation created by calling an `async def` function. It does not execute until awaited or scheduled in a Task."],
        ["Task", "An `asyncio` wrapper that schedules a coroutine on an event loop and tracks its execution, result, or cancellation."],
        ["Future", "A low-level placeholder object representing a result or exception that will be set later."],
        ["TaskGroup", "A structured concurrency context manager that waits for all child tasks and cancels remaining siblings if one raises an ordinary exception."],
        ["CancelledError", "A `BaseException` subclass injected into a task when cancellation is requested. Clean up in `finally` and let it propagate."],
        ["shield()", "A wrapper that protects an inner awaitable from cancellation through that `await`, while still allowing the outer caller to cancel."]
      )
    ], [
      h("How tasks suspend, cancel, and propagate failures"),
      "An `asyncio.Task` runs one step at a time on its event loop. When it hits `await` on an **unfinished** `Future`, the task pauses and registers a wakeup callback for when that `Future` completes. Note that `await` on an already-ready result can continue immediately inline—so `await` alone is **not** a fairness guarantee.",
      table(
        ["Control", "Behavior to design around"],
        ["`task.cancel()`", "Requests delivery of `CancelledError` at a future suspension point. Cleanup code can delay termination."],
        ["`asyncio.timeout`", "Cancels the current task on deadline and converts *its own* cancellation into `TimeoutError` when exiting the context. Catch `TimeoutError` **outside** the `async with` block."],
        ["`TaskGroup`", "An ordinary child failure cancels remaining children, waits for cleanup, and groups non-cancellation failures in an `ExceptionGroup`. `KeyboardInterrupt` and `SystemExit` have special handling."],
        ["`gather` (defaults)", "Propagates the first exception to its waiter, while other submitted tasks **may keep running** in the background."],
        ["`shield(task)`", "Insulates the inner task from cancellation through that `await`. The caller can still receive `CancelledError`."]
      ),
      "Because `CancelledError` derives from **`BaseException`** (not `Exception`), a normal `except Exception:` won't catch it—which is intentional. Always use `finally:` to release resources, and if you do catch `CancelledError` for logging, **re-raise it** so `TaskGroup` and `asyncio.timeout` keep working properly. In Python 3.13, `TaskGroup` also improved its handling of simultaneous internal and external cancellations."
    ], [
      h("Example 1 · Fail-fast structured concurrency with TaskGroup"),
      py("fail_fast.py · prove that failure waits for sibling cleanup", `
import asyncio

class InvalidPartition(Exception):
    pass

async def consume(ready: asyncio.Event, released: asyncio.Event) -> None:
    try:
        ready.set()
        await asyncio.Event().wait()
    finally:
        released.set()

async def validate(ready: asyncio.Event) -> None:
    await ready.wait()
    raise InvalidPartition("missing offset")

async def main() -> None:
    ready, released = asyncio.Event(), asyncio.Event()
    seen: list[str] = []
    async with asyncio.timeout(3):
        try:
            async with asyncio.TaskGroup() as group:
                group.create_task(consume(ready, released), name="consumer")
                group.create_task(validate(ready), name="validator")
        except* InvalidPartition as failures:
            seen.extend(str(exc) for exc in failures.exceptions)
    assert released.is_set() and seen == ["missing offset"]
    print(seen, "consumer released")

asyncio.run(main())
`),
      steps(
        "`ready` guarantees `consume` enters its `try ... finally` block **before** `validate` raises `InvalidPartition`.",
        "When `validate` fails, `TaskGroup` cancels its sibling `consumer` and **waits** for `consumer`'s `finally:` block to run `released.set()`.",
        "`except* InvalidPartition` catches the matching exception subgroup inside the `ExceptionGroup` raised by the group. Any unrelated exception during cleanup would still propagate.",
        "The outer `asyncio.timeout(3)` guards against a broken test hanging forever."
      ),
      h("Example 2 · Protecting work from an impatient caller"),
      py("shielded_receipt.py · keep ownership after an impatient waiter leaves", `
import asyncio

async def wait_for_receipt(receipt: asyncio.Future[str],
                           started: asyncio.Event) -> str:
    started.set()
    return await asyncio.shield(receipt)

async def main() -> None:
    loop = asyncio.get_running_loop()
    receipt: asyncio.Future[str] = loop.create_future()
    started = asyncio.Event()
    waiter = asyncio.create_task(wait_for_receipt(receipt, started))
    await started.wait()
    waiter.cancel()
    try:
        await waiter
    except asyncio.CancelledError:
        assert not receipt.cancelled()
    receipt.set_result("committed")
    print(await receipt)

asyncio.run(main())
`),
      "Here the supervisor (`main`) keeps ownership of `receipt` even after `waiter` is cancelled. Because of `asyncio.shield(receipt)`, cancelling `waiter` throws `CancelledError` inside `waiter` **without** cancelling `receipt`. In production, always keep a **strong reference** to shielded work and observe its eventual result (or exception) even if the original client disconnected."
    ], [
      h("Common beginner mistakes"),
      list(
        "**Swallowing `CancelledError`:** Catching `CancelledError` and returning a fallback value breaks both `TaskGroup` shutdown and `asyncio.timeout` deadlines.",
        "**Catching `TimeoutError` inside `async with asyncio.timeout(...)`:** Inside the block, the raised exception is `CancelledError`. It is converted into `TimeoutError` only as the `async with` block exits.",
        "**Treating `asyncio.shield()` as durability:** Shielding only protects against cancellation through that `await`. Direct cancellation of the inner task, process crashes, or closing the event loop will still stop it.",
        "**Spawning a million tasks guarded by a semaphore:** A semaphore limits *active* work, not *allocated* tasks. Creating 1,000,000 task objects still eats gigabytes of RAM. Use a **bounded queue** and a fixed pool of worker tasks instead—and bound total bytes as well as item count."
      ),
      h("Trade-offs"),
      list(
        "**Ambiguous remote timeouts:** Timing out while waiting for a payment API does not guarantee the server rolled it back. Use stable idempotency keys and reconcile state before retrying non-idempotent actions.",
        "**`TaskGroup` vs. `gather`:** `TaskGroup` prevents orphan tasks and enforces clean error boundaries, whereas `gather` can leave siblings running if you don't manually cancel them."
      )
    ], [
      takeaway(
        "Calling an `async def` function only creates a coroutine—it runs only when awaited or scheduled as a `Task`.",
        "Prefer **`asyncio.TaskGroup`** for structured concurrency so sibling tasks are cancelled and cleaned up before the scope exits.",
        "Cancellation is cooperative (`CancelledError` is a `BaseException`). Clean up in `finally:`, never swallow it, and bound huge workloads with a fixed worker group and bounded queue."
      ),
      ask("One enrichment service failed. Should the group cancel all other calls?",
        "Decide up front which fields are **required** and which are **optional**. Let required failures propagate so `TaskGroup` fails fast. For optional enrichment calls, catch only the *expected* operational exceptions inside that child task and return a typed degraded result—while still letting `CancelledError` propagate. Keep the whole call under one end-to-end deadline."),
      ask("A client times out at 500 ms, but cleanup finishes at 800 ms. Is the timeout defective?",
        "No—cancellation is cooperative. At 500 ms, `asyncio.timeout` initiates cancellation, after which `finally:` blocks still run to close connections or flush state. Measure **scheduling lag** and **cleanup duration** separately, keep cleanup bounded, and use external supervision when hard termination is required.")
    ], [
      ex(1, "Spot the misplaced TimeoutError handler", "Easy",
        "The snippet below tries to return `\"fallback\"` when `slow()` exceeds 50 ms, but it crashes with `CancelledError` or lets `TimeoutError` escape. Fix it and explain why.",
        "Where does `asyncio.timeout` convert `CancelledError` into `TimeoutError`—inside the block or when exiting it?",
        [
          py("timeout_bug.py · catch TimeoutError outside async with", `
import asyncio

async def slow() -> str:
    await asyncio.sleep(5)
    return "ok"

async def fetch() -> str:
    try:
        async with asyncio.timeout(0.05):
            return await slow()
    except TimeoutError:
        return "fallback"

print(asyncio.run(fetch()))
`),
          "If `try / except TimeoutError` sits **inside** `async with asyncio.timeout(...)`, `slow()` raises `CancelledError` (not `TimeoutError`). Placing `try / except TimeoutError` **outside** the `async with` block lets the timeout context manager translate its own cancellation into `TimeoutError`."
        ]),
      ex(2, "Optional child inside a TaskGroup", "Medium",
        "Write an `async def main()` using `asyncio.TaskGroup` that runs two tasks: `required_profile()` (returns `\"alice\"`) and `optional_recommendations()` (raises `ConnectionError`). Ensure the program still succeeds with `profile=\"alice\"` and `recs=[]`, **without** swallowing `CancelledError`.",
        "Handle only `ConnectionError` inside `optional_recommendations` (or a small wrapper coroutine) before it reaches the `TaskGroup`.",
        [
          py("optional_child.py · degrade gracefully without breaking cancellation", `
import asyncio

async def required_profile() -> str:
    await asyncio.sleep(0.01)
    return "alice"

async def optional_recommendations() -> list[str]:
    try:
        await asyncio.sleep(0.01)
        raise ConnectionError("recs service down")
    except ConnectionError:
        return []

async def main() -> tuple[str, list[str]]:
    async with asyncio.TaskGroup() as group:
        profile_task = group.create_task(required_profile())
        recs_task = group.create_task(optional_recommendations())
    return profile_task.result(), recs_task.result()

print(asyncio.run(main()))
`),
          "Catching the specific expected exception (`ConnectionError`) inside the optional child prevents it from tearing down the whole `TaskGroup`, while `CancelledError` (a `BaseException`) still propagates normally if a parent deadline fires."
        ]),
      ex(3, "Bounded worker pool with asyncio.Queue", "Challenging",
        "Instead of spawning 1,000 tasks at once, process `range(1000)` using a bounded `asyncio.Queue(maxsize=10)` and a `TaskGroup` running exactly `4` worker tasks. Collect the sum of squares (`x * x`) and verify it equals `sum(x * x for x in range(1000))`.",
        "Create a producer task that puts all items plus one `None` sentinel per worker (or call `queue.join()` and cancel workers). A `None` sentinel per worker is clean and explicit inside `TaskGroup`.",
        [
          py("bounded_async.py · fixed workers with bounded queue", `
import asyncio

async def main() -> None:
    queue: asyncio.Queue[int | None] = asyncio.Queue(maxsize=10)
    totals = [0] * 4

    async def producer() -> None:
        for i in range(1000):
            await queue.put(i)
        for _ in range(4):
            await queue.put(None)

    async def worker(slot: int) -> None:
        local = 0
        while True:
            item = await queue.get()
            if item is None:
                totals[slot] = local
                return
            local += item * item

    async with asyncio.TaskGroup() as group:
        group.create_task(producer())
        for slot in range(4):
            group.create_task(worker(slot))

    result = sum(totals)
    assert result == sum(x * x for x in range(1000))
    print("sum of squares:", result)

asyncio.run(main())
`),
          "Only **5 tasks** ever exist (1 producer + 4 workers), and at most **10 items** sit buffered in memory at once. That provides true backpressure even for millions of inputs."
        ])
    ], [
      quiz(
        mcq(
          "What does calling `coro = fetch_user(42)` (where `fetch_user` is an `async def` function) actually do?",
          [
            "Returns a coroutine object without running any line inside `fetch_user` yet.",
            "Starts `fetch_user(42)` immediately on a background thread.",
            "Schedules `fetch_user(42)` onto the running event loop.",
            "Blocks the current thread until `fetch_user(42)` completes."
          ],
          0,
          "Calling an `async def` function merely constructs a coroutine object. It does not begin executing until awaited or wrapped in a `Task`."
        ),
        mcq(
          "Inside a `TaskGroup`, task A fails with `ValueError`. What does `TaskGroup` do to sibling task B?",
          [
            "Leaves task B running detached in the background.",
            "Kills task B instantly without running its `finally` block.",
            "Ignores task A's error as long as task B succeeds.",
            "Cancels task B and **waits** for task B's cleanup (`finally` blocks) before exiting the group and raising an `ExceptionGroup`."
          ],
          3,
          "`TaskGroup` enforces structured concurrency: an ordinary exception in one child cancels remaining siblings and waits for their cleanup before raising an `ExceptionGroup`."
        ),
        mcq(
          "Why does `except Exception:` fail to intercept task cancellation in Python 3.13?",
          [
            "`CancelledError` is delivered only at process exit.",
            "`CancelledError` cannot be caught inside coroutines.",
            "`CancelledError` inherits from `BaseException`, not `Exception`.",
            "Python converts it into `KeyboardInterrupt`."
          ],
          2,
          "`asyncio.CancelledError` derives from `BaseException` specifically so routine `except Exception:` blocks do not accidentally swallow cancellation signals."
        ),
        mcq(
          "You need to fetch 2,000,000 URLs with at most 50 concurrent HTTP requests. Why is a bounded `asyncio.Queue` with 50 worker tasks better than creating 2,000,000 tasks guarded by `asyncio.Semaphore(50)`?",
          [
            "A semaphore cannot be used inside `async def` functions.",
            "The semaphore version still allocates and retains 2,000,000 `Task` objects in memory at once, whereas the bounded queue keeps memory flat.",
            "A semaphore runs tasks sequentially one at a time.",
            "The queue automatically bypasses HTTP timeouts."
          ],
          1,
          "A semaphore limits active concurrency but not task creation. A fixed worker group pulling from a bounded queue caps both active work and memory usage."
        )
      )
    ]),

    // =========================================================================
    // 4. Event loops
    // =========================================================================
    lesson([
      "The **event loop** is the traffic controller at the heart of `asyncio`. It continuously tracks three things: **I/O readiness** (which sockets have bytes waiting to read or space to write), **timers** (scheduled future wakeups), and **ready callbacks** (Python steps ready to run right now).",
      "It can monitor tens of thousands of sockets on one thread because it asks the operating system *which* ones are ready rather than spinning in a busy loop. The catch is simple: a single callback that blocks the loop thread **freezes every other ready task and timer**, even if the OS has already delivered data for them.",
      "To diagnose stalls clearly, measure **loop lag**—the difference between when a callback was *supposed* to fire on the loop's monotonic clock and when it *actually* ran. End-to-end request latency mixes loop lag with queueing, network travel time, and downstream servers, so measuring loop lag separately pinpoints whether Python's own loop thread is stalled.",
      glossary(
        ["Event loop", "The central scheduler in `asyncio` that polls the OS for I/O readiness, fires due timers, and runs queued callbacks one at a time on a single thread."],
        ["Loop lag", "How late a scheduled callback executes relative to its target time (`actual_time - due_time`) on the loop's monotonic clock."],
        ["Ready deque", "The FIFO queue of callbacks scheduled to run during the current turn of the event loop."],
        ["epoll / kqueue / IOCP", "Operating-system APIs that efficiently notify a process when any of thousands of sockets are ready or complete."],
        ["ProactorEventLoop", "The Windows default `asyncio` loop built on IOCP overlapped I/O completion instead of POSIX readiness polling."],
        ["call_soon_threadsafe", "The thread-safe way for a background thread to enqueue a callback on an `asyncio` loop and wake it up."]
      )
    ], [
      h("What happens inside one turn of the selector loop"),
      steps(
        "The loop inspects scheduled timers and the **ready deque** to compute how long it can safely sleep waiting for I/O (zero if callbacks are already ready).",
        "It polls the OS selector (like `epoll` or `kqueue`) and collects sockets that are ready for I/O.",
        "It promotes any **due timers** whose deadline has passed into the ready deque.",
        "It runs the batch of callbacks currently in the ready deque. Callbacks newly scheduled *by* that batch normally wait until the **next turn**."
      ),
      "These steps are implementation details of CPython's standard selector loop, which explain why a single slow callback delays every timer and socket behind it.",
      table(
        ["Mechanism", "Signal", "Consequence"],
        ["`selectors.DefaultSelector`", "Typically `epoll` on Linux or `kqueue` on macOS and BSD.", "Readiness means an operation *may* progress. Still handle short reads, EOF, and another would-block result."],
        ["Windows `ProactorEventLoop`", "Overlapped I/O completion through IOCP.", "Readiness APIs such as `add_reader` are not universally portable."],
        ["`uvloop`", "Optional alternative `asyncio` loop backed by `libuv` on supported systems.", "Benchmark real connection lifecycles and protocol costs. It **cannot** preempt a blocking Python callback."],
        ["`loop.call_soon_threadsafe`", "Enqueues work and wakes the loop from another thread.", "Use this for cross-thread notifications into the loop. Most `asyncio` objects are **not** thread-safe."]
      ),
      "Remember that a **regular local file read** can still block the loop even though it looks like I/O. Offload suitable blocking calls using `asyncio.to_thread`. Because heavy `to_thread` usage shares the default executor (alongside DNS name resolution), consider a dedicated executor with explicit context propagation and bounded submission for sustained bulk work."
    ], [
      py("lag_probe.py · compare a loop stall with an offloaded wait", `
import asyncio
from time import sleep

async def trial(offload: bool) -> float:
    loop = asyncio.get_running_loop()
    observed: asyncio.Future[float] = loop.create_future()
    due = loop.time() + 0.010

    def record() -> None:
        if not observed.done():
            observed.set_result(max(0.0, loop.time() - due))

    handle = loop.call_at(due, record)
    try:
        if offload:
            await asyncio.to_thread(sleep, 0.060)
        else:
            sleep(0.060)  # deliberate fault, isolated benchmark only
        return 1000 * await observed
    finally:
        handle.cancel()

async def main() -> None:
    await asyncio.to_thread(lambda: None)
    for offload in (False, True):
        samples = [await trial(offload) for _ in range(5)]
        print("offload", offload, "lag ms", [round(x, 2) for x in samples])

asyncio.run(main())
`),
      h("Step-by-step walkthrough"),
      steps(
        "The probe schedules `record()` via `loop.call_at(due, record)` to fire **10 ms** from now on the loop's monotonic clock.",
        "In the blocking path (`offload=False`), `time.sleep(0.060)` freezes the entire loop thread for 60 ms—blowing right past the 10 ms timer. When the sleep ends, `record()` finally runs roughly **50 ms late**.",
        "In the offloaded path (`offload=True`), `await asyncio.to_thread(sleep, 0.060)` runs the blocking sleep on a worker thread, leaving the event loop free to fire `record()` right around its 10 ms mark.",
        "Notice the warm-up `await asyncio.to_thread(lambda: None)` in `main()` so one-time thread-pool creation does not skew the first offloaded sample."
      ),
      table(
        ["One CPython 3.13.5 run · delay in ms", "Minimum", "Median", "Maximum"],
        ["Blocking loop", "50.18", "50.23", "50.29"],
        ["Offloaded wait", "0.16", "0.23", "0.36"]
      ),
      "These five observations per mode illustrate the mechanism on a Linux host. They do not establish a service-level latency target—always run the probe with the same executor saturation, CPU quota, and traffic mix as your real application.",
      note("For a diagnostic run use `asyncio.run(main(), debug=True)` and set `loop.slow_callback_duration` inside `main`. Slow-callback logs measure execution time of a *single* callback. A separate lag probe also catches a long queue of many individually short callbacks.")
    ], [
      h("Common beginner mistakes"),
      list(
        "**Calling synchronous clients inside `async def`:** Putting `requests.get`, `time.sleep`, or large `gzip`/`json` compression directly in a coroutine stalls every other user sharing that loop.",
        "**Touching `asyncio` objects from another thread:** Calling `event.set()` or `queue.put_nowait()` directly from a worker thread is unsafe. Use `loop.call_soon_threadsafe(...)` instead.",
        "**Recursive `call_soon` loops that starve I/O:** Scheduling callbacks faster than the loop can drain them creates perpetual lag.",
        "**Accumulating timer drift:** Writing `await asyncio.sleep(1.0)` *after* a callback runs hides the work duration inside each interval. For periodic probes, schedule against an **absolute monotonic deadline** and report missed intervals."
      ),
      h("Trade-offs"),
      list(
        "**Moving pure Python CPU to `to_thread`:** Offloading a blocking socket works great, but offloading heavy pure-Python math still contends for the GIL. Break CPU work into small bounded chunks or use a process pool or native kernel.",
        "**Switching to `uvloop` to cure stalls:** `uvloop` reduces loop overhead, but it cannot preempt blocking Python code running on the loop thread."
      )
    ], [
      takeaway(
        "The event loop runs callbacks **one at a time** on a single thread; one blocking call stalls every ready socket and timer.",
        "Measure **loop lag** (`actual - due` on `loop.time()`) separately from end-to-end latency to spot loop stalls immediately.",
        "Offload blocking calls with `asyncio.to_thread` (or a dedicated executor), use `call_soon_threadsafe` from worker threads, and enable `debug=True` to catch slow callbacks."
      ),
      ask("Loop lag spikes during log rotation. Would replacing the loop solve it?",
        "No—alternative loops like `uvloop` still cannot preempt blocking Python or filesystem calls. Look for synchronous formatting, disk writes, or locks inside handlers. Offload log writes through a bounded logging queue with a clear overload policy, then re-run your lag probe before evaluating loop implementations."),
      ask("An offloaded operation times out but a connection remains busy. Who owns it?",
        "The executor thread is likely **still running** inside the blocking call. Ownership stays with that worker until it finishes. Set driver-level connect/read deadlines and never let a timed-out request prematurely return an in-use connection to the pool.")
    ], [
      ex(1, "Detect loop lag with a monotonic clock", "Easy",
        "Write a tiny `async def measure_lag(delay: float) -> float` helper that schedules a timer `delay` seconds ahead with `loop.call_at`, yields control with `await asyncio.sleep(delay * 2)`, and returns the timer's lag in milliseconds. Run it with `delay=0.01`.",
        "Compare `loop.time() - due` inside the callback and guard against negative values with `max(0.0, ...)`.",
        [
          py("simple_lag.py · minimal monotonic lag measurement", `
import asyncio

async def measure_lag(delay: float) -> float:
    loop = asyncio.get_running_loop()
    due = loop.time() + delay
    result: asyncio.Future[float] = loop.create_future()

    def on_due() -> None:
        if not result.done():
            result.set_result(max(0.0, loop.time() - due) * 1000)

    handle = loop.call_at(due, on_due)
    try:
        await asyncio.sleep(delay * 2)
        return await result
    finally:
        handle.cancel()

print(f"lag: {asyncio.run(measure_lag(0.01)):.2f} ms")
`),
          "Always use `loop.time()` (monotonic) rather than wall-clock `time.time()` so NTP clock adjustments never distort lag measurements."
        ]),
      ex(2, "Drift-free periodic scheduler", "Medium",
        "Rewrite a periodic loop that runs 5 ticks every `0.05` seconds without accumulating drift—even if tick 2 takes `0.02` seconds of work. Print the elapsed time from start for each tick.",
        "Record `next_due = loop.time()` once before the loop, add `0.05` to `next_due` on each iteration, and sleep `max(0.0, next_due - loop.time())`.",
        [
          py("fixed_rate.py · anchor periodic work to absolute deadlines", `
import asyncio

async def ticker(interval: float, count: int) -> None:
    loop = asyncio.get_running_loop()
    start = loop.time()
    next_due = start
    for i in range(1, count + 1):
        next_due += interval
        wait_for = next_due - loop.time()
        if wait_for > 0:
            await asyncio.sleep(wait_for)
        else:
            print(f"tick {i}: missed deadline by {-wait_for*1000:.1f} ms")
        if i == 2:
            await asyncio.sleep(0.02)  # simulated work
        print(f"tick {i}: t={(loop.time() - start)*1000:.1f} ms")

asyncio.run(ticker(0.05, 5))
`),
          "Anchoring to `next_due` keeps ticks aligned around 50 ms, 100 ms, 150 ms, 200 ms, 250 ms instead of drifting by the work duration on every cycle."
        ]),
      ex(3, "Safely notifying an asyncio loop from a worker thread", "Challenging",
        "Launch a plain `threading.Thread` that waits `0.03` seconds, then sends the message `\"ready\"` into an `asyncio.Future` owned by the running event loop—without calling `future.set_result` directly from the worker thread.",
        "Capture `loop = asyncio.get_running_loop()` in the coroutine, pass it to the thread, and invoke `loop.call_soon_threadsafe(future.set_result, \"ready\")`.",
        [
          py("thread_to_loop.py · cross-thread wakeup with call_soon_threadsafe", `
import asyncio
from threading import Thread
from time import sleep

async def main() -> None:
    loop = asyncio.get_running_loop()
    done: asyncio.Future[str] = loop.create_future()

    def background() -> None:
        sleep(0.03)
        loop.call_soon_threadsafe(done.set_result, "ready")

    t = Thread(target=background, name="notifier")
    t.start()
    try:
        msg = await asyncio.wait_for(done, timeout=2.0)
        assert msg == "ready"
        print("received safely:", msg)
    finally:
        t.join(timeout=2.0)
        assert not t.is_alive()

asyncio.run(main())
`),
          "`call_soon_threadsafe` schedules `done.set_result(\"ready\")` onto the event loop thread and wakes the OS selector immediately if the loop was sleeping."
        ])
    ], [
      quiz(
        mcq(
          "What does **loop lag** specifically measure?",
          [
            "Total HTTP round-trip time including DNS and TLS.",
            "The difference between a scheduled timer's deadline on the loop's monotonic clock and when its callback actually runs.",
            "How many megabytes of RAM the event loop consumes.",
            "The number of CPU cores available to the process."
          ],
          1,
          "Loop lag isolates how late scheduled callbacks run on the event loop itself, distinguishing local loop stalls from downstream network latency."
        ),
        mcq(
          "A team switches from Python's default selector loop to `uvloop`, but a 60 ms `time.sleep(0.06)` inside an `async def` handler still stalls all other requests. Why?",
          [
            "`uvloop` only accelerates timers, not sockets.",
            "`time.sleep` disables `uvloop` automatically.",
            "Event loops are single-threaded and cooperative; no loop implementation can preempt a synchronous blocking call running on the loop thread.",
            "You need to call `asyncio.shield(time.sleep(0.06))`."
          ],
          2,
          "Replacing the event loop cannot rescue blocking synchronous code; the blocking work must be replaced with an async call or offloaded away from the loop thread."
        ),
        mcq(
          "In CPython's selector loop, when callback A runs in the current batch and calls `loop.call_soon(B)`, when does callback B normally run?",
          [
            "Immediately before callback A returns.",
            "In parallel on a spare worker thread.",
            "Only after all sockets close.",
            "On the **next** turn of the event loop."
          ],
          3,
          "Each turn dispatches a bounded snapshot of ready callbacks; newly scheduled callbacks generally wait until the following turn."
        ),
        mcq(
          "Which call is safe to invoke from a **different OS thread** to deliver a result to an `asyncio` loop?",
          [
            "`loop.call_soon_threadsafe(callback, arg)`.",
            "`asyncio_event.set()` directly.",
            "`future.set_result(value)` directly.",
            "`loop.run_until_complete(coro)`."
          ],
          0,
          "Most `asyncio` primitives are not thread-safe. `loop.call_soon_threadsafe` safely enqueues the callback and wakes the loop selector."
        )
      )
    ]),

    // =========================================================================
    // 5. Coroutines
    // =========================================================================
    lesson([
      "A **coroutine** is a resumable computation that eventually produces **one result**. An **async generator** is a resumable producer that yields **many results** over time. Choosing between them shapes your API, controls **backpressure** (avoiding reading more than the consumer needs), and determines who is responsible for closing a half-finished stream.",
      "Think of a coroutine like ordering a single sealed envelope, and an async generator like subscribing to a magazine delivered one issue at a time. You can cancel your subscription after issue #2 without printing issues #3 through #12—whereas a coroutine returning a giant `list` builds *every* issue up front before handing any to you.",
      "Use an async iterator when callers should be able to stop early (like after reading one page). Use a coroutine returning a list only when loading every result into memory at once is clearly affordable.",
      glossary(
        ["Native coroutine", "Object returned by calling an `async def` function without `yield`. It supports `await` once and cannot be re-awaited after completing."],
        ["Async generator", "Object returned by calling an `async def` function containing `yield`. Implements `__aiter__` and `__anext__` and ends with `StopAsyncIteration`."],
        ["cr_await", "Attribute on a live coroutine showing the inner awaitable it is currently suspended on (useful for debugging)."],
        ["aclosing()", "`contextlib.aclosing` async context manager that guarantees `aclose()` is awaited when exiting early (e.g., on `break`)."],
        ["Backpressure", "Slowing down production to match how fast a consumer pulls items, preventing unbounded memory growth."],
        ["StopAsyncIteration", "The exception raised by `__anext__` when an async generator or iterator has no more items."]
      )
    ], [
      h("Coroutine lifecycle and the await protocol"),
      "A suspended coroutine keeps its **local variables**, **instruction pointer**, and possibly another awaitable in `cr_await`. You can inspect its phase with `inspect.getcoroutinestate`: `CORO_CREATED`, `CORO_RUNNING`, `CORO_SUSPENDED`, or `CORO_CLOSED`. Treat this strictly as a diagnostic tool—never coordinate application logic by polling state.",
      "Python's `await` protocol accepts any native coroutine or object whose `__await__()` returns an iterator. Older generator-based coroutines decorated with `types.coroutine` still exist for compatibility, though ordinary generators are **not** awaitable just because they use `yield`. Always prefer native `async def` coroutines in new code.",
      h("Reading the bytecode behind await"),
      output("CPython 3.13.5 · main path of async def read(receipt): return await receipt", `
RETURN_GENERATOR
POP_TOP
RESUME                         0
LOAD_FAST                      0 (receipt)
GET_AWAITABLE                  0
LOAD_CONST                     0 (None)
L2: SEND                       3 (to L5)
YIELD_VALUE                    1
RESUME                         3
JUMP_BACKWARD_NO_INTERRUPT     5 (to L2)
L5: END_SEND
RETURN_VALUE
`),
      list(
        "**`GET_AWAITABLE`** validates and fetches the awaitable target (`receipt`).",
        "**`SEND`** advances that target. If it completes immediately, execution jumps straight to **`END_SEND`** and returns the value.",
        "Otherwise, **`YIELD_VALUE`** pauses the coroutine and hands control back to the event loop; when resumed, it loops back to `SEND`.",
        "This listing shows the main happy path and omits exception-cleanup instructions. Once finished, a **native coroutine object cannot be awaited a second time**—whereas a `Task` holding a completed result *can* be awaited by multiple waiters."
      ),
      h("Async generators under the hood"),
      "An async generator implements `__aiter__` and `__anext__`. Calling `__anext__` returns an awaitable, and exhaustion signals `StopAsyncIteration`. It also supports explicit lifecycle methods: `asend`, `athrow`, and `aclose`. Returning a non-empty value (`return 42`) inside an async generator is a `SyntaxError`."
    ], [
      py("stream_pages.py · close a partially consumed stream in the owning task", `
import asyncio
from collections.abc import AsyncGenerator
from contextlib import aclosing
from inspect import getcoroutinestate

async def page(offset: int) -> tuple[int, ...]:
    await asyncio.sleep(0)
    return tuple(range(offset, offset + 4))

async def records(audit: list[str]) -> AsyncGenerator[int, None]:
    try:
        for start in range(0, 12, 4):
            audit.append(f"fetch:{start}")
            for item in await page(start):
                yield item
    finally:
        await asyncio.sleep(0)
        audit.append("closed")

async def main() -> None:
    request = page(0)
    print(getcoroutinestate(request))
    await request
    print(getcoroutinestate(request))
    audit: list[str] = []
    async with aclosing(records(audit)) as stream:
        async for item in stream:
            if item == 4:
                break
    assert audit == ["fetch:0", "fetch:4", "closed"]
    selected = [item async for item in records([]) if item % 4 == 0]
    assert selected == [0, 4, 8]
    print(audit, selected)

asyncio.run(main())
`),
      h("Step-by-step walkthrough"),
      steps(
        "`request = page(0)` prints **`CORO_CREATED`** because calling the async function has not started it yet.",
        "After `await request`, printing its state shows **`CORO_CLOSED`**—trying to `await request` again would raise `RuntimeError`.",
        "The first `async for` loop wraps `records(audit)` in `async with aclosing(...)`. It fetches page `0` (items `0..3`), then page `4`, and hits `break` when `item == 4`.",
        "Page `8` is **never fetched**. Exiting `async with aclosing(...)` immediately awaits the generator's `finally:` block, appending `\"closed\"` while the owning task is still alive.",
        "The async comprehension `[item async for item in records([]) if item % 4 == 0]` runs sequentially on a **fresh** generator and eagerly collects `[0, 4, 8]`—it performs no implicit parallel fetches."
      )
    ], [
      h("Common beginner mistakes"),
      list(
        "**Holding a partially consumed generator open:** A suspended frame keeps *every* local variable alive—including page buffers, database cursors, and open transactions. Don't rely on garbage collection or loop shutdown to clean it up; wrap it in `async with aclosing(...)`.",
        "**Assuming an unstarted generator runs its `finally` block:** If you create an async generator and never call `anext` on it, its internal `try ... finally` block never executes.",
        "**Calling `anext()` concurrently on one async generator:** Multiple tasks pulling from the same running async generator simultaneously can raise `RuntimeError`. Assign **one task** to iterate it and fan items out through a bounded queue.",
        "**Assuming async comprehensions fetch concurrently:** `[x async for x in stream]` consumes one item at a time sequentially."
      ),
      h("Trade-offs"),
      list(
        "**Caching coroutines vs. values/tasks:** Caching a coroutine object fails on the second `await` because native coroutines are single-use. Cache completed immutable values with expiry, or keep a supervised in-flight `Task` per key.",
        "**Streaming vs. materializing:** Async generators reduce peak read-ahead only when every stage respects the bound (no hidden prefetch queue or giant final `list`)."
      )
    ], [
      takeaway(
        "A **coroutine** produces one value and can only be awaited **once**; wrap it in a `Task` if multiple callers need to await the same result.",
        "An **async generator** yields values on demand, letting consumers stop early without fetching remaining pages.",
        "Always wrap async generators in **`contextlib.aclosing(...)`** so `finally:` cleanup runs immediately when exiting early, and never call `anext()` concurrently on the same generator."
      ),
      ask("A service caches page coroutines and the second request fails. What should it cache?",
        "Native coroutine objects cannot be awaited more than once. Instead, cache the **completed immutable result** (with an expiration TTL) or store a supervised in-flight **`Task`** per key. Decide how cancelled waiters affect shared work, evict failed tasks promptly, and never share loop-bound tasks across different event loops."),
      ask("Does replacing a list with an async generator guarantee bounded memory?",
        "No—memory stays bounded only if *every* stage respects the bound. Check hidden prefetch buffers, page sizes, downstream queues, retained suspended frames, and whether the final step still aggregates everything into a list. Measure peak memory while a slow consumer drains a large input.")
    ], [
      ex(1, "Prove single-use coroutines vs. reusable Tasks", "Easy",
        "Demonstrate in a short script that awaiting the same native coroutine twice raises `RuntimeError`, while awaiting a completed `asyncio.Task` twice returns the same value both times.",
        "Wrap the call in `try / except RuntimeError` for the coroutine case, and pass a fresh coroutine into `asyncio.create_task(...)` for the reusable `Task` case.",
        [
          py("single_use_vs_task.py · coroutine reuse error vs Task reuse", `
import asyncio

async def answer() -> int:
    await asyncio.sleep(0)
    return 42

async def main() -> None:
    coro = answer()
    assert await coro == 42
    try:
        await coro
    except RuntimeError as exc:
        print("coroutine reused:", exc)

    task = asyncio.create_task(answer())
    assert await task == 42
    assert await task == 42
    print("task awaited twice safely")

asyncio.run(main())
`),
          "A native coroutine frame closes after returning. A `Task` caches its finished result inside its `Future` state, so any number of callers can await it."
        ]),
      ex(2, "Early exit without aclosing vs. with aclosing", "Medium",
        "Write an async generator `numbers(log)` that yields `0, 1, 2, 3` and appends `\"cleaned\"` in its `finally:` block. Break at `1` inside `async with aclosing(numbers(log))` and verify `log == [\"cleaned\"]` immediately after the loop exits.",
        "Import `aclosing` from `contextlib` and run `async with aclosing(numbers(log)) as stream:`.",
        [
          py("aclosing_check.py · deterministic async generator cleanup", `
import asyncio
from collections.abc import AsyncGenerator
from contextlib import aclosing

async def numbers(log: list[str]) -> AsyncGenerator[int, None]:
    try:
        for i in range(4):
            yield i
    finally:
        await asyncio.sleep(0)
        log.append("cleaned")

async def main() -> None:
    log: list[str] = []
    async with aclosing(numbers(log)) as stream:
        async for n in stream:
            if n == 1:
                break
    assert log == ["cleaned"]
    print("log right after break:", log)

asyncio.run(main())
`),
          "Without `aclosing`, breaking out leaves the async generator suspended until the garbage collector or event loop shutdown invokes asyncgen finalization."
        ]),
      ex(3, "Single-owner async generator fan-out", "Challenging",
        "Create an async generator yielding integers `0..19`. Have **one** reader task consume it safely and push items into a bounded `asyncio.Queue(maxsize=4)` consumed by **two** worker tasks (so no concurrent `anext()` calls ever hit the generator). Collect all processed values and confirm the set equals `set(range(20))`.",
        "Use a `TaskGroup` with one feeder task iterating `async with aclosing(gen()) as stream:` and pushing `None` twice at the end so both workers exit cleanly.",
        [
          py("safe_fanout.py · single owner iterates, workers pull from queue", `
import asyncio
from collections.abc import AsyncGenerator
from contextlib import aclosing

async def stream() -> AsyncGenerator[int, None]:
    for i in range(20):
        await asyncio.sleep(0)
        yield i

async def main() -> None:
    queue: asyncio.Queue[int | None] = asyncio.Queue(maxsize=4)
    seen: set[int] = set()

    async def reader() -> None:
        async with aclosing(stream()) as items:
            async for item in items:
                await queue.put(item)
        for _ in range(2):
            await queue.put(None)

    async def worker() -> None:
        while (item := await queue.get()) is not None:
            await asyncio.sleep(0)
            seen.add(item)

    async with asyncio.TaskGroup() as group:
        group.create_task(reader())
        group.create_task(worker())
        group.create_task(worker())

    assert seen == set(range(20))
    print("processed safely:", len(seen))

asyncio.run(main())
`),
          "Only `reader` touches the async generator, completely eliminating the risk of concurrent `anext()` raising `RuntimeError`, while the bounded queue maintains backpressure."
        ])
    ], [
      quiz(
        mcq(
          "What happens if you call `await coro` a second time on a native coroutine object that already returned a value?",
          [
            "It re-runs the function body from line 1.",
            "It returns the cached return value immediately.",
            "It raises `RuntimeError` because a finished coroutine cannot be reused.",
            "It yields `None`."
          ],
          2,
          "Native coroutine objects are single-use computations. Once closed, re-awaiting them raises `RuntimeError`; use a `Task` if multiple waiters need the same result."
        ),
        mcq(
          "Why does `async with aclosing(gen()) as stream:` matter when you `break` out of an `async for` loop early?",
          [
            "It makes the generator fetch multiple pages in parallel.",
            "It suppresses any exceptions raised inside the loop body.",
            "It converts the generator into a list automatically.",
            "It immediately awaits the generator's `aclose()` so its `finally:` cleanup runs in the owning task's lifetime instead of staying suspended."
          ],
          3,
          "Breaking early leaves an unwrapped async generator suspended, pinning its locals, cursors, or buffers until later shutdown. `aclosing` runs cleanup deterministically."
        ),
        mcq(
          "Two tasks call `await anext(shared_gen)` at the exact same time on the same async generator object. What is the risk?",
          [
            "Python automatically splits the stream evenly with zero errors.",
            "It can raise `RuntimeError` because an async generator cannot be entered concurrently.",
            "Both tasks always receive identical copies of every item.",
            "The event loop silently upgrades it to a process pool."
          ],
          1,
          "Async generators are not safe for concurrent `anext()` calls. Give a single task ownership of iteration and distribute work through a bounded queue."
        ),
        mcq(
          "Which statement about `[x async for x in pages()]` is accurate?",
          [
            "It consumes items one at a time sequentially and materializes the full list in memory.",
            "It executes all iterations concurrently across the event loop.",
            "It runs in a background thread pool automatically.",
            "It uses constant O(1) memory regardless of how many items `pages()` yields."
          ],
          0,
          "An async comprehension pulls items sequentially with no implicit parallelism and stores every kept result in memory."
        )
      )
    ]),

    // =========================================================================
    // 6. Thread and process pools
    // =========================================================================
    lesson([
      "An **executor** (`ThreadPoolExecutor` or `ProcessPoolExecutor`) caps the number of **active workers**, *not* the number of **queued jobs** you hand it. Picture a restaurant kitchen with 4 chefs and an unlimited ticket spike: even though only 4 dishes cook at once, dumping 100,000 paper tickets onto the counter buries the kitchen—and in Python, every pending `Future` holds onto its function, arguments, traceback, or completed result in RAM.",
      "To keep memory flat, enforce an **admission window**: never keep more than `limit` jobs in flight or pending at once. When one finishes, submit the next.",
      "Just as important is picking the right pool boundary for your bottleneck: reuse **threads** for blocking I/O clients, and use **processes** for CPU-heavy pure Python (on a GIL build) when batches are large enough to outweigh IPC overhead. Remember that native libraries that manage their own internal thread pools change that math.",
      glossary(
        ["Executor", "A high-level interface (`ThreadPoolExecutor` or `ProcessPoolExecutor`) that manages worker lifetimes and returns `Future` objects for submitted jobs."],
        ["Admission window", "A limit on the total number of submitted, unconsumed jobs allowed in flight at once, providing backpressure against fast producers."],
        ["Little's law", "Queuing rule: `avg_in_system = arrival_rate × mean_service_time` (using matching units, e.g., calls/sec × seconds)."],
        ["FIRST_COMPLETED", "Flag for `concurrent.futures.wait()` returning as soon as at least one pending `Future` finishes (completion order)."],
        ["chunksize", "In `ProcessPoolExecutor.map()`, groups multiple inputs into one IPC batch to cut serialization overhead (ignored by thread pools)."],
        ["Head-of-line blocking", "When one slow item at the front of an order-preserving stream holds back already-finished items behind it."]
      )
    ], [
      h("Comparing thread pools and process pools in Python 3.13"),
      table(
        ["Decision", "`ThreadPoolExecutor`", "`ProcessPoolExecutor`"],
        ["Work transport", "Object references in a shared address space.", "Serialized (pickled) callable, arguments, and results across processes."],
        ["3.13 default sizing", "`min(32, (os.process_cpu_count() or 1) + 4)`.", "Uses `os.process_cpu_count()` by default, subject to platform limits."],
        ["Failure delivery", "`Future.result()` raises the worker exception directly.", "Exceptions cross a serialization boundary. An abrupt worker crash can break the pool."],
        ["Good initial bound", "Connection budget and measured concurrent waits.", "Available CPUs, per-worker RAM, and native library thread count."]
      ),
      h("Future states and sizing with Little's law"),
      list(
        "**`Future` lifecycle:** Moves from *pending* → *running* → *result/exception* (or *cancelled* if cancelled before starting). Once committed to a worker, `cancel()` can return `False`. Calling `shutdown(cancel_futures=True)` affects **pending** jobs only.",
        "**Sizing intuition (Little's law):** For a steady **200 calls/sec** averaging **40 ms (0.04 s)** each, `200 × 0.04 = 8` calls are in service simultaneously on average. Use that as a starting estimate, then account for bursts, variance, queue wait time, and upstream quotas before adding headroom.",
        "**Why `Executor.map()` can surprise you:** In Python 3.13, `Executor.map()` collects input eagerly and yields results in **input order**—so a slow first item hides faster completions behind it. The explicit completion-order window below fixes both unbounded submission and head-of-line blocking."
      )
    ], [
      py("bounded_pool.py · completion-order processing with an admission window", `
from collections.abc import Callable, Iterable, Iterator
from concurrent.futures import Executor, FIRST_COMPLETED, Future
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor, wait
from contextlib import closing
from multiprocessing import get_context

def window[T, R](pool: Executor, fn: Callable[[T], R],
                 items: Iterable[T], limit: int) -> Iterator[R]:
    if limit < 1:
        raise ValueError("empty admission window")
    source = iter(items)
    pending: set[Future[R]] = set()
    try:
        while True:
            while len(pending) < limit:
                try:
                    item = next(source)
                except StopIteration:
                    break
                pending.add(pool.submit(fn, item))
            if not pending:
                return
            ready, _ = wait(pending, return_when=FIRST_COMPLETED)
            for job in ready:
                pending.remove(job)
                yield job.result()
    finally:
        for job in pending:
            job.cancel()

def count_flags(mask: int) -> int:
    if mask < 0:
        raise ValueError("invalid mask")
    return mask.bit_count()

def verify(pool: Executor) -> None:
    results = window(pool, count_flags, range(100), 6)
    assert sum(results) == sum(i.bit_count() for i in range(100))
    try:
        with closing(window(pool, count_flags, [1, -1, 7], 2)) as stream:
            list(stream)
    except ValueError as failure:
        print(type(pool).__name__, failure)
    else:
        raise AssertionError("worker failure was lost")

if __name__ == "__main__":
    with ThreadPoolExecutor(2) as threads:
        verify(threads)
    with ProcessPoolExecutor(2, mp_context=get_context("spawn")) as processes:
        verify(processes)
`),
      h("Step-by-step walkthrough"),
      steps(
        "`window(...)` uses Python 3.12+ generic type syntax (`def window[T, R](...)`) and pulls from `source` lazily—never submitting more than `limit` (`6`) futures at once.",
        "`wait(pending, return_when=FIRST_COMPLETED)` returns as soon as any job finishes, removing it from `pending` and yielding `job.result()` in **completion order**.",
        "On the next loop iteration, `pending` refills back up to `limit`. The consumer controls backpressure simply by how fast it pulls from the generator.",
        "Wrapping early exit or error paths in `contextlib.closing(...)` triggers the `finally:` block, which calls `job.cancel()` on remaining pending futures. (The outer `with pool:` still waits for already-running jobs.)",
        "Both pools print their class name followed by `invalid mask`, proving worker exceptions propagate cleanly. In real process pools, batch many small `mask` counts per task to amortize IPC."
      )
    ], [
      h("Common beginner mistakes"),
      list(
        "**Submitting an entire dataset in a list comprehension:** `[pool.submit(fn, x) for x in million_rows]` queues every argument and result in RAM before workers finish the first page.",
        "**Deadlocking a pool from inside its own workers:** A worker task blocking on `other_future.result()` from the *same* saturated pool can deadlock forever. Keep orchestration in the submitting thread or event loop. Never touch owning pool/future methods from inside a `ProcessPoolExecutor` job.",
        "**Ignoring failed futures:** If you never call `.result()` or `.exception()` on a `Future`, its error vanishes silently. Decide whether to fail on the first error (as `window` does) or collect every outcome.",
        "**Forgetting `chunksize` only helps process pools:** Passing `chunksize` to `ThreadPoolExecutor.map()` is ignored."
      ),
      h("Trade-offs"),
      list(
        "**Completion order vs. input order:** Yielding in completion order cuts latency and memory wait, but callers that need original order must attach sequence numbers and buffer only within a bounded window.",
        "**Larger `chunksize` reduces IPC but hurts load balance:** If one big chunk lands on a slow worker at the end of a run, other workers sit idle waiting for it."
      )
    ], [
      takeaway(
        "Executors bound **active workers**, not **accepted jobs**—always cap in-flight submissions with an admission window to avoid blowing up RAM.",
        "Use `wait(..., return_when=FIRST_COMPLETED)` for lazy **completion-order** streaming and `contextlib.closing(...)` to cancel remaining pending jobs on early exit.",
        "Never wait on a child `Future` from inside a worker of the same pool, and use Little's law (`rate × mean_time`) as a starting point for pool sizing."
      ),
      ask("A batch service has eight workers and still consumes 12 GiB before processing its first million records. Why?",
        "Count how many jobs were **accepted** (queued) and inspect how big each captured argument is. Even with only 8 workers running, an unbounded submission loop holds all remaining arguments and completed results in memory. Bound submission with an admission window, enforce a byte budget, and stream results directly to a sink."),
      ask("How do you preserve input order without unbounded buffering?",
        "Attach sequential IDs (`0, 1, 2, ...`) to submitted items and cap the gap between the **oldest un-emitted sequence number** and the **newest submitted one**. Buffer out-of-order completions inside that bounded dictionary, pause new admissions when the gap hits your limit, and apply a deadline if a stalled item blocks progress.")
    ], [
      ex(1, "Estimate concurrency with Little's law", "Easy",
        "Write a function `estimate_workers(calls_per_sec: float, mean_latency_ms: float) -> int` using Little's law (rounded up with `math.ceil`). Check it for `200` calls/sec at `40` ms.",
        "Convert milliseconds to seconds first so both terms share the same time unit: `calls_per_sec * (mean_latency_ms / 1000)`.",
        [
          py("littles_law.py · baseline in-flight concurrency estimate", `
from math import ceil

def estimate_workers(calls_per_sec: float, mean_latency_ms: float) -> int:
    if calls_per_sec < 0 or mean_latency_ms < 0:
        raise ValueError("rates and latencies must be non-negative")
    return ceil(calls_per_sec * (mean_latency_ms / 1000.0))

assert estimate_workers(200, 40) == 8
assert estimate_workers(50, 120) == 6
print("baseline workers:", estimate_workers(200, 40))
`),
          "At 200 calls/s × 0.04 s/call, **8** requests are active on average. Add measured headroom for bursts, latency variance, and upstream quotas."
        ]),
      ex(2, "Limit submission with a batch helper", "Medium",
        "Write a generator `batched_squares(items, batch_size)` that yields small tuples of work for a `ProcessPoolExecutor` (reusing the `window` pattern), so a million tiny integers don't create a million separate IPC calls.",
        "Python 3.12+ includes `itertools.batched(iterable, n)`! Pass batches into `window(...)` and sum each batch inside the worker.",
        [
          py("batched_window.py · combine admission window with IPC batching", `
from concurrent.futures import ProcessPoolExecutor, FIRST_COMPLETED, wait, Future
from itertools import batched
from multiprocessing import get_context

def sum_squares(chunk: tuple[int, ...]) -> int:
    return sum(x * x for x in chunk)

def main() -> None:
    source = batched(range(10_000), 500)
    pending: set[Future[int]] = set()
    total = 0
    with ProcessPoolExecutor(2, mp_context=get_context("spawn")) as pool:
        while True:
            while len(pending) < 4:
                chunk = next(source, None)
                if chunk is None:
                    break
                pending.add(pool.submit(sum_squares, chunk))
            if not pending:
                break
            done, pending = wait(pending, return_when=FIRST_COMPLETED)
            for job in done:
                total += job.result()
    assert total == sum(x * x for x in range(10_000))
    print("total:", total)

if __name__ == "__main__":
    main()
`),
          "Only **20 IPC messages** cross the process boundary instead of 10,000, and at most **4 batches** sit in flight at any moment."
        ]),
      ex(3, "Bounded order-preserving window", "Challenging",
        "Write a generator `ordered_window(pool, fn, items, limit)` using `ThreadPoolExecutor` that submits at most `limit` jobs at a time **and** yields results strictly in original input order—even when earlier jobs sleep longer than later jobs.",
        "Map each submitted `Future` to its integer sequence index `idx`. Store finished values in a `ready_buffer: dict[int, R]` and drain consecutive keys starting at `next_to_yield` whenever available.",
        [
          py("ordered_window.py · input order with bounded in-flight memory", `
from collections.abc import Callable, Iterable, Iterator
from concurrent.futures import Executor, FIRST_COMPLETED, Future, ThreadPoolExecutor, wait
from time import sleep

def ordered_window[T, R](pool: Executor, fn: Callable[[T], R],
                         items: Iterable[T], limit: int) -> Iterator[R]:
    if limit < 1:
        raise ValueError("limit must be >= 1")
    source = iter(items)
    pending: dict[Future[R], int] = {}
    ready_buf: dict[int, R] = {}
    next_submit = 0
    next_yield = 0
    exhausted = False
    try:
        while True:
            while not exhausted and (next_submit - next_yield) < limit:
                try:
                    item = next(source)
                except StopIteration:
                    exhausted = True
                    break
                pending[pool.submit(fn, item)] = next_submit
                next_submit += 1
            while next_yield in ready_buf:
                yield ready_buf.pop(next_yield)
                next_yield += 1
            if not pending:
                return
            done, _ = wait(pending, return_when=FIRST_COMPLETED)
            for job in done:
                idx = pending.pop(job)
                ready_buf[idx] = job.result()
    finally:
        for job in pending:
            job.cancel()

def task(x: int) -> int:
    sleep(0.02 if x == 0 else 0.002)
    return x * 10

with ThreadPoolExecutor(4) as pool:
    out = list(ordered_window(pool, task, range(6), limit=3))
assert out == [0, 10, 20, 30, 40, 50]
print("ordered:", out)
`),
          "Checking `(next_submit - next_yield) < limit` caps **both** pending futures and out-of-order buffered results—solving head-of-line memory growth cleanly."
        ])
    ], [
      quiz(
        mcq(
          "You create `ThreadPoolExecutor(max_workers=4)` and run `[pool.submit(fn, big_item) for big_item in huge_stream]`. What does `max_workers=4` limit?",
          [
            "Total memory used by `huge_stream`.",
            "The maximum size of each submitted argument.",
            "The number of items yielded before raising `MemoryError`.",
            "Only the number of workers executing simultaneously—not the number of accepted, queued `Future` objects."
          ],
          3,
          "Executors cap active workers, not queue depth. Submitting everything up front stores all pending arguments and completed results in memory."
        ),
        mcq(
          "Using Little's law, a service receives 100 requests per second with a mean service time of 50 ms. Roughly how many requests are in service simultaneously on average?",
          [
            "5",
            "2",
            "50",
            "5,000"
          ],
          0,
          "Convert 50 ms to 0.05 s: `100 req/s × 0.05 s = 5` concurrent requests in service on average."
        ),
        mcq(
          "What happens if a worker task running inside a `ProcessPoolExecutor` calls `pool.submit(...)` and waits on `.result()` from the *same* saturated pool?",
          [
            "Python spawns an emergency spare worker automatically.",
            "It risks deadlocking because all workers are busy waiting for queued tasks that cannot start without a free worker.",
            "It transparently switches to threads.",
            "It finishes in half the time."
          ],
          1,
          "Keep task orchestration outside the worker pool; workers waiting on sibling jobs inside the same saturated pool can deadlock indefinitely."
        ),
        mcq(
          "Why does `window(...)` call `wait(pending, return_when=FIRST_COMPLETED)` instead of `Executor.map()`?",
          [
            "`Executor.map()` does not work on `ThreadPoolExecutor`.",
            "`FIRST_COMPLETED` cancels slower jobs automatically.",
            "`Executor.map()` eagerly collects inputs and yields in input order, letting one slow early job block faster completed ones.",
            "`wait()` disables exception propagation."
          ],
          2,
          "`Executor.map()` can cause head-of-line blocking and eager input consumption; `FIRST_COMPLETED` streams results as soon as each job completes while keeping a fixed admission window."
        )
      )
    ]),

    // =========================================================================
    // 7. Race conditions
    // =========================================================================
    lesson([
      "A **race condition** happens whenever correctness depends on *luck*—specifically, on the uncontrolled timing of overlapping steps. Two people glance at a concert seating chart, both see **1 last seat left**, both click \"Buy\", and now the venue has sold the same seat twice.",
      "Always start by naming the **business invariant** (a rule that must *never* break, like \"accepted reservations never exceed available seats\"). Then locate the **linearization point**—the exact moment each operation takes effect—and make sure every competing path agrees on protecting it.",
      "The most common culprit is **check-then-act**: checking a condition, then acting on that observation later after it may have gone stale. Even a **single thread** can race with itself if two `asyncio` tasks share state across an `await`. And **free-threaded CPython** exposes even more simultaneous interleavings in code that was missing a lock all along.",
      glossary(
        ["Race condition", "A bug where the program's correctness depends on the uncontrolled ordering or timing of concurrent operations."],
        ["Check-then-act", "A classic race pattern where you inspect a value, then update it later—assuming nothing changed in between."],
        ["Critical section", "A protected block of code (guarded by a lock) where only one participant may execute at a time so multi-step updates stay atomic."],
        ["Business invariant", "A domain rule that must remain true after every operation (e.g., total accepted orders ≤ initial stock)."],
        ["Atomicity", "Property where a sequence of steps appears to happen all-at-once, with no observer seeing a half-finished state."],
        ["Idempotency key", "A unique request identifier ensuring retries of a payment or write produce the same effect instead of executing twice."]
      )
    ], [
      h("Why stock[sku] -= 1 is NOT one atomic step"),
      output("CPython 3.13.5 · stock[sku] -= 1 in a function", `
RESUME                 0
LOAD_FAST_LOAD_FAST    1 (stock, sku)
COPY                   2
COPY                   2
BINARY_SUBSCR
LOAD_CONST             1 (1)
BINARY_OP             23 (-=)
SWAP                   3
SWAP                   2
STORE_SUBSCR
RETURN_CONST           0 (None)
`),
      "Even one short line of Python expands into separate bytecode instructions: look up the value (`BINARY_SUBSCR`), subtract `1` (`BINARY_OP`), and write the result back (`STORE_SUBSCR`). Notice that bytecode alone does *not* dictate exact switch points—interpreter specialization, user-defined `__getitem__`/`__sub__`, and build flags all matter. Python provides **no general atomicity guarantee** for compound operations.",
      h("What free-threaded CPython does—and does NOT—guarantee"),
      list(
        "Free-threaded CPython adds internal locks around many built-in container operations so Python itself doesn't crash or corrupt memory.",
        "That protects **interpreter integrity**, *not* your business logic. It will **not** combine \"check if key exists + decrement counter + insert ledger row\" into one indivisible transaction.",
        "In `asyncio`, there is no preemptive thread switch between ordinary Python lines—but any `await` lets another task sneak in and invalidate a decision you made before suspending."
      )
    ], [
      h("Example 1 · Forcing a stale read deterministically"),
      py("last_seat.py · force a stale read without relying on timing", `
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Lock

def exercise(protected: bool) -> tuple[int, int]:
    remaining = 1
    both = Barrier(2, timeout=5)
    lock = Lock()

    def reserve() -> bool:
        nonlocal remaining
        if protected:
            both.wait()
            with lock:
                if remaining <= 0:
                    return False
                remaining -= 1
                return True
        observed = remaining
        both.wait()  # both callers have observed the last seat
        if observed <= 0:
            return False
        remaining = observed - 1
        return True

    with ThreadPoolExecutor(2) as pool:
        futures = [pool.submit(reserve) for _ in range(2)]
        accepted = sum(job.result(timeout=8) for job in futures)
    return accepted, remaining

broken = exercise(False)
fixed = exercise(True)
assert broken == (2, 0) and fixed == (1, 0)
print("accepted, left", broken, fixed)
`),
      steps(
        "We use `Barrier(2)` to guarantee **both** threads arrive together—eliminating flaky \"maybe it races\" timing tests.",
        "In the **broken** path (`protected=False`), both threads read `remaining` (`1`) *before* crossing the barrier, both believe a seat is free, and both decrement `observed - 1` to `0`. Result: `(2, 0)`—**two buyers got the single last seat!**",
        "In the **fixed** path (`protected=True`), the barrier sits **outside** `with lock:`. Both threads arrive, then enter the lock one at a time. The first sees `1` and takes it; the second sees `0` and returns `False`. Result: `(1, 0)`.",
        "Notice: moving `both.wait()` *inside* `with lock:` would deadlock because the first thread would hold the lock forever waiting for a second thread that can never enter."
      ),
      h("Example 2 · Claiming ownership before an await"),
      py("async_claim.py · publish the claim before suspending", `
import asyncio

async def main() -> None:
    claimed: set[str] = set()
    gate = asyncio.Lock()

    async def claim(key: str) -> bool:
        async with gate:
            if key in claimed:
                return False
            claimed.add(key)
        await asyncio.sleep(0)  # downstream processing
        return True

    results = await asyncio.gather(*(claim("order-1") for _ in range(50)))
    assert sum(results) == 1
    print("unique claims", len(claimed))

asyncio.run(main())
`),
      "Here `claimed.add(key)` happens **before** the `await asyncio.sleep(0)` suspension, inside `async with gate:`. Even among 50 simultaneous tasks, exactly **one** succeeds. In a real system, model explicit states (`pending`, `completed`, `expired`) and persist them so crashes after claiming can recover cleanly."
    ], [
      h("Common beginner mistakes"),
      list(
        "**\"It passed my stress test, so it's race-free\":** Cranking up `sys.setswitchinterval` or looping 10,000 times still proves very little. Force the interleaving deterministically using a `Barrier` or injected hook, and assert **conservation of business outcomes** (like `accepted == 1`, not just `remaining == 0`).",
        "**Checking before acquiring the lock:** Calling `if remaining > 0:` outside `with lock:` leaves the classic check-then-act window wide open.",
        "**Using a process-local lock across multiple servers:** A `threading.Lock` or `asyncio.Lock` coordinates only one process. Multiple service replicas need a **conditional database update**, a **unique constraint**, or a transactional compare-and-swap at the shared boundary.",
        "**Removing a lock because of the GIL:** \"It looks right on my laptop\" is not proof. Only drop a lock when ownership is strictly exclusive, state is immutable, or a documented atomic operation guards the entire invariant."
      ),
      h("Trade-offs"),
      list(
        "**Keeping critical sections tiny:** Hold locks only while checking and updating state—never during slow downstream I/O (as `async_claim.py` demonstrates by calling `await asyncio.sleep(0)` *outside* `async with gate:`).",
        "**Conditional updates vs. idempotency:** A conditional DB update stops two workers from double-charging *now*, but you still need an idempotency key to handle retried requests safely after a timeout."
      )
    ], [
      takeaway(
        "Even a single line like `stock[sku] -= 1` compiles into multiple steps (`read`, `subtract`, `write`)—never assume compound logic is atomic.",
        "Put the **entire check-then-act sequence** inside a critical section, and in `asyncio` publish state changes **before** yielding at an `await`.",
        "Test races **deterministically** with a `Barrier` and assert business invariants (like `accepted == 1`), not just final container state."
      ),
      ask("Two payment workers both pass a deduplication check. Can you keep the check in a local cache?",
        "Only as a **best-effort optimization** to avoid extra trips. To guarantee correctness across workers or replicas, enforce a durable **unique constraint** and an atomic state transition in the shared database. Also forward a stable **idempotency key** to the payment provider so unknown outcomes after timeouts can be reconciled safely."),
      ask("A team removes a lock because the result always looks correct on the current GIL build. What evidence would justify removal?",
        "Only structural proof: show that **ownership is exclusive** to one thread/task, that **immutable snapshots** replaced shared writes, or that another **documented atomic operation** covers the full invariant. Passing a stress test on one build is useful regression evidence, never a proof against all interleavings.")
    ], [
      ex(1, "Identify the async check-then-act bug", "Easy",
        "In the broken coroutine below, two callers run `await withdraw(80)` concurrently against `balance = 100` and **both succeed**, leaving `balance = -60`. Explain why and fix it.",
        "Trace what happens when task 1 hits `await asyncio.sleep(0)` *between* checking `balance >= amount` and subtracting `amount`.",
        [
          py("async_withdraw.py · check and update before suspending", `
import asyncio

async def main() -> None:
    balance = 100
    lock = asyncio.Lock()

    async def withdraw(amount: int) -> bool:
        nonlocal balance
        async with lock:
            if balance < amount:
                return False
            balance -= amount
        await asyncio.sleep(0)  # simulated ledger write
        return True

    results = await asyncio.gather(withdraw(80), withdraw(80))
    assert results == [True, False] and balance == 20
    print(results, "remaining:", balance)

asyncio.run(main())
`),
          "Suspending between the check and the subtraction let both tasks read `100`. Moving the check and decrement together inside `async with lock:` (before `await`) guarantees only one succeeds."
        ]),
      ex(2, "Fix a lost-update counter across threads", "Medium",
        "Four threads each increment a shared `counter` 10,000 times—with a deliberate `Barrier` or lock-free read-sleep-write pattern. Show a protected `Counter` class whose final value is guaranteed to be `40_000`.",
        "Encapsulate `self._value` and `self._lock = Lock()` inside the class so callers cannot accidentally mutate `_value` unlocked.",
        [
          py("safe_counter.py · encapsulate state behind its Lock", `
from concurrent.futures import ThreadPoolExecutor
from threading import Lock

class Counter:
    def __init__(self) -> None:
        self._value = 0
        self._lock = Lock()

    def increment(self) -> None:
        with self._lock:
            self._value += 1

    def value(self) -> int:
        with self._lock:
            return self._value

counter = Counter()

def bump(n: int) -> None:
    for _ in range(n):
        counter.increment()

with ThreadPoolExecutor(4) as pool:
    futs = [pool.submit(bump, 10_000) for _ in range(4)]
    for f in futs:
        f.result(timeout=10)

assert counter.value() == 40_000
print("final count:", counter.value())
`),
          "Because every read and write goes through `self._lock`, `40_000` is guaranteed on both GIL and free-threaded CPython builds."
        ]),
      ex(3, "Deterministic Barrier test for once-only initialization", "Challenging",
        "Write a `OnceCache` class that computes a value via `factory()` at most **once** even when 2 threads hit `get()` at the exact same instant (forced with a `Barrier(2)`). Assert the factory call count is strictly `1` and both threads receive the identical object.",
        "Check `self._ready` inside `with self._lock:`. Keep the `Barrier` **outside** the lock in the test harness so both threads genuinely collide at entry.",
        [
          py("once_cache.py · deterministic single-initialization proof", `
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Lock

class OnceCache[T]:
    def __init__(self, factory) -> None:
        self._factory = factory
        self._lock = Lock()
        self._ready = False
        self._value: T | None = None

    def get(self) -> T:
        with self._lock:
            if not self._ready:
                self._value = self._factory()
                self._ready = True
            return self._value  # type: ignore[return-value]

calls = 0
def make_config() -> dict[str, int]:
    global calls
    calls += 1
    return {"version": 1}

cache = OnceCache(make_config)
start = Barrier(2, timeout=5)

def hit() -> dict[str, int]:
    start.wait()
    return cache.get()

with ThreadPoolExecutor(2) as pool:
    a, b = [f.result(timeout=5) for f in (pool.submit(hit), pool.submit(hit))]

assert calls == 1 and a is b
print("calls:", calls, "same object:", a is b)
`),
          "Keeping the `Barrier` outside `self._lock` forces maximum contention while keeping the check, computation, and publication inside one atomic critical section."
        ])
    ], [
      quiz(
        mcq(
          "Why can `stock[sku] -= 1` still lose an update in multithreaded Python?",
          [
            "It executes as separate read (`BINARY_SUBSCR`), subtract (`BINARY_OP`), and write (`STORE_SUBSCR`) steps with no general atomicity guarantee.",
            "Dictionaries cannot store integers across threads.",
            "Python converts `-=` into an asynchronous coroutine.",
            "The GIL disables dictionary updates under load."
          ],
          0,
          "Augmented assignment is multiple operations under the hood, not one indivisible transaction. Protect the full read-modify-write with synchronization."
        ),
        mcq(
          "In `last_seat.py`, why must `both.wait()` stay **outside** `with lock:` in the fixed version?",
          [
            "`Barrier.wait()` cannot be called on a thread that owns a `Lock` in Python syntax.",
            "Putting the barrier inside disables `Lock`.",
            "If the first thread enters `with lock:` and waits at the barrier, the second thread can never enter `with lock:` to reach the barrier—causing an instant deadlock.",
            "It makes the test run 10× faster."
          ],
          2,
          "A barrier waits for both participants to arrive; holding an exclusive lock while waiting blocks the second participant from ever arriving."
        ),
        mcq(
          "You upgrade a web service to free-threaded CPython 3.13. Does built-in container thread-safety remove the need for locks around check-then-act logic?",
          [
            "Yes—free-threaded Python makes entire functions atomic.",
            "No—internal locks protect container integrity, not multi-step business invariants like check-then-decrement.",
            "Yes—as long as you use `list` instead of `dict`.",
            "Only inside `asyncio` tasks."
          ],
          1,
          "Free-threaded CPython keeps built-in containers from crashing or corrupting memory, but multi-step application invariants still require explicit synchronization."
        ),
        mcq(
          "Why is asserting `accepted == 1 and remaining == 0` stronger than asserting only `remaining == 0` in `last_seat.py`?",
          [
            "Python cannot compare tuples inside `assert`.",
            "`accepted` is only available when using `asyncio.Lock`.",
            "Checking `remaining == 0` raises a `TypeError`.",
            "`remaining == 0` was true in *both* the broken `(2, 0)` and fixed `(1, 0)` runs, hiding the double-booking bug."
          ],
          3,
          "Both runs ended with zero seats left; only checking the business outcome (`accepted == 1`) caught that two reservations were wrongly granted."
        )
      )
    ]),

    // =========================================================================
    // 8. Deadlocks
    // =========================================================================
    lesson([
      "A **deadlock** occurs when two or more operations are stuck waiting forever because each one holds a resource the other needs. Picture two cars meeting head-on in a single-lane alley: neither driver can move forward until the other backs up, so both sit there with engines idling forever.",
      "The \"resource\" doesn't have to be a `Lock`. It can be a **pool slot**, **bounded queue capacity**, or even an **event-loop turn**. Before blindly adding longer or shorter timeouts, draw a quick arrow diagram showing *who holds what* and *who is waiting for what*.",
      "It also helps to separate **deadlock** from two related failure modes: **livelock** (participants keep reacting and retrying, burning CPU, yet never making progress—like two people repeatedly sidestepping the same way in a hallway) and **starvation** (overall throughput looks fine, while one unlucky tenant or large request waits forever).",
      glossary(
        ["Deadlock", "A permanent stall where a cycle of operations wait for resources held by one another."],
        ["Livelock", "Participants keep executing and retrying in response to each other, burning CPU, while making zero forward progress."],
        ["Starvation", "A fairness failure where aggregate throughput looks healthy, but a specific request or tenant waits indefinitely."],
        ["Lock ordering", "Acquiring multiple locks in a strict global order (e.g., sorted by unique ID) to eliminate circular wait."],
        ["faulthandler", "Standard-library module that dumps Python thread tracebacks on demand or after a watchdog timer expires."],
        ["RLock", "A re-entrant lock allowing the *same* thread to acquire it multiple times—it does **not** prevent cross-thread opposite-order deadlocks."]
      )
    ], [
      h("The four conditions of classical deadlock"),
      "A classic resource deadlock happens only when all four conditions hold simultaneously:",
      list(
        "**Mutual exclusion:** Only one holder can use the resource at a time.",
        "**Hold and wait:** A participant holds one resource while waiting to acquire another.",
        "**No preemption:** Nothing can forcibly strip a held lock from its owner.",
        "**Circular wait:** Thread 1 waits for Thread 2's lock while Thread 2 waits for Thread 1's lock."
      ),
      "Establishing a **total lock acquisition order** (always acquire the smaller account key before the larger key) breaks **circular wait** cleanly—*provided every single code path follows that exact order*. Even one rogue callback locking in reverse reopens the deadlock.",
      h("Diagnosing stalls by CPU and stack signature"),
      table(
        ["Observation", "Likely mechanism", "Discriminating evidence"],
        ["Same blocked stacks across repeated dumps", "Lock cycle or stalled external call.", "Map blocked `acquire` sites to owners and their next waits."],
        ["Busy threads, high retries, zero commits", "Livelock.", "Compare retry vs. successful commit counters per resource."],
        ["Healthy aggregate rate, growing oldest wait", "Starvation.", "Inspect per-tenant queue age and scheduler fairness."],
        ["Idle CPU, every worker inside `Future.result`", "Pool dependency cycle.", "Find which queued task requires a free worker."]
      ),
      "`faulthandler.dump_traceback_later(seconds, repeat=True)` starts a watchdog thread to emit stacks if a hang happens. Keep its output file open and remember to cancel the timer when finished. Note that in Python 3.13, `faulthandler` shows **Python stacks**, not a lock-ownership graph—so log resource IDs and acquisition times separately."
    ], [
      h("Example 1 · Consistent lock ordering + watchdog"),
      py("ordered_transfer.py · stable lock order and a diagnostic watchdog", `
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from threading import Lock
import faulthandler

@dataclass(slots=True)
class Account:
    key: int
    balance: int
    lock: Lock = field(default_factory=Lock, repr=False, compare=False)

def transfer(source: Account, target: Account, amount: int) -> None:
    if amount <= 0 or source.key == target.key:
        raise ValueError("invalid transfer")
    low, high = sorted((source, target), key=lambda acc: acc.key)
    with low.lock, high.lock:
        if source.balance < amount:
            raise ValueError("insufficient funds")
        source.balance -= amount
        target.balance += amount

def repeat(source: Account, target: Account) -> None:
    for _ in range(500):
        transfer(source, target, 1)

a, b = Account(1, 1000), Account(2, 1000)
faulthandler.dump_traceback_later(5, repeat=True)
try:
    with ThreadPoolExecutor(2) as pool:
        jobs = [pool.submit(repeat, a, b), pool.submit(repeat, b, a)]
        for job in jobs:
            job.result(timeout=10)
finally:
    faulthandler.cancel_dump_traceback_later()
assert (a.balance, b.balance) == (1000, 1000)
print(a.balance + b.balance)
`),
      steps(
        "`transfer(a, b, 1)` and `transfer(b, a, 1)` run **simultaneously** in opposite directions 500 times each.",
        "Instead of locking `source` then `target`, both calls sort the pair by unique `acc.key` so **both threads always lock Account 1 before Account 2**.",
        "That makes circular wait mathematically impossible (assuming unique, stable keys and one canonical `Account` object per key).",
        "The `faulthandler` watchdog cancels cleanly in `finally:`. Remember: a watchdog *records* a hang, it cannot break one—use a separate supervisor process for hard test timeouts."
      ),
      h("Example 2 · Capturing live thread stacks cleanly"),
      py("stack_sample.py · capture a controlled wait without hanging the process", `
from threading import Event, Thread
import faulthandler
import tempfile

ready, release = Event(), Event()

def await_release() -> None:
    ready.set()
    release.wait(timeout=5)

thread = Thread(target=await_release, name="diagnostic-reader")
thread.start()
try:
    if not ready.wait(timeout=2):
        raise TimeoutError("worker failed to start")
    with tempfile.TemporaryFile(mode="w+b") as report:
        faulthandler.dump_traceback(file=report, all_threads=True)
        report.seek(0)
        print("worker visible", b"await_release" in report.read())
finally:
    release.set()
    thread.join(timeout=6)
assert not thread.is_alive()
`),
      "This demonstrates how to inspect every thread's Python stack programmatically inside a test or diagnostic endpoint—and verify the background thread actually stopped before exiting."
    ], [
      h("Common beginner mistakes"),
      list(
        "**Assuming `RLock` prevents deadlocks:** `RLock` only lets the *same* thread re-enter its own lock without blocking. It does **nothing** to stop Thread 1 holding A→waiting for B while Thread 2 holds B→waiting for A.",
        "**Timing out without releasing already-held locks:** A bare timeout without rollback can leave one lock acquired or state half-updated. Always use `with` context managers.",
        "**Doing callbacks, logging, or network calls inside a lock:** Hidden calls can acquire *another* lock or block on I/O, quietly introducing cycles.",
        "**Holding a lock while pushing into a full queue:** If the consumer needs that same lock to drain the queue, producer and consumer deadlock permanently."
      ),
      h("Trade-offs"),
      list(
        "**Randomized backoff retries:** When you can't enforce a single global order, release **all** held locks before sleeping a short bounded random jitter and retrying—otherwise retries can livelock.",
        "**Snapshotting vs. holding locks:** Copying needed state under the lock and publishing outside it shortens hold times and eliminates callback deadlocks when consistency allows."
      )
    ], [
      takeaway(
        "Deadlock requires a **circular wait**; acquiring multiple locks in one consistent global order (e.g., sorted by unique ID) eliminates it.",
        "Distinguish **deadlock** (stuck, idle CPU), **livelock** (busy retrying, zero commits), and **starvation** (overall OK, one caller waiting forever).",
        "Keep I/O, callbacks, and blocking queue puts **outside** locks, and use `faulthandler` to capture thread stacks during hangs."
      ),
      ask("Two dumps show a producer waiting on a full queue and a consumer waiting for the producer’s lock. Where do you break the cycle?",
        "Never block on a full queue while holding the lock needed to drain it. Construct an immutable item inside the lock, **release the lock**, and *then* enqueue the item. If enqueueing and state mutation must succeed atomically together, move both into a transactional outbox."),
      ask("A watchdog fired but the next stack dump shows progress. Should the incident be closed?",
        "No—treat it as a real latency signal. Inspect maximum queue age, lock hold duration, and request deadlines. Lock convoys, starvation, or stalled external calls often recover on their own while still violating SLOs. Compare several snapshots and per-resource metrics.")
    ], [
      ex(1, "Spot the lock-order cycle", "Easy",
        "Function `move(x, y)` acquires `with x.lock, y.lock:`. Thread 1 calls `move(A, B)` while Thread 2 calls `move(B, A)`. Explain why it deadlocks and show the two-line fix.",
        "Which of the four deadlock conditions can you break by comparing `x.key` and `y.key`?",
        [
          py("break_cycle.py · canonical lock ordering", `
# Before (deadlocks on opposite calls):
#   with x.lock, y.lock:
#
# After (breaks circular wait):
def move(x, y) -> None:
    first, second = (x, y) if x.key < y.key else (y, x)
    with first.lock, second.lock:
        ...
`),
          "Sorting `(x, y)` by unique, immutable `key` guarantees both threads acquire the lower-keyed lock first, breaking circular wait."
        ]),
      ex(2, "Avoid holding a lock across queue.put", "Medium",
        "Fix a producer method `publish(item)` that currently holds `self._lock` while calling `self._queue.put(item)` (risking deadlock if the consumer needs `self._lock`).",
        "Record state under `self._lock`, exit the `with` block, and call `self._queue.put(...)` outside it.",
        [
          py("safe_publish.py · stage under lock, enqueue after release", `
from queue import Queue
from threading import Lock

class Publisher:
    def __init__(self, maxsize: int = 2) -> None:
        self._lock = Lock()
        self._seq = 0
        self._queue: Queue[tuple[int, str]] = Queue(maxsize=maxsize)

    def publish(self, payload: str) -> None:
        with self._lock:
            self._seq += 1
            message = (self._seq, payload)
        # Lock released before potentially blocking on queue capacity
        self._queue.put(message, timeout=2.0)

    def next_seq(self) -> int:
        with self._lock:
            return self._seq

p = Publisher(maxsize=1)
p.publish("hello")
assert p.next_seq() == 1
print("staged safely:", p.next_seq())
`),
          "A consumer calling `next_seq()` can no longer deadlock against a producer blocked inside `self._queue.put(...)`."
        ]),
      ex(3, "Multi-thread deadlock check with faulthandler dump", "Challenging",
        "Write a self-contained test that uses `transfer` across **3** accounts (`A(1)`, `B(2)`, `C(3)`) with threads transferring in a cycle `A→B`, `B→C`, `C→A` 300 times each. Guard it with `faulthandler.dump_traceback_later(3)` (cancelled in `finally:`) and assert total money stays strictly `3000`.",
        "Follow `ordered_transfer.py`: sort `(source, target)` by `acc.key` inside `transfer`, and verify each account balance + sum across all three accounts.",
        [
          py("three_way_transfer.py · cycle-free 3-account stress check", `
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from threading import Lock
import faulthandler

@dataclass(slots=True)
class Account:
    key: int
    balance: int
    lock: Lock = field(default_factory=Lock, repr=False, compare=False)

def transfer(source: Account, target: Account, amount: int) -> None:
    if amount <= 0 or source.key == target.key:
        raise ValueError("invalid transfer")
    low, high = sorted((source, target), key=lambda acc: acc.key)
    with low.lock, high.lock:
        if source.balance < amount:
            raise ValueError("insufficient funds")
        source.balance -= amount
        target.balance += amount

def run_leg(src: Account, dst: Account) -> None:
    for _ in range(300):
        transfer(src, dst, 1)

a, b, c = Account(1, 1000), Account(2, 1000), Account(3, 1000)
faulthandler.dump_traceback_later(3)
try:
    with ThreadPoolExecutor(3) as pool:
        jobs = [pool.submit(run_leg, a, b),
                pool.submit(run_leg, b, c),
                pool.submit(run_leg, c, a)]
        for job in jobs:
            job.result(timeout=10)
finally:
    faulthandler.cancel_dump_traceback_later()

assert (a.balance, b.balance, c.balance) == (1000, 1000, 1000)
print("total conserved:", a.balance + b.balance + c.balance)
`),
          "Even though logical money flows form a triangle (`A→B→C→A`), lock acquisition strictly obeys `1 < 2 < 3`, so no cycle can ever form."
        ])
    ], [
      quiz(
        mcq(
          "You replace `threading.Lock` with `threading.RLock` in `transfer(source, target)`. Does that fix the deadlock when `transfer(a, b)` and `transfer(b, a)` run concurrently?",
          [
            "Yes—`RLock` automatically sorts locks across threads.",
            "No—`RLock` only lets the *same* thread re-acquire a lock it already owns; two threads locking in opposite orders still deadlock.",
            "Yes—`RLock` converts deadlocks into `TimeoutError`.",
            "No—`RLock` works only with `asyncio`."
          ],
          1,
          "Re-entrancy helps when one thread recursively acquires the same lock, not when two distinct threads hold each other's needed lock."
        ),
        mcq(
          "CPU usage is high, retry counters are skyrocketing, and zero transactions commit. Which failure mode best matches?",
          [
            "Deadlock",
            "Starvation",
            "Memory leak",
            "Livelock"
          ],
          3,
          "In a livelock, participants stay active and keep retrying/reacting to each other without ever committing useful work—unlike deadlock, where blocked threads sit idle."
        ),
        mcq(
          "Which of the four classical deadlock conditions is broken by sorting `(source, target)` by unique `key` before acquiring both locks?",
          [
            "Circular wait",
            "Mutual exclusion",
            "No preemption",
            "Hardware atomicity"
          ],
          0,
          "Acquiring locks in one strict total order guarantees no cycle of threads can ever wait on each other."
        ),
        mcq(
          "What information does `faulthandler.dump_traceback_later(...)` give you in CPython 3.13?",
          [
            "An automatic fix that unlocks deadlocked mutexes.",
            "Exact SQL queries executed by the database.",
            "Python stack tracebacks for threads after the timeout, but **not** a lock-ownership graph.",
            "A list of unused variables on the heap."
          ],
          2,
          "`faulthandler` prints Python stacks so you can see where threads are waiting; it does not automatically report which thread owns which lock."
        )
      )
    ]),

    // =========================================================================
    // 9. Synchronization primitives
    // =========================================================================
    lesson([
      "Pick a synchronization primitive by the **exact rule (invariant)** you need to enforce—don't reach for `Lock` for everything. Think of them like everyday coordination tools: a **bathroom latch (`Lock`)** allows one person inside; **parking-lot passes (`Semaphore`)** cap how many cars enter at once; a **starting gun (`Event`)** signals \"go!\" and stays fired until reset; a **waiting-room pager (`Condition`)** wakes you when a custom rule becomes true; and a **conveyor belt (`Queue`)** hands actual items safely from producer to consumer.",
      "Always match the primitive to your **scheduler** as well. A blocking `threading.Lock` can freeze an entire `asyncio` event loop, while an `asyncio.Lock` only coordinates tasks on its own loop and is **not** thread-safe.",
      glossary(
        ["Lock", "Basic mutual-exclusion primitive allowing one holder at a time. Not tied to an owning thread."],
        ["RLock", "Re-entrant lock tracking the owning OS thread and recursion depth. Tasks on one event-loop thread share that thread identity!"],
        ["Semaphore / BoundedSemaphore", "Permit counter limiting concurrent occupancy. `BoundedSemaphore` raises `ValueError` if released more times than acquired."],
        ["Event", "A persistent boolean flag that wakes waiting callers when set, remaining set until explicitly cleared."],
        ["Condition", "Pairs a lock with a wait queue so callers can sleep until a state predicate (checked inside `wait_for(...)`) becomes true."],
        ["asyncio.Lock", "Event-loop-safe lock that suspends contending tasks fairly instead of blocking the OS thread."]
      )
    ], [
      h("Choosing the right primitive"),
      table(
        ["Primitive", "Semantics", "Important edge"],
        ["`threading.Lock`", "One holder at a time. Not owner-bound.", "Waiter wakeup order is unspecified."],
        ["`threading.RLock`", "Tracks owning thread and recursion depth.", "Owner must release every acquisition. Tasks on one thread **share** that thread identity."],
        ["`Semaphore`", "`acquire` decrements permits; `release` increments them.", "Does **not** limit how many waiters queue up, or requests per second."],
        ["`BoundedSemaphore`", "Rejects releases exceeding the initial permit count.", "Great for catching accidental double-releases."],
        ["`Event`", "A set flag wakes waiters and stays set until cleared.", "Multiple `set()` calls do not count separate messages."],
        ["`Condition`", "`wait()` releases the lock, sleeps, and reacquires before returning.", "Notification does **not** transfer the lock or guarantee the predicate is still true."],
        ["`asyncio.Lock`", "Suspends contending tasks and serves queued waiters fairly.", "No thread safety. Keep work inside the lock short."]
      ),
      h("Conditions and the semaphore-vs-rate-limit trap"),
      list(
        "**Always use `condition.wait_for(predicate, timeout)`:** Because another waiter can grab the state before a woken thread reacquires the lock (or a spurious wakeup can occur), re-checking the predicate in a loop is essential. `wait_for` handles that *and* tracks the remaining timeout budget. Update state and call `notify`/`notify_all` while holding the lock.",
        "**Concurrency limit ≠ rate limit:** A `Semaphore(10)` limits you to 10 *simultaneous* requests. If each request takes only **10 ms**, those 10 permits can finish roughly **1,000 requests/sec**! If the upstream API allows only 10 *starts* per second, you need a separate rate limiter."
      )
    ], [
      h("Example 1 · Weighted admission control with Condition"),
      py("byte_budget.py · block admission by bytes rather than item count", `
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
`),
      steps(
        "The `Condition`'s lock guards **only** the `self.free` accounting—not the actual caller work inside `yield`.",
        "If `size=300` arrives while only `224` bytes are free, `wait_for(...)` returns `False` at the deadline and raises `TimeoutError` without overcommitting.",
        "In `finally:`, bytes are returned and **`notify_all()`** wakes every waiting caller—essential because different waiters ask for *different sizes*! Using `notify()` (waking just one) could wake a waiter needing `900` bytes while a waiter needing `100` bytes stays asleep.",
        "Note the fairness trade-off: a constant stream of tiny requests could starve a large `1024`-byte request. Add FIFO reservations when bounded wait times matter."
      ),
      h("Example 2 · Restoring an async permit on cancellation"),
      py("permit_cleanup.py · verify cancellation restores an async permit", `
import asyncio

async def main() -> None:
    slots = asyncio.BoundedSemaphore(1)
    entered = asyncio.Event()

    async def worker() -> None:
        async with slots:
            entered.set()
            await asyncio.Event().wait()

    async with asyncio.timeout(3):
        async with asyncio.TaskGroup() as group:
            job = group.create_task(worker())
            await entered.wait()
            job.cancel()
        async with slots:
            print("permit recovered")

asyncio.run(main())
`),
      "Using `async with slots:` guarantees that when `job.cancel()` interrupts `worker()`, the permit is cleanly returned before the `TaskGroup` exits—so the final `async with slots:` succeeds immediately without hanging."
    ], [
      h("Common beginner mistakes"),
      list(
        "**Using `threading.RLock` across `asyncio` coroutines:** All tasks on an event loop run on the *same* OS thread, so `threading.RLock` thinks both tasks are the same owner and lets **both enter simultaneously**!",
        "**Using `threading.Lock` across an `await`:** Holding a blocking OS lock while awaiting can freeze the entire event loop thread.",
        "**Using `notify()` when waiters have different predicates:** The woken thread may still be ineligible and go back to sleep, stranding another eligible thread forever.",
        "**Reserving memory *after* reading the payload:** Reserve byte budget *before* allocating a huge buffer, and hold the reservation until downstream consumers release it."
      ),
      h("Trade-offs"),
      list(
        "**`notify_all()` vs. targeted queues:** `notify_all()` is simple and correct for modest contention, while heavy contention with many waiter sizes benefits from an explicit eligible-waiter queue.",
        "**`Semaphore` vs. `BoundedSemaphore`:** Always prefer `BoundedSemaphore` when permits are fixed—it turns accidental extra `release()` calls into loud bugs instead of silently raising capacity."
      )
    ], [
      takeaway(
        "Match the primitive to the rule: `Lock` for mutual exclusion, `BoundedSemaphore` for fixed concurrent slots, `Event` for persistent flags, and `Condition.wait_for()` for custom predicates.",
        "Never mix `threading.Lock`/`RLock` across `await` boundaries—use `asyncio` primitives inside coroutines.",
        "A semaphore limits **concurrent occupancy**, not **requests per second**; fast requests recycle permits rapidly."
      ),
      ask("Why does one batch hang after switching from notify_all to notify?",
        "When waiters check **different predicates** (such as different byte sizes), `notify()` can wake a waiter that still cannot proceed and goes right back to sleep—leaving a smaller eligible waiter stuck forever. Use `notify_all()` under modest contention, or maintain an explicit queue of eligible waiters."),
      ask("A service respects its connection limit yet receives rate-limit responses. Is the semaphore broken?",
        "Probably not—measure **starts per second** and **concurrent occupancy** separately. A 10-permit semaphore with 10 ms requests allows ~1,000 requests/second. Add a rate limiter matching the upstream quota's actual scope, count retries, and honor `Retry-After` headers.")
    ], [
      ex(1, "Catch an extra release with BoundedSemaphore", "Easy",
        "Show in 8 lines how `threading.Semaphore(2)` silently grows to `3` permits after an accidental extra `.release()`, while `threading.BoundedSemaphore(2)` catches the bug immediately by raising `ValueError`.",
        "Call `.release()` once without a matching `.acquire()` on both primitives.",
        [
          py("bounded_check.py · detect accidental permit inflation", `
from threading import BoundedSemaphore, Semaphore

loose = Semaphore(2)
loose.release()  # silent bug: now holds 3 permits!
assert loose._value == 3

strict = BoundedSemaphore(2)
try:
    strict.release()
except ValueError as exc:
    print("caught extra release:", exc)
else:
    raise AssertionError("extra release went unnoticed")
`),
          "Always prefer `BoundedSemaphore` (and `with sem:` / `async with sem:`) whenever capacity should never exceed its configured limit."
        ]),
      ex(2, "Why threading.RLock fails in asyncio", "Medium",
        "Demonstrate that two `asyncio` tasks acquiring the *same* `threading.RLock` across an `await asyncio.sleep(0.01)` overlap inside the \"protected\" section (reaching `inside == 2`), then fix it with `asyncio.Lock` so `max_inside == 1`.",
        "Track `inside` and `max_inside` counters inside `worker()`. Because both tasks share one OS thread, `threading.RLock` grants re-entrant entry to the second task!",
        [
          py("rlock_vs_async_lock.py · thread identity is shared by all tasks", `
import asyncio
from threading import RLock

async def test(lock, use_async: bool) -> int:
    inside = 0
    peak = 0

    async def worker() -> None:
        nonlocal inside, peak
        if use_async:
            async with lock:
                inside += 1
                peak = max(peak, inside)
                await asyncio.sleep(0.01)
                inside -= 1
        else:
            with lock:
                inside += 1
                peak = max(peak, inside)
                await asyncio.sleep(0.01)
                inside -= 1

    await asyncio.gather(worker(), worker())
    return peak

async def main() -> None:
    broken_peak = await test(RLock(), use_async=False)
    fixed_peak = await test(asyncio.Lock(), use_async=True)
    assert broken_peak == 2 and fixed_peak == 1
    print("RLock peak:", broken_peak, "asyncio.Lock peak:", fixed_peak)

asyncio.run(main())
`),
          "Because `RLock` tracks ownership by **OS thread ID**, every task running on the event loop looks like the same owner. Use `asyncio.Lock` for coroutine mutual exclusion."
        ]),
      ex(3, "FIFO-fair ByteBudget", "Challenging",
        "Modify `ByteBudget` from the lesson so a large request (e.g., `1024` bytes) cannot be starved by smaller requests jumping ahead of it in line. Waiters must acquire capacity strictly in arrival order.",
        "Keep a `collections.deque` of ticket objects (e.g., `object()`) inside `self.changed`. A waiter's predicate checks **both** `queue[0] is my_ticket` **and** `self.free >= size`! Remove the ticket on exit or timeout in `finally:` and call `notify_all()`.",
        [
          py("fifo_byte_budget.py · eliminate starvation with arrival tickets", `
from collections import deque
from collections.abc import Iterator
from contextlib import contextmanager
from threading import Condition

class FairByteBudget:
    def __init__(self, capacity: int) -> None:
        if capacity <= 0:
            raise ValueError("invalid capacity")
        self.capacity = capacity
        self.free = capacity
        self.waiters: deque[object] = deque()
        self.changed = Condition()

    @contextmanager
    def hold(self, size: int, timeout: float) -> Iterator[None]:
        if not 0 < size <= self.capacity:
            raise ValueError("invalid size")
        ticket = object()
        with self.changed:
            self.waiters.append(ticket)
            try:
                ok = self.changed.wait_for(
                    lambda: self.waiters[0] is ticket and self.free >= size,
                    timeout,
                )
                if not ok:
                    raise TimeoutError("admission deadline")
                self.free -= size
            finally:
                self.waiters.remove(ticket)
                self.changed.notify_all()
        try:
            yield
        finally:
            with self.changed:
                self.free += size
                self.changed.notify_all()

budget = FairByteBudget(1024)
with budget.hold(1024, 1):
    assert budget.free == 0
assert budget.free == 1024
print("fair budget verified")
`),
          "Notice that removing `ticket` inside `finally:` also calls `notify_all()` so if the head waiter times out, the next waiter in line wakes immediately."
        ])
    ], [
      quiz(
        mcq(
          "An API allows 10 request *starts per second*. Your service protects calls with `asyncio.Semaphore(10)`, and each call takes 20 ms. Why do you still get HTTP 429 rate-limit errors?",
          [
            "`asyncio.Semaphore(10)` only allows 1 request at a time.",
            "Semaphores reset to zero after every HTTP call.",
            "With 20 ms latency, 10 concurrent permits can finish roughly **500 requests per second**, far above the 10/sec start rate.",
            "429 errors happen only when using `BoundedSemaphore`."
          ],
          2,
          "A semaphore bounds **concurrency** (simultaneous in-flight requests), not **rate** (starts per second). Add a separate rate limiter."
        ),
        mcq(
          "In `ByteBudget.hold()`, why does the `finally:` block call `notify_all()` instead of `notify()`?",
          [
            "`notify()` works only with `RLock`.",
            "Waiters request different byte sizes; `notify()` might wake a large waiter that still cannot fit while leaving a smaller eligible waiter asleep.",
            "`notify_all()` frees memory faster.",
            "`notify()` raises `RuntimeError` inside a context manager."
          ],
          1,
          "When waiters have different eligibility predicates, waking only one arbitrary waiter can stall other waiters that could already proceed."
        ),
        mcq(
          "Why is `threading.RLock` broken for protecting a critical section spanning an `await` across two `asyncio` tasks?",
          [
            "`RLock` automatically releases during `await`.",
            "`RLock` cannot be acquired inside `async def`.",
            "`RLock` deletes task context variables.",
            "All `asyncio` tasks on a loop share the **same OS thread**, so `RLock` treats the second task as the current owner and lets both enter simultaneously."
          ],
          3,
          "`threading.RLock` tracks ownership by OS thread ID, which is identical for every coroutine running on the same event loop."
        ),
        mcq(
          "Which statement accurately describes `Condition.wait_for(predicate, timeout)`?",
          [
            "It checks `predicate`, releases the lock while waiting, re-checks `predicate` after wakeup, and tracks the remaining timeout budget.",
            "It checks `predicate` once before sleeping and assumes it is true when woken.",
            "It prevents other threads from calling `notify()` until timeout.",
            "It replaces the need to hold the condition's lock when modifying shared state."
          ],
          0,
          "`wait_for` safely handles spurious wakeups and competing waiters by re-evaluating the predicate after reacquiring the lock while honoring the total timeout."
        )
      )
    ]),

    // =========================================================================
    // 10. Memory profiling
    // =========================================================================
    lesson([
      "When a Python service's memory graph climbs steadily, there are actually **three completely different causes** that look identical on an OS dashboard: **(1) high allocation rate** (lots of short-lived garbage), **(2) retention / leaks** (live references still pointing to old objects), and **(3) allocator/OS residency** (freed pages still kept mapped by Python or C allocators).",
      "A single graph of **RSS** (Resident Set Size) is like watching a city's water bill without checking the pipes—it cannot tell you *who* left a faucet open. Start by picking a profiling tool that can tell those three causes apart.",
      "Always measure at **equivalent lifecycle points**: warm up imports, caches, and pools first; run a fixed batch of requests; let queues drain; and take a snapshot. Repeat with identical inputs and compare **net growth per operation** alongside **peak memory** and **backlog size**.",
      glossary(
        ["RSS / PSS", "RSS is resident RAM mapped into a process (double-counting shared pages). PSS splits shared pages proportionally across sharing processes."],
        ["tracemalloc", "Standard-library profiler that records Python allocation tracebacks so you can diff where surviving memory was *created*."],
        ["Retention root", "A long-lived object (like a global list, cache, or singleton) whose reference chain keeps other objects alive."],
        ["weakref", "A non-owning reference to an object. Checking `ref() is None` after dropping roots proves whether the object was truly reclaimed."],
        ["objgraph", "Optional inspection library that traces incoming reference chains (`find_backref_chain`) back to the owning root."],
        ["Memray", "Optional memory profiler capable of capturing both Python and **native C/C++** allocation stacks and generating flame graphs."]
      )
    ], [
      h("Matching the tool to the question"),
      "One crucial mental model: `tracemalloc` answers **where a surviving block was allocated**, *not* **which registry is keeping it alive right now**. Once you spot an accumulating line, follow incoming references (`weakref`, `gc`, `objgraph`) back to the long-lived owner.",
      table(
        ["Instrument", "Question answered", "Blind spot or cost"],
        ["`tracemalloc` snapshots", "Which lines or allocation tracebacks account for net growth between two points?", "Only traced Python allocations since tracing started. Deep frame counts consume memory."],
        ["`get_traced_memory` / `reset_peak`", "How much is live *now*, and how high did traced bytes climb in this window?", "A peak gives no ownership path. `reset_peak` does not clear existing traces."],
        ["`gc`, `weakref`, and `objgraph`", "Which tracked objects survive, and what reference path leads back to an owner?", "Not every object is GC-tracked. Inspection tools create references of their own."],
        ["Memray with native traces", "Which allocation stacks—including C extension calls—drive a peak?", "Trace files and native unwinding add overhead. Coverage depends on allocator and platform."],
        ["OS resident & private pages", "Did actual resident RAM or copy-on-write cost grow?", "Freed blocks can stay mapped. Shared pages count differently in RSS vs. PSS."]
      ),
      "Remember the difference between an **isolated cycle** and a **reachable cycle**. Calling `gc.collect()` breaks cycles that have no external owners, which helps confirm whether objects are merely cyclic garbage—it **cannot** free a cycle that a global monitoring list still points to."
    ], [
      h("Example 1 · Finding the owner behind a growing allocation"),
      py("retained_callbacks.py · find the owner of a growing allocation site", `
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
`),
      steps(
        "`tracemalloc.start(8)` begins tracking allocations with up to 8 stack frames. We run `gc.collect()` and capture the baseline snapshot `start`.",
        "`attach()` creates 128 `Session` objects, each holding a **32 KiB `bytearray`** (about **4 MiB** total) *plus* a self-cycle (`session.peer = session`).",
        "Crucially, `listeners.append(session.size)` appends a **bound method** to the global `listeners` list—and every bound method holds a strong reference to its `Session` via `__self__`!",
        "Even after `gc.collect()`, all 128 weakref probes stay alive (`ref() is not None`). The snapshot diff flags the `bytearray` line as the allocation site.",
        "Once `listeners.clear()` removes the external root, `gc.collect()` breaks the self-cycles and **every probe becomes `None`**."
      ),
      h("Optional · Memray native profiling"),
      bash("Optional · Memray on a supported host, using a fresh output filename", `
python3.13 -m memray run --native -o callbacks.bin retained_callbacks.py
python3.13 -m memray stats callbacks.bin
python3.13 -m memray flamegraph -o callbacks.html callbacks.bin
`),
      "For an independent Memray run, copy the script without `tracemalloc` instrumentation while keeping the same workload and assertions. The default flame graph highlights the **high-water mark** (peak), whereas an end-of-run leak view can miss a huge transient spike that got freed.",
      note("The optional `objgraph` and Memray workflows require separate installations. `retained_callbacks.py` runs with the Python standard library alone."),
      h("Optional · Tracing ownership back with objgraph"),
      py("ownership_path.py · optional objgraph back-reference query", `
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
`),
      "Run `objgraph` only in a disposable worker. Notice the returned chain runs `list → method → Subscriber`. Drop `target` and `chain` before re-running any lifetime check—because inspection results themselves hold strong references!"
    ], [
      h("Common beginner mistakes"),
      list(
        "**Trusting a flat snapshot diff for spike problems:** If every request allocates and frees a 100 MiB temporary, `end - start` looks flat while your peak RAM OOM-kills the container. Always check `peak` and allocation rate too.",
        "**Blaming the allocation line instead of the owner:** Seeing `json.loads` at the top of `tracemalloc` doesn't mean the JSON decoder leaks—it just created the objects something else kept alive.",
        "**Forgetting native memory:** If `tracemalloc` stays flat while OS private pages keep rising, investigate C extensions, memory mappings, thread stacks, or allocator fragmentation.",
        "**Retaining objects through inspection tools:** Enabling `gc.DEBUG_SAVEALL` or leaving `objgraph` results in a variable prevents the very objects you're investigating from being freed."
      ),
      h("Trade-offs"),
      list(
        "**Profiling overhead & security:** Deep tracebacks and native unwinding slow workloads and can capture sensitive file paths or request data. Profile isolated canaries, keep captures short, and always compare with an uninstrumented baseline.",
        "**Worker recycling as a fix:** Restarting workers periodically contains leaks temporarily, but never fixes the root cause—preserve snapshots before recycling."
      )
    ], [
      takeaway(
        "Distinguish **allocation rate**, **live retention (leaks)**, and **allocator/OS residency**—RSS alone cannot tell them apart.",
        "`tracemalloc` tells you *where* surviving objects were **allocated**; follow incoming references (`weakref`, `gc`, `objgraph`) to find *who* **owns** them.",
        "Always snapshot at equivalent warmed lifecycle points and watch **both** net growth (`compare_to`) and transient **peak** memory."
      ),
      ask("The allocation points to JSON decoding, but replacing the decoder does not stop growth. Why?",
        "The decoder is probably just constructing the dicts/lists that another structure refuses to let go of. Trace a surviving record back to caches, pending tasks, log handlers, or callback registries. Break one candidate ownership edge in a controlled test and verify that weakref probes clear and the growth slope flattens."),
      ask("Memory drops only after worker recycling. Is that an acceptable fix?",
        "Only as **temporary containment** (with staggered restarts and bounded overlap). It never resolves the underlying leak. Capture `tracemalloc` or Memray evidence across equal workload windows and budget memory for both old and replacement workers plus in-flight requests.")
    ], [
      ex(1, "Prove a bound method keeps its instance alive", "Easy",
        "Using `weakref.ref`, prove that storing `obj.ping` (a bound method) inside a list keeps `obj` alive even after `del obj`, and that clearing the list lets `obj` be collected.",
        "Define a small class with a `ping` method, grab `ref = weakref.ref(obj)`, append `obj.ping`, delete `obj`, and check `ref() is not None` before clearing the list.",
        [
          py("bound_method_ref.py · hidden strong reference via __self__", `
import gc
import weakref

class Widget:
    def ping(self) -> str:
        return "pong"

callbacks = []
w = Widget()
probe = weakref.ref(w)
callbacks.append(w.ping)
del w
gc.collect()
assert probe() is not None  # bound method keeps Widget alive via __self__
callbacks.clear()
gc.collect()
assert probe() is None
print("reclaimed after clearing callbacks")
`),
          "A bound method stores a strong reference to its receiver in `__self__`. Always unregister callbacks on teardown."
        ]),
      ex(2, "Snapshot diff to spot the leaking line", "Medium",
        "Write a short `tracemalloc` check that warms up, takes a baseline snapshot, calls a helper `leak_once()` 50 times (appending `bytearray(16_384)` into a list), takes a second snapshot, and prints the top allocation site from `compare_to(..., \"lineno\")`.",
        "Call `tm.reset_peak()` before the loop too so you can inspect both live growth and peak bytes via `tm.get_traced_memory()`.",
        [
          py("tm_diff.py · compare two snapshots after warming up", `
import gc
import tracemalloc as tm

bucket: list[bytearray] = []

def leak_once() -> None:
    bucket.append(bytearray(16_384))

tm.start(4)
try:
    gc.collect()
    tm.reset_peak()
    before = tm.take_snapshot()
    for _ in range(50):
        leak_once()
    gc.collect()
    after = tm.take_snapshot()
    top = after.compare_to(before, "lineno")[0]
    print("top growth:", top)
    live, peak = tm.get_traced_memory()
    print(f"live={live}B peak={peak}B")
    assert live >= 50 * 16_384
finally:
    bucket.clear()
    tm.stop()
`),
          "`compare_to(before, \"lineno\")` isolates net *surviving* growth between the two points, pointing straight to `bytearray(16_384)`."
        ]),
      ex(3, "Catch a transient peak hidden by flat diffs", "Challenging",
        "Simulate a request handler that allocates a **2 MiB** temporary `bytearray`, computes its length, and discards it—so `after.compare_to(before)` shows ~0 growth. Prove with `tracemalloc.reset_peak()` and `get_traced_memory()` that you can still catch the hidden 2 MiB spike.",
        "Compare `live` bytes vs. `peak` bytes immediately after the loop without retaining any reference to the temporary buffer.",
        [
          py("peak_spike.py · flat diff can still hide a big peak", `
import gc
import tracemalloc as tm

def handle_request() -> int:
    scratch = bytearray(2_097_152)  # 2 MiB temporary
    return len(scratch)

tm.start(4)
try:
    gc.collect()
    before = tm.take_snapshot()
    tm.reset_peak()
    for _ in range(5):
        assert handle_request() == 2_097_152
    gc.collect()
    after = tm.take_snapshot()
    live, peak = tm.get_traced_memory()
    diff_bytes = sum(s.size_diff for s in after.compare_to(before, "lineno"))
    print(f"diff={diff_bytes}B live={live}B peak={peak}B")
    assert peak >= 2_097_152 and live < 100_000
finally:
    tm.stop()
`),
          "Even though live retention barely moved, `peak` jumped past **2 MiB**. Production memory debugging needs both diff snapshots *and* peak measurements."
        ])
    ], [
      quiz(
        mcq(
          "A `tracemalloc` snapshot diff pinpoints `data = json.loads(raw)` as the top growing line. What does that prove?",
          [
            "`json.loads` has a C memory leak.",
            "Switching to `orjson` will stop the leak immediately.",
            "The objects are isolated reference cycles.",
            "The surviving objects were **allocated** on that line; you still need to follow incoming references to see **what keeps them alive**."
          ],
          3,
          "`tracemalloc` records allocation sites, not ownership chains. Find which cache, registry, or list retains those decoded objects."
        ),
        mcq(
          "Why can a global list of bound callbacks (`listeners.append(session.size)`) prevent `session` from ever being garbage-collected?",
          [
            "Lists disable cyclic GC across the whole process.",
            "`weakref` disables garbage collection on `Session`.",
            "Each bound method holds a strong reference to its instance via `__self__`, keeping `session` reachable from the global list.",
            "Bound methods are immortal objects in Python 3.13."
          ],
          2,
          "Appending `session.size` keeps a strong reference to `session` through `__self__` until the callback is explicitly removed from `listeners`."
        ),
        mcq(
          "A worker allocates and frees a 500 MiB temporary buffer on every request. What will `after.compare_to(before)` (taken between idle requests) show?",
          [
            "Near-zero net growth—hiding the massive transient peak unless you also inspect `get_traced_memory()` peak or Memray's high-water mark.",
            "It always reports 500 MiB of growth.",
            "A negative number equal to -500 MiB.",
            "A `MemoryError` inside `tracemalloc`."
          ],
          0,
          "Snapshot diffs show only **net surviving** changes between two points, so freed transient spikes disappear from the diff."
        ),
        mcq(
          "Why should you warm up imports, caches, and pools *before* taking your baseline memory snapshot?",
          [
            "`tracemalloc` crashes on cold imports.",
            "To separate normal one-time startup allocations from genuine per-operation retention growth.",
            "Warm-up automatically deletes reference cycles.",
            "So RSS equals PSS."
          ],
          1,
          "Comparing snapshots taken at equivalent warmed lifecycle points prevents mistaking normal startup caching for a leak."
        )
      )
    ]),

    // =========================================================================
    // 11. CPU profiling
    // =========================================================================
    lesson([
      "Before optimizing a slow function, answer one question: **is it actually burning CPU, or is it just waiting?** **Wall-clock latency** is the total elapsed time a caller waits. **CPU time** is the actual processor work consumed.",
      "Imagine baking a cake: 10 minutes mixing batter (**CPU time**) + 40 minutes waiting for the oven (**wait time**) = 50 minutes total (**wall time**). Buying a faster mixer (rewriting Python in C) won't shave a single second off the 40-minute bake!",
      "Always pair **profiling** (answering *where* time went) with **benchmarking** (testing whether a specific change improved the outcome *without* the profiler attached)—and verify the new output matches the old output before celebrating speed.",
      glossary(
        ["Wall time (perf_counter_ns)", "Monotonic elapsed real-world time including sleeps, locks, queueing, and I/O waits."],
        ["CPU time (process_time_ns)", "Sum of processor time consumed across threads of this process, excluding sleeps and child processes."],
        ["tottime vs. cumtime", "`tottime` (self time) counts time inside a function *excluding* its callees. `cumtime` *includes* all callees."],
        ["Deterministic profiler (cProfile)", "Records every Python function entry and exit—exact call counts, but adds noticeable overhead to tiny hot functions."],
        ["Sampling profiler (py-spy / Scalene)", "Periodically snapshots live stacks with low overhead. Width in a flame graph reflects sample weight, not chronological order."],
        ["Amdahl's law", "Upper-bound speedup rule: speeding up a fraction `p` of total time by factor `s` yields total time `(1 - p) + p / s`."]
      )
    ], [
      h("Choosing the right clock and profiler"),
      "Dividing `process_time_ns` delta by `perf_counter_ns` delta approximates the **average number of CPU cores utilized** by the process over that interval. Near `0.0` means mostly waiting; near `1.0` means one saturated core; above `1.0` usually signals parallel native work. Use `thread_time_ns` when you need a single thread's CPU time (where supported).",
      table(
        ["Tool or view", "Use it for", "Interpretation"],
        ["`cProfile` and `pstats`", "Repeatable call-level attribution within the profiled thread.", "`tottime` excludes callees. `cumtime` includes them. Default elapsed timings can include waits."],
        ["`py-spy`", "External sampling of Python stacks for a running or launched workload.", "Sample proportions estimate where stacks spend time. Short phases and sleeping-thread filters affect visibility."],
        ["Scalene", "Line-oriented attribution across Python execution, native work, and memory on supported systems.", "Check sampling windows, available metrics, and version-specific support."],
        ["Flame graph", "Inspecting frequently sampled paths and callers.", "Width = sample weight. Vertical position = stack depth. Horizontal position does **not** encode time."]
      ),
      "Keep profiler blind spots in mind: deterministic profiling (`cProfile`) taxes tiny functions disproportionately at call boundaries, while sampling profilers can miss a rare but catastrophic stall. In `asyncio`, a coroutine suspended at `await` can make a caller look slow even though it spent zero CPU. Correlate profiles with tracing spans, loop lag, and queue metrics."
    ], [
      py("cpu_probe.py · compare elapsed and CPU clocks before reading a profile", `
from collections import Counter
from cProfile import Profile
from pstats import SortKey, Stats
from time import perf_counter_ns, process_time_ns, sleep

def normalize(value: str) -> str:
    return value.strip().casefold()

def aggregate(rows: list[str]) -> Counter[str]:
    return Counter(normalize(row) for row in rows)

def workload(rows: list[str]) -> Counter[str]:
    sleep(0.020)  # controlled waiting interval
    return aggregate(rows)

if __name__ == "__main__":
    rows = [" East ", "WEST", "east", " North"] * 40_000
    expected = Counter(east=80_000, west=40_000, north=40_000)
    wall, cpu = perf_counter_ns(), process_time_ns()
    actual = workload(rows)
    elapsed = (perf_counter_ns() - wall) / 1e6
    used = (process_time_ns() - cpu) / 1e6
    assert actual == expected
    print(f"wall={elapsed:.2f}ms cpu={used:.2f}ms")
    profile = Profile()
    measured = profile.runcall(workload, rows)
    assert measured == actual
    stats = Stats(profile).strip_dirs()
    stats.sort_stats(SortKey.CUMULATIVE).print_stats(6)
    stats.sort_stats(SortKey.TIME).print_stats(6)
`),
      h("Step-by-step walkthrough"),
      steps(
        "The **unprofiled** run captures `perf_counter_ns()` and `process_time_ns()` around `workload(rows)` (which sleeps 20 ms, then normalizes and counts 160,000 strings). Expect `wall` to be ~20 ms larger than `cpu`.",
        "We verify `actual == expected` **before** trusting any timing.",
        "Next, `Profile().runcall(...)` repeats the workload under `cProfile` and prints two sorted views: **`SortKey.CUMULATIVE`** (highlighting `workload` and `aggregate`) and **`SortKey.TIME`** (highlighting `normalize` and inner string methods with high call counts).",
        "Never add `cumtime` of a caller (`aggregate`) and its callee (`normalize`) together—they overlap!"
      ),
      bash("Optional · launch a local workload under external samplers", `
py-spy record --rate 100 -o cpu.svg -- python3.13 cpu_probe.py
python3.13 -m scalene run --cpu-only cpu_probe.py
`),
      "For useful sampling, repeat the representative workload for several seconds in a separate driver **without** `cProfile`. Compare Python vs. native time before moving a loop across a language boundary. Sampling another live process can require host permissions, so prefer a dedicated test process.",
      h("Estimate the ceiling"),
      "If normalization truly occupies **40%** of uninstrumented elapsed time and you make it **4× faster**, the predicted total is `0.60 + 0.40 / 4 = 0.70` of baseline. The maximum expected speedup under those assumptions is about **1.43×**. Recalculate whenever queueing, parallelism, or input distributions shift."
    ], [
      h("Common beginner mistakes"),
      list(
        "**Benchmarking with `cProfile` turned on:** Call-boundary overhead inflates tiny pure-Python functions and can trick you into optimizing the wrong bottleneck.",
        "**Adding caller and callee `cumtime` together:** `cumtime` already includes descendants—summing them double-counts the same milliseconds.",
        "**Trusting parent-process CPU clocks for a `ProcessPoolExecutor`:** `process_time_ns()` excludes child processes!",
        "**Ignoring variance and tails in short microbenchmarks:** Warm caches, CPU frequency scaling, and skew dominate tiny runs. Alternate candidate order, test across fresh processes, and watch **p99** and memory alongside median."
      ),
      h("Trade-offs"),
      list(
        "**`cProfile` vs. sampling:** `cProfile` gives exact call counts for deterministic local debugging; `py-spy` and Scalene are far better suited for longer production-like runs with low overhead.",
        "**Low CPU-to-wall ratio doesn't pinpoint *which* wait:** Combine it with executor queue timing, lock waits, and remote call spans."
      )
    ], [
      takeaway(
        "Measure **wall time** (`perf_counter_ns`) and **CPU time** (`process_time_ns`) together first so you know whether you are computing or waiting.",
        "Use `tottime` to find expensive **leaf** functions and `cumtime` to trace **call paths**—never sum overlapping `cumtime` rows.",
        "Estimate your realistic speedup ceiling with Amdahl's law, then benchmark changes **without** the profiler attached and verify output equivalence."
      ),
      ask("A wide parent bar has almost no self time. Would rewriting the parent in C help?",
        "No—a wide bar with low self time means the parent mostly **dispatches** expensive work to callees. Inspect its children and invocation count first: reduce redundant calls, batch work across expensive boundaries, or optimize the hot leaf instead. Validate with unprofiled latency and throughput."),
      ask("A background worker’s profile suggests 80% idle time despite a queue backlog. What next?",
        "Check whether the profiler hides blocked threads and whether the backlog even belongs to that worker's partition. Measure **connection checkout**, **synchronization waits**, **partition skew**, and **rate-limit sleeps**, plus actual service time *after* dequeue.")
    ], [
      ex(1, "Estimate speedup with Amdahl's law", "Easy",
        "Write `max_speedup(fraction: float, factor: float) -> float` and calculate the maximum speedup if a step consuming **25%** of elapsed time becomes **10×** faster (and compare with speeding up a **75%** step by just **2×**).",
        "Formula: `1 / ((1 - fraction) + fraction / factor)`.",
        [
          py("amdahl.py · calculate where optimization actually pays off", `
def max_speedup(fraction: float, factor: float) -> float:
    if not 0 <= fraction <= 1 or factor <= 0:
        raise ValueError("invalid inputs")
    return 1.0 / ((1.0 - fraction) + fraction / factor)

print(f"25% @ 10x -> {max_speedup(0.25, 10):.2f}x")
print(f"75% @  2x -> {max_speedup(0.75, 2):.2f}x")
`),
          "Speeding up 25% by 10× yields only **1.29×**, while merely doubling the speed of a 75% bottleneck yields **1.60×**. Always optimize the dominant slice first!"
        ]),
      ex(2, "Compute average utilized cores", "Medium",
        "Write a helper that times a callable with both `perf_counter_ns` and `process_time_ns`, returning `(wall_ms, cpu_ms, avg_cores)`. Run it on `time.sleep(0.05)` and on `sum(range(5_000_000))` to contrast wait-bound vs. CPU-bound signatures.",
        "Guard against division by zero if `wall_ns == 0`, and compute `avg_cores = cpu_ns / wall_ns`.",
        [
          py("core_ratio.py · wall vs CPU clock ratio", `
from time import perf_counter_ns, process_time_ns, sleep

def measure(fn) -> tuple[float, float, float]:
    w0, c0 = perf_counter_ns(), process_time_ns()
    fn()
    dw, dc = perf_counter_ns() - w0, process_time_ns() - c0
    return dw / 1e6, dc / 1e6, dc / max(dw, 1)

print("sleep:", measure(lambda: sleep(0.05)))
print("sum:  ", measure(lambda: sum(range(5_000_000))))
`),
          "Expect `sleep` to show `avg_cores ≈ 0.00` and `sum` to show `avg_cores ≈ 1.00`."
        ]),
      ex(3, "Optimize and verify the hot leaf without the profiler", "Challenging",
        "Starting from `aggregate(rows)` in `cpu_probe.py`, eliminate per-duplicate work by counting raw strings *first* and normalizing only the **unique** keys. Verify exact equivalence with the original `Counter` and benchmark both **unprofiled** using `perf_counter_ns`.",
        "Build `raw = Counter(rows)`, then fold normalized keys into a final `Counter` with `result[k.strip().casefold()] += v`.",
        [
          py("fast_aggregate.py · normalize unique keys instead of every row", `
from collections import Counter
from time import perf_counter_ns

def slow_agg(rows: list[str]) -> Counter[str]:
    return Counter(r.strip().casefold() for r in rows)

def fast_agg(rows: list[str]) -> Counter[str]:
    raw = Counter(rows)
    out: Counter[str] = Counter()
    for key, count in raw.items():
        out[key.strip().casefold()] += count
    return out

rows = [" East ", "WEST", "east", " North"] * 40_000
w0 = perf_counter_ns()
expected = slow_agg(rows)
t_slow = (perf_counter_ns() - w0) / 1e6

w1 = perf_counter_ns()
actual = fast_agg(rows)
t_fast = (perf_counter_ns() - w1) / 1e6

assert actual == expected
print(f"slow={t_slow:.2f}ms fast={t_fast:.2f}ms speedup={t_slow/t_fast:.1f}x")
`),
          "Instead of calling `.strip().casefold()` **160,000** times, `fast_agg` calls it only **4** times! Note: on high-cardinality inputs where every string is unique, this extra dictionary pass can actually be *slower*—always benchmark representative data skew."
        ])
    ], [
      quiz(
        mcq(
          "An endpoint takes 200 ms wall time, and `process_time_ns` reports 3 ms of CPU time. What is the best first conclusion?",
          [
            "The endpoint spent ~98.5% of its time **waiting** (I/O, sleep, locks, or queue), not computing.",
            "Pure Python loops are burning the CPU—rewrite them in Cython.",
            "The process ran across 66 CPU cores simultaneously.",
            "`perf_counter_ns` is malfunctioning."
          ],
          0,
          "A tiny CPU-to-wall ratio means the thread was mostly waiting. Investigate downstream calls, locks, and queues instead of optimizing CPU loops."
        ),
        mcq(
          "In a `cProfile` report, `outer()` shows `cumtime=1.0s, tottime=0.01s`, and `inner()` shows `cumtime=0.99s, tottime=0.99s`. What is the total time spent in both together?",
          [
            "1.99 s",
            "1.00 s (because `outer`'s `cumtime` already includes `inner`)",
            "2.00 s",
            "0.01 s"
          ],
          1,
          "Never add `cumtime` of a caller and its callee; `cumtime` includes all descendant calls, while `tottime` (self time) excludes them."
        ),
        mcq(
          "In a CPU **flame graph**, what does the **horizontal position** (left vs. right) of a bar usually represent?",
          [
            "Exact chronological timestamp from start to end of the run.",
            "Memory address of the function.",
            "Number of threads calling the function.",
            "Usually alphabetical/grouping order—**not** time. Bar **width** represents sample weight."
          ],
          3,
          "In standard flame graphs, vertical height is stack depth and horizontal width is sample weight; left-to-right position is typically sorted alphabetically rather than chronologically."
        ),
        mcq(
          "A hot step takes **20%** of total unprofiled runtime. Even if you make it infinitely fast (0 ms), what is the maximum possible overall speedup?",
          [
            "5.0×",
            "2.0×",
            "1.25×",
            "1.20×"
          ],
          2,
          "By Amdahl's law, removing 20% leaves `80%` (`0.80`), so the theoretical ceiling is `1 / 0.80 = 1.25×`."
        )
      )
    ]),

    // =========================================================================
    // 12. Vectorization
    // =========================================================================
    lesson([
      "**Vectorization** means applying an operation to an entire block of typed numbers at once so a **compiled C loop** processes thousands of elements per single Python function call. Think of painting a fence with a wide roller instead of tapping every picket one bristle at a time with an artist's brush.",
      "The biggest win usually comes from skipping **per-element Python object dispatch** and type checks. Whether that speedup holds at scale depends on **contiguous memory layout**, **keeping temporary arrays small**, and picking **safe numeric types**.",
      "Always sketch the shape of every *intermediate* array before running a broadcasted expression. Broadcasting is clever—it reuses small inputs without copying—but the *result* can still explode into tens of gigabytes! Often the fastest *safe* solution is a short Python loop over **tiles (blocks)** with vectorized NumPy math inside each tile.",
      glossary(
        ["Vectorization", "Expressing math over typed arrays so compiled loops execute many elements per Python call."],
        ["ndarray", "NumPy's N-dimensional typed array combining a raw data buffer with metadata: `dtype`, `shape`, `strides`, and offset."],
        ["Strides", "Tuple stating how many **bytes** to step in memory to move by 1 index along each axis."],
        ["View vs. copy", "A **view** shares the underlying memory buffer (fast, O(1), but pins the parent array). A **copy** allocates new memory."],
        ["Broadcasting", "NumPy's rule aligning shapes from the right so size-1 dimensions stretch virtually (zero-stride) without copying inputs."],
        ["Tiling (blocking)", "Processing a large matrix in fixed-size row batches to keep temporary scratch memory small and cache-friendly."]
      )
    ], [
      h("Understanding shapes, strides, views, and copies"),
      "In a strided 2D view, element `(i, j)` lives at byte offset `i * stride0 + j * stride1`. A standard C-contiguous `float64` matrix with 4 columns has strides **`(32, 8)`**: stepping down one row jumps `4 × 8 = 32` bytes; stepping right one column jumps `8` bytes. Transposing swaps those strides to `(8, 32)` without moving a single byte!",
      table(
        ["Operation", "Storage consequence"],
        ["Basic slice or transpose", "Usually a **view**. Negative or large strides can hurt CPU cache locality. A tiny view can keep a huge owner alive."],
        ["Integer-array or Boolean indexing", "Advanced indexing generally allocates a **new copy**."],
        ["Broadcasting", "Aligns dimensions from the right. Matching sizes or size `1` are compatible. A singleton input is reused with stride `0`."],
        ["ufunc with `out=`", "Reuses a preallocated destination array. Overlap, type casting, or alignment may still trigger internal buffering."],
        ["`np.vectorize`", "Convenience wrapper that usually calls **Python per element**. It does **not** compile your function!"]
      ),
      h("The hidden 51.2 GB broadcast trap"),
      "Comparing `(100_000, 64)` against `(1_000, 64)` via `a[:, None, :] - b[None, :, :]` produces shape `(100_000, 1_000, 64)` = **6.4 billion elements**. At 8 bytes per `float64`, that single intermediate is **51.2 GB**—before even squaring or summing! Tiling rows and reusing a small `scratch` array eliminates that blowup completely."
    ], [
      h("Example 1 · Tiled nearest-centroid search with an oracle"),
      py("feature_distance.py · blocked nearest-centroid search with a correctness oracle", `
import numpy as np
from numpy.typing import NDArray

type Matrix = NDArray[np.float64]

def nearest(rows: Matrix, centers: Matrix, block: int = 128) -> NDArray[np.intp]:
    if rows.ndim != 2 or centers.ndim != 2:
        raise ValueError("expected matrices")
    if rows.shape[1] != centers.shape[1] or not len(centers) or block < 1:
        raise ValueError("invalid shape or block")
    if rows.dtype != np.float64 or centers.dtype != np.float64:
        raise TypeError("expected float64")
    if not np.isfinite(centers).all():
        raise ValueError("nonfinite centroid")
    labels = np.empty(len(rows), dtype=np.intp)
    scratch = np.empty((min(block, len(rows)), *centers.shape), dtype=np.float64)
    with np.errstate(over="raise", invalid="raise"):
        for start in range(0, len(rows), block):
            batch = rows[start:start + block]
            if not np.isfinite(batch).all():
                raise ValueError("nonfinite sample")
            delta = scratch[:len(batch)]
            np.subtract(batch[:, None, :], centers[None, :, :], out=delta)
            np.square(delta, out=delta)
            distances = delta.sum(axis=2)
            labels[start:start + len(batch)] = distances.argmin(axis=1)
    return labels

rng = np.random.default_rng(42)
samples = rng.normal(size=(513, 8))[:, ::2]
centers = rng.normal(size=(12, 4))
labels = nearest(samples, centers, block=32)
expected = np.array([min(range(len(centers)),
                         key=lambda j: sum((float(x)-float(y))**2
                                           for x, y in zip(row, centers[j])))
                     for row in samples])
np.testing.assert_array_equal(labels, expected)
assert nearest(samples[:0], centers).size == 0
print(samples.shape, samples.strides, labels.shape)
`),
      steps(
        "The test creates `513` rows sliced with `[:, ::2]`—deliberately **non-contiguous** in memory—and uses `block=32`, so the final block has just **1 row** (`513 % 32 == 1`) to test the shortened `scratch[:len(batch)]` view.",
        "`scratch` is allocated **once** at `32 × 12 × 4 × 8 = 12,288` bytes (~12 KB) instead of allocating a giant full-dataset 3D tensor.",
        "`np.subtract(..., out=delta)` and `np.square(delta, out=delta)` reuse `scratch` in place with zero extra 3D allocations.",
        "Squared distance skips `sqrt()` because square root is monotonic and doesn't change `argmin`. `np.errstate(over=\"raise\", invalid=\"raise\")` catches overflows loudly.",
        "Results are verified element-by-element against a simple scalar Python oracle, plus an empty-input edge case."
      ),
      h("Example 2 · Inspecting views vs. copies"),
      py("layout_probe.py · inspect views and copies on the deployment build", `
import numpy as np

matrix = np.arange(12, dtype=np.float64).reshape(3, 4)
for name, view in (("base", matrix), ("transpose", matrix.T),
                   ("step", matrix[:, ::2]), ("gather", matrix[:, [0, 2]])):
    print(name, view.shape, view.strides, np.shares_memory(matrix, view))
assert np.shares_memory(matrix, matrix.T)
assert not np.shares_memory(matrix, matrix[:, [0, 2]])
`),
      "Notice `matrix.T` and `matrix[:, ::2]` share memory (views), whereas fancy indexing `matrix[:, [0, 2]]` allocates a brand-new copy."
    ], [
      h("Common beginner mistakes"),
      list(
        "**Assuming `np.vectorize` makes Python fast:** It is only a convenience loop calling Python per element, not compilation.",
        "**Integer overflow before casting:** Subtracting or squaring `uint8`/`int32` arrays overflows *before* any later float conversion. Cast before arithmetic.",
        "**Blindly replacing 3D distance with `||x||² + ||c||² - 2 x·c`:** This algebraic shortcut avoids the 3D buffer, but suffers **catastrophic cancellation** when comparing very large, nearly equal vectors. Test ranking accuracy before adopting it.",
        "**Oversubscribing native BLAS threads inside a process pool:** Combining NumPy BLAS workers with `ProcessPoolExecutor` can multiply thread counts unexpectedly."
      ),
      h("Trade-offs"),
      list(
        "**Contiguous copy cost:** Making a non-contiguous array contiguous (`ascontiguousarray`) adds memory traffic; it pays off across many repeated passes, not always on a single pass.",
        "**Tiny batches:** Dispatch overhead dominates small arrays (e.g., 16 rows). Reuse buffers and benchmark crossover sizes against a scalar fallback."
      )
    ], [
      takeaway(
        "Vectorization wins by replacing per-element Python dispatch with compiled loops over typed contiguous buffers.",
        "Always calculate **intermediate broadcast shapes × dtype bytes** before running; tile large inputs and reuse scratch arrays via `out=`.",
        "Basic slices and transposes are **views** (zero copy, pin parent); integer/Boolean indexing makes **copies**; `np.vectorize` does **not** compile Python."
      ),
      ask("A vectorized rewrite is slower on 16-row batches. Is the array library malfunctioning?",
        "No—for tiny batches, NumPy's Python-to-C dispatch, input validation, and temporary allocation overhead can easily outweigh the loop itself. Time conversion, allocation, and kernel work separately. Reuse typed buffers, batch within your latency budget, or keep a simple scalar path when benchmarks prove a crossover."),
      ask("A broadcast consumes 20 GiB even though both inputs are small. What should be reviewed?",
        "Write down the shape of **every intermediate expression** and multiply by its promoted `dtype` itemsize. Count which arrays stay live at the same time (including copies). Pick a tile size derived from a per-worker memory budget and verify results against a small scalar oracle.")
    ], [
      ex(1, "Calculate intermediate broadcast memory", "Easy",
        "Write a function `broadcast_bytes(shape_a, shape_b, itemsize=8) -> int` that uses `np.broadcast_shapes` to compute the exact memory footprint (in bytes) of a single intermediate array produced by broadcasting `shape_a` and `shape_b`.",
        "Import `math.prod` and pass the tuple from `np.broadcast_shapes(shape_a, shape_b)` into `prod(...) * itemsize`.",
        [
          py("broadcast_bytes.py · catch giant intermediates before running", `
from math import prod
import numpy as np

def broadcast_bytes(shape_a: tuple[int, ...], shape_b: tuple[int, ...],
                    itemsize: int = 8) -> int:
    out_shape = np.broadcast_shapes(shape_a, shape_b)
    return prod(out_shape) * itemsize

bytes_3d = broadcast_bytes((100_000, 1, 64), (1, 1_000, 64))
print(f"{bytes_3d / 1e9:.1f} GB")
assert bytes_3d == 51_200_000_000
`),
          "Checking shapes *before* allocating catches the **51.2 GB** intermediate instantly in microseconds instead of OOM-crashing your worker."
        ]),
      ex(2, "Prove slices are views and fancy indexing copies", "Medium",
        "Using `np.shares_memory`, demonstrate on a `(4, 4)` `float64` matrix that `m[::2, :]` shares memory (and mutating it changes `m`), while `m[[0, 2], :]` allocates an independent copy.",
        "Print `view.strides` too so you can see the row stride double from `32` to `64` on the strided view.",
        [
          py("view_vs_copy.py · memory sharing and mutation check", `
import numpy as np

m = np.arange(16, dtype=np.float64).reshape(4, 4)
view = m[::2, :]
copy = m[[0, 2], :]

assert np.shares_memory(m, view) and view.strides == (64, 8)
assert not np.shares_memory(m, copy)

view[0, 0] = -1.0
copy[0, 1] = -99.0
assert m[0, 0] == -1.0 and m[0, 1] == 1.0
print("view mutated parent; copy stayed independent")
`),
          "Strided slicing only adjusted metadata (`strides` doubled to 64 bytes); fancy indexing allocated a fresh array."
        ]),
      ex(3, "Avoid uint8 overflow during squared difference", "Challenging",
        "Given two `uint8` arrays `a = np.array([10, 250], dtype=np.uint8)` and `b = np.array([20, 5], dtype=np.uint8)`, compute the exact squared difference `(a - b)**2` as `float64` (expecting `[100.0, 60025.0]`), avoiding silent unsigned wraparound.",
        "Cast **both** arrays to `np.float64` (or `np.int64`) *before* subtracting, not after.",
        [
          py("safe_diff.py · cast before arithmetic to avoid wraparound", `
import numpy as np

a = np.array([10, 250], dtype=np.uint8)
b = np.array([20, 5], dtype=np.uint8)

# Wrong: a - b wraps in uint8! -> [246, 245]
diff = a.astype(np.float64) - b.astype(np.float64)
result = np.square(diff)

np.testing.assert_array_equal(result, np.array([100.0, 60025.0]))
print("exact squared diff:", result)
`),
          "In `uint8`, `10 - 20` silently wraps to `246`, and `245**2` overflows 8 bits completely! Always promote types before subtracting or squaring."
        ])
    ], [
      quiz(
        mcq(
          "What does `np.vectorize(my_python_func)` actually do?",
          [
            "Compiles `my_python_func` to SIMD machine code via LLVM.",
            "Provides a convenience wrapper that still calls `my_python_func` in Python for each element.",
            "Automatically runs `my_python_func` in a `ProcessPoolExecutor`.",
            "Converts loops into Cython extensions."
          ],
          1,
          "`np.vectorize` is a syntactic convenience, not a compiler—it still pays Python function-call overhead per element."
        ),
        mcq(
          "A C-contiguous `float64` matrix has shape `(3, 4)` (8 bytes per element). What are the strides of its transpose `matrix.T`?",
          [
            "`(8, 32)`",
            "`(32, 8)`",
            "`(24, 8)`",
            "`(8, 24)`"
          ],
          0,
          "Original strides are `(4*8, 8) = (32, 8)`. Transposing simply swaps the strides to `(8, 32)` without copying any bytes."
        ),
        mcq(
          "Which indexing expression generally **allocates a new copy** rather than returning a view?",
          [
            "`matrix.T`",
            "`matrix[:, ::2]`",
            "`matrix[:, [0, 2]]` (integer-array indexing)",
            "`matrix[1:3, :]`"
          ],
          2,
          "Basic slices and transposes return views; fancy (integer-array) or Boolean indexing allocates a new array."
        ),
        mcq(
          "Why does `feature_distance.py` allocate `scratch` once and pass `out=delta` inside the tiled loop?",
          [
            "Because `np.subtract` raises `TypeError` without `out=`.",
            "To enable multithreading automatically.",
            "So the input arrays become immutable.",
            "To keep temporary 3D memory tiny and cache-friendly instead of allocating a giant full-dataset 3D intermediate on every call."
          ],
          3,
          "Tiling bounds the 3D intermediate to `block × centers × features`, and `out=delta` reuses that exact scratch buffer across every tile."
        )
      )
    ]),

    // =========================================================================
    // 13. Cython and Numba
    // =========================================================================
    lesson([
      "When profiling proves that **per-element Python dispatch** or **temporary NumPy arrays** still dominate your runtime—and pure NumPy can't fuse the steps neatly—it's time to move **just the hot loop** across a native boundary. Keep orchestration, cancellation, retries, and observability cleanly in Python.",
      "Think of this like building a custom coffee roaster attachment: Python runs the café, greets customers, and handles errors, while a small compiled kernel does the tight, repetitive number crunching. Only cross that boundary when each call has **enough work** to pay for input validation, conversion, and returning the result.",
      "Our running example computes a **clipped sum of squares** (energy) for a telemetry window: every sample's magnitude is capped at `cap`, then squared and summed. A single **fused loop** reads the input once and keeps the running sum in a scalar—zero temporary arrays. First, we write a strict **Python reference oracle** defining exact validation rules (reject nonfinite inputs and non-positive `cap`).",
      glossary(
        ["Cython", "Compiles Python-like code with static C type annotations into a native C/C++ Python extension ahead of time."],
        ["Numba (@njit)", "JIT compiler that translates supported numeric Python/NumPy functions into native machine code specialized for argument types."],
        ["Typed memoryview (const double[::1])", "Cython syntax for a 1D, read-only, **C-contiguous** buffer of C `double` values—zero copying when input matches."],
        ["nogil / with nogil", "Marks a Cython helper safe without the GIL (`nogil`) and actually releases the GIL inside `with nogil:` on conventional builds."],
        ["noexcept", "Cython promise that a C helper cannot raise Python exceptions, skipping hidden check branches—never hide real errors behind it!"],
        ["PyO3 / maturin", "Toolchain for writing native Python extension modules in Rust with explicit memory safety and error boundaries."]
      )
    ], [
      h("Comparing native-extension options"),
      table(
        ["Approach", "Execution and distribution", "Best fit"],
        ["**Cython**", "Translate typed source to C/C++, compile ahead of time, ship compatible wheels.", "Predictable startup, buffer access, wrapping existing C libraries, tight control over loops."],
        ["**Numba `@njit`**", "JIT-compile supported numeric Python specialized for argument types. First call may compile.", "Fast iteration on NumPy numerical kernels when warm-up cost is acceptable."],
        ["**Rust with PyO3**", "Build a native library with explicit Python bindings, often packaged via `maturin`.", "Complex native data structures, ownership-sensitive code, reusable Rust core."],
        ["**NumPy**", "Call precompiled array operations and reductions.", "Existing array ops already match your shape and temporary-memory budget."]
      ),
      h("Key safety annotations in Cython and Numba"),
      list(
        "**Cython typed memoryviews:** `const double[::1]` accepts a 1D contiguous read-only `double` buffer. Non-contiguous slices require an explicit copy first. Keep the exporter alive throughout the native call.",
        "**Cython `nogil` and `noexcept`:** `nogil` declares a function safe to invoke without the GIL; `with nogil:` actually releases it (do **zero** Python object work inside!). `noexcept` skips exception-check overhead for genuinely non-raising C helpers—we use a negative sentinel (`-1.0`) because valid energy is always `>= 0`.",
        "**Numba `@njit` options:** `@njit` enforces *nopython* mode (failing loudly if an operation isn't supported). `nogil=True` can release the GIL during execution. `parallel=True` is a *separate* opt-in—and neither makes overlapping writes safe."
      )
    ], [
      note("The reference runs with the standard library. The two native implementations require optional packages and a compiler. The Phase 4 bundle includes the source files together under `examples/module3/13/`. The native builds were not verified on the reference host."),
      h("Step 1 · Establish a reference result"),
      py("energy_reference.py · dependency-free numerical oracle", `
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
`),
      "Use finite `float64` values and a positive `cap`. The reference uses `math.fsum` for high floating-point accuracy; native sequential sums can round slightly differently, so document your error tolerance.",
      h("Step 2 · Compile a checked Cython boundary"),
      cython("energy_ext.pyx · Cython 3 source", `
from libc.math cimport fabs, isfinite
cimport cython

@cython.boundscheck(False)
@cython.wraparound(False)
cdef double reduce_energy(const double[::1] x, double cap) noexcept nogil:
    cdef Py_ssize_t i
    cdef double v, total = 0.0
    for i in range(x.shape[0]):
        v = fabs(x[i])
        if not isfinite(v):
            return -1.0
        if v > cap:
            v = cap
        total += v * v
    return total

def energy(const double[::1] x not None, double cap):
    cdef double result
    if not isfinite(cap) or cap <= 0:
        raise ValueError("invalid cap")
    with nogil:
        result = reduce_energy(x, cap)
    if result < 0:
        raise ValueError("invalid sample")
    return result
`),
      bash("Local Cython build · active Python 3.13 environment with compiler and headers", `
python -m pip install "Cython>=3.0.11" setuptools
cythonize -i -a energy_ext.pyx
`),
      "Save all three source files together in one directory. The `-a` flag generates an annotated HTML report highlighting any accidental Python interaction (yellow lines). Bounds checks are disabled *only* because `i` loops strictly over `range(x.shape[0])`. Returning `-1.0` stays completely outside valid non-negative energy values, so the wrapper safely raises `ValueError` after reacquiring the GIL.",
      h("Step 3 · Compare independently compiled kernels"),
      py("kernel_check.py · optional NumPy, Numba and local Cython extension", `
from math import isclose
from time import perf_counter
from collections.abc import Callable
import numpy as np
from numpy.typing import NDArray
from numba import njit
from energy_reference import energy as reference
from energy_ext import energy as compiled

type Samples = NDArray[np.float64]

@njit(nogil=True, cache=True)
def jit_energy(values: Samples, cap: float) -> float:
    if not np.isfinite(cap) or cap <= 0:
        raise ValueError("invalid cap")
    total = 0.0
    for i in range(values.size):
        v = abs(values[i])
        if not np.isfinite(v):
            raise ValueError("invalid sample")
        if v > cap:
            v = cap
        total += v * v
    return total

def check(kernel: Callable[[Samples, float], float], values: Samples) -> None:
    expected = reference(values, 2.0)
    start = perf_counter()
    actual = kernel(values, 2.0)
    first = perf_counter() - start
    assert isclose(actual, expected, rel_tol=1e-10, abs_tol=1e-12)
    assert kernel(values[:0], 2.0) == 0.0
    try:
        kernel(np.array([np.nan]), 2.0)
    except ValueError:
        pass
    else:
        raise AssertionError("NaN accepted")
    start = perf_counter()
    for _ in range(20):
        kernel(values, 2.0)
    print("first s", first, "warm mean s", (perf_counter() - start) / 20)

if __name__ == "__main__":
    x = np.ascontiguousarray(np.random.default_rng(4).normal(size=100_000))
    for fn in (compiled, jit_energy):
        check(fn, x)
`),
      bash("Run from the build directory with a compatible Numba release", `
python -m pip install numpy numba
python energy_reference.py
python kernel_check.py
`),
      "Both kernels expect a contiguous 1D `float64` array with exclusive read access (no concurrent writers). Measure the first Numba call separately from warm calls—and test both an empty cache and a warm cache!"
    ], [
      h("Common beginner mistakes"),
      list(
        "**Expecting `nogil` to speed up a single call:** Releasing the GIL helps *concurrent* threads run in parallel; it does not speed up a single isolated call.",
        "**Assuming `const` prevents concurrent mutation:** A Cython `const double[::1]` view only stops *this* function from writing—another thread writing to the same array still causes a data race.",
        "**Disabling bounds checks blindly:** Turning off `boundscheck` on an unverified index converts a safe `IndexError` into silent memory corruption or segfaults.",
        "**Enabling `fastmath=True` without checking NaN/Inf rules:** `fastmath` can relax IEEE-754 rules, breaking `isfinite` checks and rounding assumptions. Keep it disabled for strict numeric contracts."
      ),
      h("Trade-offs"),
      list(
        "**FFI boundary cost:** Copying every row into native storage or calling back into Python inside the loop erases native speedups.",
        "**Distribution & maintenance:** Ahead-of-time wheels (Cython, PyO3) give predictable cold startup but require multi-platform build pipelines; Numba simplifies iteration at the cost of JIT warm-up and dependency/cache constraints."
      )
    ], [
      takeaway(
        "Build a **dependency-free Python oracle** first so native kernels are verified for accuracy, empty inputs, and error handling (`NaN`/`Inf`, invalid `cap`).",
        "Keep native loops **fused, GIL-free (`nogil`), and single-pass**; validate shape/contiguity once at the public boundary.",
        "Never disable bounds checks on unverified indices or turn on `fastmath` when strict `NaN`/`Inf` behavior matters."
      ),
      ask("A JIT kernel is excellent after warm-up but new workers miss their first deadline. How do you respond?",
        "Measure first-use compilation latency **by signature and layout**, then explicitly warm supported signatures before marking the worker ready. Test cache invalidation across deploys. If startup remains dominant, compare ahead-of-time compiled wheels (Cython/PyO3) or a NumPy fallback using the exact same correctness suite."),
      ask("Eight processes each launch eight numerical threads on an eight-core host. What experiment would you run?",
        "Keep total CPU and memory budgets fixed and compare **three** setups: (1) 1 process × 8 native threads, (2) 8 single-threaded processes, and (3) a small hybrid (e.g., 2×4). Measure throughput, context switches, memory bandwidth, p99 latency, and numerical stability. Let **one layer** own parallelism unless a hybrid clearly wins repeatably.")
    ], [
      ex(1, "Write an edge-case test suite for the oracle", "Easy",
        "Extend `energy_reference.py` with tests covering: empty input, all zeros, negative and positive values exceeding `cap`, `cap=0.0`, `cap=-1.0`, `float(\"inf\")`, and `float(\"-inf\")`.",
        "Check every invalid case with a tiny helper function `assert_raises_value_error(fn)` so assertions stay crisp.",
        [
          py("test_oracle.py · verify full numeric contract", `
from energy_reference import energy

def expect_error(values, cap: float) -> None:
    try:
        energy(values, cap)
    except ValueError:
        return
    raise AssertionError(f"accepted invalid input: {values!r}, cap={cap}")

assert energy([], 2.0) == 0.0
assert energy([0.0, 0.0], 5.0) == 0.0
assert energy([-3.0, 1.0, 4.0], 2.0) == 9.0
expect_error([1.0], 0.0)
expect_error([1.0], -1.0)
expect_error([1.0], float("inf"))
expect_error([float("inf")], 2.0)
expect_error([float("-inf")], 2.0)
expect_error([float("nan")], 2.0)
print("all contract checks passed")
`),
          "Every native optimization you write later (NumPy, Cython, Numba, or Rust) must pass this exact contract."
        ]),
      ex(2, "Spot why a non-contiguous slice fails the Cython signature", "Medium",
        "Given `raw = np.arange(10, dtype=np.float64)` and `view = raw[::2]`, explain why `energy_ext.energy(view, 2.0)` raises a `ValueError` about buffer contiguity—and write a small wrapper `safe_energy(arr, cap)` that converts only when needed.",
        "Check `arr.flags.c_contiguous` (or call `np.ascontiguousarray(arr, dtype=np.float64)`) once at the boundary.",
        [
          py("boundary_wrap.py · handle strided input cleanly once at the edge", `
import numpy as np
from numpy.typing import NDArray

def prepare_1d_f64(values: NDArray[np.float64]) -> NDArray[np.float64]:
    if values.ndim != 1:
        raise ValueError("expected 1D array")
    if values.dtype == np.float64 and values.flags.c_contiguous:
        return values  # zero-copy fast path
    return np.ascontiguousarray(values, dtype=np.float64)

raw = np.arange(10, dtype=np.float64)
assert prepare_1d_f64(raw) is raw
strided = raw[::2]
fixed = prepare_1d_f64(strided)
assert fixed is not strided and fixed.flags.c_contiguous
print("prepared shape:", fixed.shape, "strides:", fixed.strides)
`),
          "Cython's `const double[::1]` requires stride `1` (unit-stride contiguous bytes). Checking `c_contiguous` at the boundary gives already-contiguous inputs a zero-copy fast path."
        ]),
      ex(3, "Numba vs. NumPy fused-loop crossover check", "Challenging",
        "Write a pure-NumPy version `np_energy(values, cap)` (remembering to reject nonfinite values and invalid `cap`) and benchmark it against `energy_reference.energy` across sizes `100`, `10_000`, and `100_000` (using `np.isclose` to verify agreement). Explain why the NumPy version allocates temporary arrays that a fused Cython/Numba loop avoids.",
        "In NumPy: `np.clip(np.abs(values), 0.0, cap)` followed by squaring and `.sum()` creates 2–3 intermediate arrays.",
        [
          py("numpy_energy.py · oracle check and temporary-array count", `
from math import isclose
from time import perf_counter
import numpy as np
from numpy.typing import NDArray
from energy_reference import energy as ref_energy

def np_energy(values: NDArray[np.float64], cap: float) -> float:
    if not np.isfinite(cap) or cap <= 0:
        raise ValueError("invalid cap")
    if not np.isfinite(values).all():
        raise ValueError("invalid sample")
    clipped = np.minimum(np.abs(values), cap)  # temp 1 + temp 2
    return float(np.square(clipped).sum())     # temp 3

rng = np.random.default_rng(4)
for n in (100, 10_000, 100_000):
    arr = rng.normal(size=n)
    t0 = perf_counter()
    r = ref_energy(arr, 2.0)
    t_ref = (perf_counter() - t0) * 1e3
    t1 = perf_counter()
    v = np_energy(arr, 2.0)
    t_np = (perf_counter() - t1) * 1e3
    assert isclose(r, v, rel_tol=1e-10, abs_tol=1e-12)
    print(f"n={n:>7}: ref={t_ref:.3f}ms  numpy={t_np:.3f}ms")
`),
          "Notice NumPy makes multiple passes over RAM (`isfinite`, `abs`, `minimum`, `square`, `sum`) and allocates several temporary arrays—whereas the fused Cython/Numba loop reads each `double` **once** into a CPU register with zero heap allocations."
        ])
    ], [
      quiz(
        mcq(
          "In Cython's `reduce_energy`, why does `energy_ext.pyx` return `-1.0` for nonfinite samples instead of raising `ValueError` directly inside `reduce_energy`?",
          [
            "Cython cannot raise `ValueError` anywhere in a `.pyx` file.",
            "Returning `-1.0` converts `NaN` to `0.0` automatically.",
            "`reduce_energy` is marked `noexcept nogil` so it runs fast without the GIL or Python exception checks; `-1.0` is outside the valid non-negative result range, so the Python wrapper raises safely after reacquiring the GIL.",
            "Python 3.13 forbids exceptions in functions using `fabs`."
          ],
          2,
          "Inside `with nogil:` / `noexcept`, Python exceptions cannot be raised directly. Using an impossible sentinel (`-1.0`) lets the wrapper cleanly raise `ValueError` back in Python."
        ),
        mcq(
          "What does adding `const` to Cython's `const double[::1] x` guarantee?",
          [
            "No other thread in the process can modify the buffer while your function runs.",
            "The buffer is automatically copied to thread-local memory.",
            "Non-contiguous slices are automatically converted without copying.",
            "Only that *this* memoryview will not write to the buffer; you still need exclusive ownership or immutability to prevent concurrent writer races."
          ],
          3,
          "`const` restricts writes through that view handle, not external writers sharing the same memory."
        ),
        mcq(
          "Why is `fastmath=True` kept disabled in this clipped-energy contract?",
          [
            "`fastmath` may relax floating-point rules, altering rounding and invalidating checks for `NaN` and `Inf`.",
            "`fastmath` disables `for` loops.",
            "`fastmath` prevents releasing the GIL.",
            "`fastmath` requires Rust instead of Cython."
          ],
          0,
          "Our contract explicitly rejects nonfinite values (`NaN`/`Inf`). Relaxing IEEE-754 rules with `fastmath` can break those checks."
        ),
        mcq(
          "What is the main operational trade-off between **Cython** and **Numba `@njit`**?",
          [
            "Cython cannot release the GIL, whereas Numba can.",
            "Cython compiles ahead of time (predictable startup, wheel build pipeline needed), whereas Numba JIT-compiles on first call (fast iteration, warm-up/caching overhead).",
            "Numba supports arbitrary Python objects and web frameworks, while Cython supports only integers.",
            "Cython runs slower than pure Python."
          ],
          1,
          "Ahead-of-time Cython extensions trade build/wheel complexity for predictable startup and C integration; Numba trades first-call JIT warm-up for rapid iteration on NumPy loops."
        )
      )
    ])
  ]);
})();
