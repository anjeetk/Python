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
  const py = (caption,code) => ({caption,lang:"python",code:code.trim()});
  const shell = (caption,code) => ({caption,lang:"bash",code:code.trim()});
  const capture = (caption,code) => ({caption,lang:"text",code:code.trim()});
  const table = (...rows) => ({table:rows});
  const ask = (question,...answer) => ({question,answer});
  const note = text => ({note:text});
  const h = heading => ({heading});

  PythonGuide.register(3, [
    // 1. Multithreading
    lesson([
      note("All Module 3 listings are also in examples/module3/ in the Phase 4 ZIP. Use Python 3.13 and run each file as a standalone program. The numerical examples use NumPy. Native kernels and external profiling tools have separate prerequisites described in their lessons."),
      "A thread gives a blocking call its own execution path while sharing the process heap. If a storage client spends 90 ms waiting and 10 ms decoding, another thread can often use the wait. If all 100 ms are Python computation, a conventional GIL build has little opportunity for parallel execution in the same interpreter.",
      "Separate the lifetime of the thread from the lifetime of a request. A pool can reuse one thread for thousands of tenants. A connection may belong to that thread, while an authorization decision or correlation ID belongs to exactly one operation."
    ],[
      "CPython associates runtime state with each attached thread through a PyThreadState. Operating-system scheduling and permission to run Python are different constraints. On a GIL build a blocking socket operation commonly detaches the thread state and releases the GIL, then reacquires it before resuming Python. A native extension can instead hold the GIL through a slow operation.",
      table(["State carrier","Lifetime and propagation","Failure to test"],
        ["threading.local","Different attribute dictionaries per OS thread. A reused worker keeps its old values.","Request B inherits request A’s tenant."],
        ["ContextVar","Value resolved against the active context. asyncio tasks normally copy context at creation.","An unreset binding remains in the caller."],
        ["copy_context().run","Explicitly enter a snapshot for a synchronous submission. Make one snapshot per submission.","Entering one Context concurrently raises RuntimeError."],
        ["asyncio.to_thread","Propagates the active context when its coroutine starts executing.","Delaying the await until after a reset changes the captured value."]),
      "A context snapshot copies bindings, not mutable payloads. A list bound in two contexts can still be the same list. Use immutable request metadata. In Python 3.13 do not assume a plain Thread or ThreadPoolExecutor.submit propagates the caller’s ContextVars."
    ],[
      py("thread_context.py · isolate trace IDs across reused workers",`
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
      "One worker forces reuse. Its call count grows, but the trace value changes for each submission and disappears afterward. Repeat with several workers and check the trace-to-key mapping instead of expecting one global count. A real storage client also needs connect and read deadlines."
    ],[
      "Daemon threads can be abandoned at interpreter shutdown with writes pending. For work that must finish, use a non-daemon thread, signal an Event, unblock pending reads with finite deadlines and join. A timed join returns None even on timeout. Check is_alive before declaring a successful shutdown.",
      "A future timeout stops the caller waiting. It cannot forcibly stop a running thread. An executor context also waits for running tasks on exit. Put deadlines in the blocking operation itself. Avoid allowing a thread-local client to retain credentials across tenants."
    ],[
      ask("Throughput rose with 16 threads and collapsed with 128. What do you measure first?",
        "Separate executor queue delay, connection checkout time, upstream latency and Python CPU. A fixed connection pool or rate limit often moves the queue into a more expensive place. Cap concurrency at the constrained dependency and compare tail latency under fixed offered load."),
      ask("Why does a logging context disappear with run_in_executor after working with to_thread?",
        "The lower-level submission does not promise the same context propagation. Capture context in the submitting task and run the blocking callable inside that snapshot. Test concurrent requests as well as reuse by a single worker.")
    ]),

    // 2. Multiprocessing
    lesson([
      "A process gives CPU work its own interpreter and address space. The price is moving the input, coordinating lifetime and returning the result. A 2 ms transformation can be slower in a process pool if serializing and copying the input takes 5 ms each way.",
      "Separate the control plane from the data. A name, shape and slice range are cheap to transfer. Large read-only arrays can remain in shared storage while workers send back small reductions. Ownership of that storage must outlive every reader."
    ],[
      table(["Start method","Initial state","Operational consequence"],
        ["spawn","Start a fresh interpreter and reconstruct the work by importing modules and unpickling arguments.","Portable. Guard the entry point and keep callables importable. Startup can dominate short jobs."],
        ["fork","On supported POSIX hosts, inherit a copy-on-write view of the parent. Only the calling thread survives.","Inherited locks, descriptors and native thread pools may be inconsistent. Avoid forking multithreaded parents."],
        ["forkserver","On supported POSIX systems, ask a dedicated server to fork a child.","Avoids inheriting much of the application process. Preloaded modules and server state still matter."]),
      "Start-method defaults differ by platform and Python version. Query multiprocessing.get_all_start_methods() and select a context explicitly for reproducible behavior. Libraries should accept a context rather than changing the process-wide policy.",
      "A multiprocessing.Queue normally serializes entries and uses a feeder thread to send bytes through a pipe. Mutating an object just after put can race with serialization. ProcessPoolExecutor also serializes submitted tasks even when workers were forked. Pickle is only suitable for trusted participants.",
      "SharedMemory exposes a memoryview over a named region. close releases a local handle. unlink requests removal of the shared object and needs a single owner. On Windows deletion follows the last closed handle. Python 3.13 adds track for resource tracking on applicable platforms. Independently launched processes can have separate trackers, so the first to exit may remove the name too soon."
    ],[
      py("shared_scan.py · distribute offsets instead of copying the payload",`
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
      "Run this as a file. The parent copies 1 MiB once, workers read disjoint ranges and the expected sum is 133,693,440. The pool exits before the parent unlinks. This illustrates ownership and IPC, not a throughput win. Compare the serial baseline against cold and warm pools at several payload sizes."
    ],[
      "Shared bytes provide no transaction or dtype metadata. Communicate length, dtype, byte order, shape and strides as needed. Validate bounds before constructing views. Partition mutable writes or synchronize them. Adjacent counters on one cache line can still cause contention.",
      "Joining a child that is blocked flushing a large queue can hang if the parent has stopped draining it. Consume expected results before joining, propagate worker errors and define a policy for partial output. Do not disable resource tracking without another owner handling cleanup and crashes."
    ],[
      ask("A notebook process pool works on one Linux host and fails after moving to spawn. What should change?",
        "Move functions and classes into an importable module. Put startup behind the main guard and pass serializable configuration rather than live clients. Run a standalone spawn integration test in CI."),
      ask("A 500 MiB payload is sent to each of eight workers for every batch. Where is the likely bottleneck?",
        "Time serialization, transport, deserialization and computation separately. Keep immutable data in shared memory or a memory-mapped file and transmit ranges. Include the initial copy, cleanup, memory bandwidth and worker startup in the comparison.")
    ]),

    // 3. AsyncIO
    lesson([
      "AsyncIO lets one thread advance many operations by handing control back when progress depends on something else. A coroutine describes a computation, a Task drives it and a Future represents a result that may arrive later. Merely calling an async function does not schedule it.",
      "Structured concurrency makes ownership visible. A TaskGroup defines which operations belong to a request, who waits for them and what happens when one fails. Use it when partial results are invalid or when a scope must account for every child before returning."
    ],[
      "An asyncio Task schedules steps on its event loop. When its coroutine awaits an unfinished Future, the Task can suspend and arrange a wakeup when that Future completes. Awaiting an already-ready result can continue inline. An await expression alone is no fairness guarantee.",
      table(["Control","Behavior to design around"],
        ["task.cancel()","Request delivery of CancelledError at a future opportunity. Cleanup can delay termination."],
        ["asyncio.timeout","Cancels the current task on deadline and converts its own cancellation into TimeoutError as the context exits. Catch outside."],
        ["TaskGroup","An ordinary child failure cancels remaining children, waits for cleanup and groups non-cancellation failures. KeyboardInterrupt and SystemExit have special handling."],
        ["gather with default settings","Propagates the first exception to its waiter. Other submitted operations may continue."],
        ["shield(task)","Insulates the inner task from cancellation through that await. The caller can still receive CancelledError."]),
      "CancelledError derives from BaseException. Use finally for release and re-raise cancellation after any explicit handling. Swallowing it can interfere with task groups and timeout scopes. In 3.13 task groups improved handling of simultaneous internal and external cancellation.",
      {lab:"schedule"}
    ],[
      py("fail_fast.py · prove that failure waits for sibling cleanup",`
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
      "The Event establishes that the consumer entered its protected region before validation fails. except* handles only the matching subgroup. A different exception during cleanup will still propagate. The timeout is a guard against a broken test.",
      py("shielded_receipt.py · keep ownership after an impatient waiter leaves",`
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
      "The supervisor owns the Future independently of the waiter. A production receipt must come from an actual completion signal. Hold a strong reference to shielded work and observe its final result even if the initiating request disappears."
    ],[
      "Shielding is no durability guarantee. Direct cancellation, process failure or closing the loop can still end work. A timeout after a remote commit is ambiguous. Use stable request identifiers and reconcile before repeating a non-idempotent action.",
      "Creating a million tasks with a semaphore inside each coroutine limits active operations but still allocates a million task objects. Use a bounded queue with a fixed worker group for large or unbounded sources. Limit total bytes as well as item count."
    ],[
      ask("One enrichment service failed. Should the group cancel all other calls?",
        "Define which fields are required. Propagate required failures. Convert only expected optional failures into typed degraded results inside the relevant child while preserving cancellation. Put all calls under one end-to-end deadline."),
      ask("A client times out at 500 ms, but cleanup finishes at 800 ms. Is the timeout defective?",
        "Cancellation is cooperative. The deadline initiates cancellation, after which handlers may need time to release resources. Measure scheduling lag and cleanup separately. Bound cleanup and use external supervision when hard termination is necessary.")
    ]),

    // 4. Event loops
    lesson([
      "An event loop coordinates readiness, timers and runnable callbacks. It can watch many sockets because it asks the operating system which ones can progress. A callback that holds the loop thread prevents every other ready callback from running, even if the operating system has already delivered its event.",
      "Measure loop lag as the difference between a deadline on the loop’s monotonic clock and the actual time a scheduled callback resumes. End-to-end request latency also includes queueing, network and downstream work. The distinction helps isolate stalls."
    ],[
      "In CPython’s selector loop, a turn considers scheduled timers and the ready deque, chooses a polling timeout, collects ready I/O, promotes due timers and dispatches a batch of callbacks. Callbacks newly scheduled by that batch generally run on the next turn. These are implementation details of the standard loop.",
      table(["Mechanism","Signal","Consequence"],
        ["selectors.DefaultSelector","Typically epoll on Linux or kqueue on macOS and BSD","Readiness means an operation may progress. Handle short reads, EOF and another would-block result."],
        ["Windows ProactorEventLoop","Overlapped I/O completion through IOCP","Readiness APIs such as add_reader are not universally portable."],
        ["uvloop","Optional alternative asyncio loop backed by libuv on supported systems","Benchmark actual connection lifecycle and protocol costs. It cannot preempt a blocking Python callback."],
        ["loop.call_soon_threadsafe","Enqueue work and wake the loop from another thread","Use for notifications into the loop. asyncio objects generally are not thread-safe."]),
      "A regular file read may block even though it looks like I/O. Use asyncio.to_thread for suitable blocking clients. Many default-executor calls can compete with other operations such as name resolution. For sustained bulk work consider a dedicated executor, explicit context propagation and bounded submission."
    ],[
      py("lag_probe.py · compare a loop stall with an offloaded wait",`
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
      "The blocking path sleeps through a timer due 10 ms into a 60 ms wait. Expect roughly 50 ms of additional lag on an otherwise idle machine. The offloaded path lets the timer run during the wait. Exact timings vary. Compare percentiles over long runs before setting alerts.",
      table(["One CPython 3.13.5 run · delay in ms","Minimum","Median","Maximum"],
        ["Blocking loop","50.18","50.23","50.29"],
        ["Offloaded wait","0.16","0.23","0.36"]),
      "These five observations per mode illustrate the mechanism on a Linux host. They do not establish a service-level latency target. Run the probe with the same executor saturation, CPU quota and traffic mix as your application.",
      note("For a diagnostic run use asyncio.run(main(), debug=True) and set loop.slow_callback_duration inside main. Slow-callback logs measure execution time. A separate lag probe also detects a long queue of individually short callbacks.")
    ],[
      "An async function that calls a synchronous HTTP client or compresses a huge document can monopolize the loop. Break CPU work into bounded units or hand it to a process or suitable native kernel. Moving pure Python work to a thread can still cause GIL contention.",
      "Avoid recursive call_soon chains that generate work faster than the loop can dispatch it. For periodic probes schedule against an absolute deadline and report missed intervals. Sleeping a fixed interval after every callback hides accumulated drift."
    ],[
      ask("Loop lag spikes during log rotation. Would replacing the loop solve it?",
        "Look for synchronous formatting, filesystem operations and locks in handlers. Offload writes through a bounded logging queue with an explicit overload policy. Repeat the lag test before comparing loop implementations."),
      ask("An offloaded operation times out but a connection remains busy. Who owns it?",
        "The executor thread may still be inside the blocking call. Keep ownership with that worker until it finishes, set driver-level deadlines and prevent a timed-out request from prematurely returning the connection to the pool.")
    ]),


    // 5. Coroutines
    lesson([
      "A coroutine is a resumable computation with one eventual result. An async generator is a resumable producer with many results. That difference determines the consumer API, the location of backpressure and who closes partially consumed resources.",
      "Use an async iterator when callers should be able to stop after one page. Use a coroutine returning a list only when materializing every result is affordable. Pulling the next item on demand limits read-ahead unless an internal prefetcher introduces its own queue."
    ],[
      "An async def without yield creates a native coroutine when called. Its suspended state includes local bindings, an instruction position and possibly another awaitable in cr_await. inspect.getcoroutinestate distinguishes created, running, suspended and closed. Inspect state for diagnostics rather than coordinating behavior through a racy poll.",
      "The await protocol accepts a native coroutine or another awaitable whose __await__ provides an iterator. Older generator-based coroutines decorated with types.coroutine can participate through a compatibility flag. Ordinary generators do not become awaitable just because they yield. Prefer native coroutines for new APIs.",
      capture("CPython 3.13.5 · main path of async def read(receipt): return await receipt",`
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
      "GET_AWAITABLE obtains the delegation target. SEND advances it. Completion can jump directly to END_SEND. Otherwise the coroutine yields control and resumes later. The listing omits exception cleanup paths. Native coroutine objects cannot be awaited again after completion. A Task holding the completed result can have multiple waiters.",
      "An async generator implements __aiter__ and __anext__. Each __anext__ returns an awaitable. StopAsyncIteration signals exhaustion. asend, athrow and aclose provide explicit control. A nonempty return value is illegal in an async generator."
    ],[
      py("stream_pages.py · close a partially consumed stream in the owning task",`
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
      "The first pass requests two pages and closes before the third. aclosing awaits the generator’s finalizer within the lifetime of the consumer. The second pass uses a fresh stream. The async comprehension materializes its selected results and performs no implicit parallel fetches."
    ],[
      "A suspended frame retains everything reachable from its locals. Holding a generator after a short read can retain a page buffer, a database cursor and a transaction. Avoid relying on loop shutdown to release them. A generator never started also never executes its internal finally.",
      "Multiple concurrent anext calls against one running async generator can raise RuntimeError. Give one task ownership of iteration and distribute work through a bounded queue. Use an explicit ordering scheme when several consumers must emit in source order."
    ],[
      ask("A service caches page coroutines and the second request fails. What should it cache?",
        "Cache the completed immutable value with expiry or maintain a supervised in-flight Task per key. Define how cancelled waiters affect shared work, evict failed tasks and keep loop-bound tasks within their event loop."),
      ask("Does replacing a list with an async generator guarantee bounded memory?",
        "Only if every stage respects the bound. Inspect prefetch, page sizes, downstream queues, retained frames and final aggregation. Measure peak bytes as a slow consumer drains a large input.")
    ]),

    // 6. Executors
    lesson([
      "An executor limits the number of active workers. It need not limit the number of accepted jobs. Each pending Future can keep a function, its arguments, an exception traceback or a completed result alive. Bound admission before submitting work.",
      "Select the execution boundary by the dominant resource. Blocking clients can reuse threads. CPU-heavy Python on a GIL build often benefits from processes if tasks are coarse enough to amortize transport. A native library using its own threads changes the calculation."
    ],[
      table(["Decision","ThreadPoolExecutor","ProcessPoolExecutor"],
        ["Work transport","References in a shared address space","Serialized callable, arguments and results across processes"],
        ["3.13 default sizing","min(32, (os.process_cpu_count() or 1) + 4)","Uses os.process_cpu_count() by default, with platform limits"],
        ["Failure delivery","Future.result raises the worker exception","Exceptions must cross a serialization boundary. Abrupt loss may break the pool."],
        ["Good initial bound","Connection budget and measured concurrent waits","Available CPU, per-worker memory and native thread count"]),
      "A Future moves from pending to running and finally a result or exception, or it can be cancelled before running. cancel() may fail before useful computation begins if an executor has already committed the item. shutdown(cancel_futures=True) affects pending jobs only.",
      "For a steady 200 calls per second at 40 ms mean service time, Little’s law gives about eight calls in service on average. This is a starting estimate with consistent units. Queue wait changes total time in the system. Account for variance, burstiness and upstream quotas before adding headroom.",
      "In 3.13 Executor.map collects input eagerly and yields in input order. A slow first job can hide faster completions. Process chunksize amortizes serialization overhead at the cost of load balance. Thread pools ignore that parameter. The explicit window below works on 3.13."
    ],[
      py("bounded_pool.py · completion-order processing with an admission window",`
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
      "At most limit submitted futures await consumption in pending. Simultaneously completed jobs have unspecified relative order. The generator refills after each ready batch. The consumer controls demand. closing also triggers cancellation attempts on early exit. The outer owner still waits for running jobs when the executor closes.",
      "The tiny count kernel makes correctness easy to check. In a real process pool, group many masks into one batch. Compare records per second including IPC and record how much throughput is lost when batch sizes increase the tail."
    ],[
      "A worker waiting synchronously on another future in the same saturated pool can deadlock. Keep orchestration in the submitting thread or event loop. ProcessPoolExecutor jobs should never call executor or future methods on the owning pool.",
      "A failed future may go unnoticed if no consumer calls result or exception. Decide whether to stop on the first error or collect all outcomes. This window stops on the first observed exception. It cannot roll back completed side effects and does not report every simultaneous failure."
    ],[
      ask("A batch service has eight workers and still consumes 12 GiB before processing its first million records. Why?",
        "Count accepted jobs and inspect the size of their captured arguments. Bound submission, enforce a byte budget and stream output rather than collecting every result. Retest with an intentionally slow sink."),
      ask("How do you preserve input order without unbounded buffering?",
        "Assign sequence numbers and limit the distance between the oldest uncommitted record and the newest admitted one. Buffer completions within that window. Stop admitting work when a gap stalls and apply a deadline to the missing item.")
    ]),

    // 7. Race conditions
    lesson([
      "A race exists when correctness depends on an uncontrolled ordering of operations. Start with a business invariant such as accepted reservations never exceeding stock. Identify the exact point at which each operation takes effect. Every competing path must agree on that point.",
      "Check-then-act is dangerous because an observation can expire before the update. Even one thread can race with itself through two tasks separated by an await. Free threading adds more possible interleavings to code that already lacked an explicit agreement."
    ],[
      capture("CPython 3.13.5 · stock[sku] -= 1 in a function",`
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
      "The lookup supplies an object, arithmetic produces a result and a later store publishes it. This listing does not establish where a particular interpreter will switch threads. Specialization, user-defined methods and interpreter builds affect scheduling. The language gives no general atomicity contract for the whole business operation.",
      "Free-threaded CPython uses internal synchronization for many operations on built-in containers. That protects implementation integrity. It does not combine a membership test, a decrement and a ledger insert into a transaction. With async code the same stale decision can survive a suspension."
    ],[
      py("last_seat.py · force a stale read without relying on timing",`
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
      "Both executions finish with zero seats. Only the acceptance count reveals the violation. In the fixed path the barrier is outside the lock and the check and write share a critical section. Moving that barrier inside the lock would prevent the second participant from arriving.",
      py("async_claim.py · publish the claim before suspending",`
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
      "The async claim is local and permanent for this run. A real workflow must define recovery if the winner fails after publication. Model pending, completed and expired claims and persist them when process crashes are in scope."
    ],[
      "A test that passes after raising the switch frequency still proves little. Force the relevant schedule with a rendezvous or injected callback. Assert conservation of business outcomes, not merely internal container consistency.",
      "A process-local lock cannot coordinate independent service replicas. Use a conditional database update, a uniqueness constraint or a transactional compare-and-swap at the actual shared boundary. A conditional update alone does not make a repeated request idempotent."
    ],[
      ask("Two payment workers both pass a deduplication check. Can you keep the check in a local cache?",
        "Only as an optimization. Use a durable unique key and atomic state transition to establish ownership. Forward a stable idempotency key to the payment provider and reconcile unknown outcomes after timeouts."),
      ask("A team removes a lock because the result always looks correct on the current GIL build. What evidence would justify removal?",
        "Demonstrate that ownership is exclusive, that immutable snapshots replace shared writes or that another documented atomic operation protects the complete invariant. A stress test is useful regression evidence but cannot establish all interleavings.")
    ]),

    // 8. Deadlocks
    lesson([
      "Deadlock means a set of operations cannot proceed because each waits for a resource another member must release. The resource can be a mutex, pool slot, queue capacity or an event-loop turn. Sketch the wait relationships before changing timeouts.",
      "Separate deadlock from livelock, where participants keep reacting but never commit, and starvation, where some requests make progress while another waits indefinitely. These failures can have opposite CPU signatures."
    ],[
      "Classical resource deadlock requires mutual exclusion, hold-and-wait, no forced preemption and a circular wait. Establishing a total acquisition order removes circular wait for participating locks. The proof fails if even one callback acquires a resource in the reverse order.",
      table(["Observation","Likely mechanism","Discriminating evidence"],
        ["Same blocked stacks across repeated dumps","Lock cycle or stalled external call","Map blocked acquire sites to owners and their next waits."],
        ["Busy threads, high retries, zero commits","Livelock","Compare retry and successful commit counters per resource."],
        ["Healthy aggregate rate, growing oldest wait","Starvation","Inspect per-tenant queue age and scheduler fairness."],
        ["Idle CPU, every worker inside Future.result","Pool dependency cycle","Find which queued task requires a free worker."]),
      "faulthandler.dump_traceback_later uses a watchdog thread to emit stacks after a deadline. Keep its output file open and cancel the timer on completion. In Python 3.13 it shows Python stacks, not a lock ownership graph. Record resource IDs and acquisition times separately."
    ],[
      py("ordered_transfer.py · stable lock order and a diagnostic watchdog",`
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
      "Assume unique, stable keys and one canonical account object per key. Both directions acquire the smaller key first. A real ledger needs durable transactions and recovery. The watchdog records a hang but cannot break a deadlock. A separate process supervisor is necessary for a hard test timeout.",
      py("stack_sample.py · capture a controlled wait without hanging the process",`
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
`)
    ],[
      "An RLock allows one owner to acquire the same lock more than once. It cannot fix opposite ordering across two threads. A timeout without rollback may leave one acquired lock or a partially applied operation. Acquire with context managers and exit every failed attempt cleanly.",
      "Callbacks, logging and synchronous network reads inside a lock can introduce hidden dependencies. Capture required state under the lock and publish outside it when consistency permits. Apply bounded randomized retries only after releasing held resources."
    ],[
      ask("Two dumps show a producer waiting on a full queue and a consumer waiting for the producer’s lock. Where do you break the cycle?",
        "Do not block on queue capacity while holding the lock needed to drain it. Stage an immutable item under the lock and enqueue after release. If publication must be atomic with mutation, move both into a transactional outbox."),
      ask("A watchdog fired but the next stack dump shows progress. Should the incident be closed?",
        "Check maximum queue age, lock hold duration and request deadlines. A lock convoy, starvation or a stalled external call can recover while still breaching latency objectives. Compare several snapshots and per-resource metrics.")
    ]),

    // 9. Synchronization
    lesson([
      "Select the primitive by the invariant. Mutual exclusion protects a state transition. A permit counter limits concurrent use. An Event publishes a persistent flag. A Condition ties a wait to a predicate over protected state. A queue transfers ownership of actual items.",
      "Also identify the scheduler. A blocking OS lock can stop an entire event loop. An asyncio lock coordinates tasks on its loop and must not be used as a cross-thread mutex."
    ],[
      table(["Primitive","Semantics","Important edge"],
        ["threading.Lock","One holder at a time. A primitive lock is not owner-bound.","Acquisition order among waiters is unspecified."],
        ["threading.RLock","Track the owning thread and recursion depth.","The owner must release each acquisition. Tasks on one thread share that thread identity."],
        ["Semaphore","Acquire decrements an available permit and release increments it.","Does not limit the number of waiting operations or requests per second."],
        ["BoundedSemaphore","Reject releases above the initial permit count.","Useful for detecting accidental extra releases."],
        ["Event","A set flag wakes waiters and remains set until cleared.","Multiple sets do not count separate messages."],
        ["Condition","Wait releases the associated lock and reacquires it before returning.","Notification does not transfer the lock or guarantee the predicate is still true."],
        ["asyncio.Lock","Suspends contending tasks and serves queued waiters fairly.","No thread safety. Limit work performed while holding it."]),
      "A Condition protects the transition between testing state and waiting. wait_for(predicate) checks again after wakeup and accounts for the timeout budget. With an RLock the implementation must release the full recursion depth during the wait and restore it later. Update state and notify under the same lock.",
      "A semaphore of ten permits allows ten simultaneous requests. At 10 ms each it could allow roughly a thousand completions per second. If the upstream limit is ten starts per second, add a separately measured rate policy."
    ],[
      py("byte_budget.py · block admission by bytes rather than item count",`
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
      "The lock protects accounting only. Notifications wake all waiters because different sizes have different eligibility. A single arbitrary wakeup might leave a small eligible request asleep. Large waiters can starve under a constant supply of small ones. Add FIFO reservations when bounded waiting matters.",
      py("permit_cleanup.py · verify cancellation restores an async permit",`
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
`)
    ],[
      "Acquiring threading.RLock in two coroutines on the same loop thread can let both enter because the owner is the same thread. A primitive threading.Lock can instead freeze the loop while the holder awaits. Use an asyncio primitive or move a complete synchronous critical section to an appropriate worker.",
      "Reserve memory before reading the large payload and hold the reservation until downstream consumers release it. A permit protecting only queue insertion cannot constrain already buffered input. Consider per-tenant bounds and head-of-line blocking for weighted requests."
    ],[
      ask("Why does one batch hang after switching from notify_all to notify?",
        "When predicates differ, the notified waiter may need more capacity than is available and go back to sleep. A different waiter could have proceeded. Notify all for modest contention or maintain an explicit eligible-waiter queue."),
      ask("A service respects its connection limit yet receives rate-limit responses. Is the semaphore broken?",
        "Measure request starts per interval and concurrent occupancy separately. Fast completions recycle permits rapidly. Add rate limiting at the quota’s actual scope, account for retries and respect server-provided retry timing.")
    ]),


    // 10. Memory profiling
    lesson([
      "A growing process can be allocating rapidly, retaining live objects or keeping freed space resident in an allocator. These are different problems. Start by choosing a measurement that can distinguish them. A graph of RSS alone cannot tell you who still owns a record.",
      "Measure at equivalent lifecycle points. Warm imports, caches and pools, process a fixed number of operations, wait for queues to drain and take a snapshot. Repeat with equal inputs. Report growth per completed operation alongside the peak and the size of the live backlog."
    ],[
      "tracemalloc records allocation tracebacks for traced memory blocks. It can explain where a currently live block was allocated. It cannot by itself tell you which registry retains that block today. Once you identify an accumulating type, follow incoming references toward a long-lived owner.",
      table(["Instrument","Question answered","Blind spot or cost"],
        ["tracemalloc snapshots","Which lines or allocation tracebacks account for net growth between two points?","Only traced allocations since tracing began. Enabling many frames consumes memory."],
        ["get_traced_memory / reset_peak","What is live now and how high did traced bytes climb in this window?","A peak gives no ownership path. reset_peak does not clear existing traces."],
        ["gc, weakref and objgraph","Which tracked objects survive, and what path leads back to an owner?","Not every object is GC-tracked. Inspection creates references of its own."],
        ["Memray with native traces","Which allocation stacks, including extension calls, contribute to a peak?","Trace files and native stack unwinding add overhead. Coverage depends on allocator and platform."],
        ["OS resident and private pages","Did actual resident memory or copy-on-write cost grow?","Freed blocks can remain mapped. Shared pages are counted differently by RSS and PSS."]),
      "A cycle becomes collectible when external support disappears. A list owned by a monitoring singleton can keep a cycle reachable forever. Forcing gc.collect changes the workload and helps distinguish isolated cycles from retained objects. It cannot reclaim a reachable graph."
    ],[
      py("retained_callbacks.py · find the owner of a growing allocation site",`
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
      "Expect about 4 MiB of payload plus overhead. The list owns bound methods. Each method owns its Session through __self__. Clearing the list removes the external roots and the collector can break the self-cycles. A service should unregister individual subscriptions on teardown or use appropriately managed weak callbacks.",
      shell("Optional · Memray on a supported host, using a fresh output filename",`
python3.13 -m memray run --native -o callbacks.bin retained_callbacks.py
python3.13 -m memray stats callbacks.bin
python3.13 -m memray flamegraph -o callbacks.html callbacks.bin
`),
      "For an independent Memray run, make a working copy without tracemalloc instrumentation and keep the same workload and ownership assertions. The ordinary flame graph emphasizes the high-water mark. An end-of-run leak view can miss an expensive transient peak that was correctly released.",
      note("The optional objgraph and Memray workflows require separate installations. The standard-library retention example above runs without either package."),
      py("ownership_path.py · optional objgraph back-reference query",`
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
      "Run the optional inspection in a disposable worker. Expect a path through the registry list and a bound method. Drop the inspection results themselves before repeating the lifetime test. A path establishes reachability, not whether the ownership policy is correct."
    ],[
      "A snapshot diff can be flat when a worker allocates and frees a large temporary on every request. Collect peak and allocation-rate evidence too. If traced memory is flat but private pages grow, investigate native buffers, mappings, thread stacks and allocator fragmentation.",
      "gc.DEBUG_SAVEALL and object inspection can retain the very objects under investigation. Long tracebacks and profile captures can include sensitive paths. Profile representative canaries, limit capture duration and protect the artifacts. Always compare with an uninstrumented baseline."
    ],[
      ask("The allocation points to JSON decoding, but replacing the decoder does not stop growth. Why?",
        "The decoder may simply create the retained records. Follow a surviving record to caches, pending tasks, log handlers or callbacks. Break one candidate ownership edge in a controlled run and verify that the weak probe clears and the growth slope flattens."),
      ask("Memory drops only after worker recycling. Is that an acceptable fix?",
        "Recycling can provide temporary containment with bounded overlap and staggered restarts. It does not identify the cause. Preserve evidence across equal workload windows and set a capacity threshold that includes replacement workers and in-flight work.")
    ]),

    // 11. CPU profiling
    lesson([
      "Latency is elapsed time seen by a caller. CPU time is processor work consumed. A slow endpoint can be asleep, waiting in a queue or computing. Optimize the component that occupies the critical path. Start with wall time, process CPU time, completion count and concurrency measured over the same interval.",
      "Profiling answers where time went. Benchmarking tests whether a specific change improved the chosen outcome. Profile to find the candidate and then benchmark without the profiler. Check result equivalence before comparing speed."
    ],[
      "perf_counter_ns measures elapsed time with a monotonic high-resolution clock. process_time_ns sums process CPU consumption across threads while excluding sleep and child processes. thread_time_ns isolates the calling thread where supported. CPU divided by elapsed time approximates average utilized cores for that process over the interval.",
      table(["Tool or view","Use it for","Interpretation"],
        ["cProfile and pstats","Repeatable call-level attribution within the profiled thread","tottime excludes callees. cumtime includes them. Default elapsed timings can include waits."],
        ["py-spy","External sampling of Python stacks for a running or launched workload","Sample proportions estimate where stacks spend time. Short phases and sleeping-thread filters affect visibility."],
        ["Scalene","Line-oriented attribution across Python execution, native work and memory on supported systems","Check sampling windows, available metrics and version-specific support."],
        ["Flame graph","Inspect frequently sampled paths and callers","Width represents sample weight. Vertical position represents stack depth. Horizontal position generally does not encode time."]),
      "Deterministic profiling adds work at call boundaries and can disproportionately affect tiny functions. A sampled profile may miss a rare but catastrophic call. Async tasks can suspend inside an apparently slow function. Correlate profiler data with spans, loop lag and per-worker counters."
    ],[
      py("cpu_probe.py · compare elapsed and CPU clocks before reading a profile",`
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
      "The unprofiled run includes a deliberate 20 ms wait. The profiled call repeats the work. Look for high cumulative time in the aggregation path and high call counts in normalization. Do not add cumulative times for callers and their callees. They overlap.",
      shell("Optional · launch a local workload under external samplers",`
py-spy record --rate 100 -o cpu.svg -- python3.13 cpu_probe.py
python3.13 -m scalene run --cpu-only cpu_probe.py
`),
      "For useful sampling, repeat the representative workload for several seconds in a separate driver without cProfile. Use the installed Scalene CLI’s run or script mode to profile that driver. Compare Python and native attribution before moving a loop across a language boundary. Sampling another process may require host permissions. Prefer a dedicated test process.",
      h("Estimate the ceiling"),
      "If normalization truly occupies 40% of uninstrumented elapsed time and becomes four times faster, the predicted total is 0.60 + 0.40 / 4 = 0.70 of baseline. The maximum expected speedup under those assumptions is about 1.43×. Recalculate if queueing, parallelism or input distributions change."
    ],[
      "A low CPU-to-wall ratio does not identify the wait. Measure executor queue time, lock wait and remote calls separately. A process using more than one CPU-second per elapsed second can be performing native parallel work. Parent-process clocks exclude process-pool workers.",
      "Warm caches and changing CPU frequency can dominate short microbenchmarks. Alternate candidate order, use several fresh processes, report distributions and retain representative data skew. A faster median accompanied by worse p99 or memory pressure may be a regression."
    ],[
      ask("A wide parent bar has almost no self time. Would rewriting the parent in C help?",
        "Inspect its descendants and invocation count first. The parent may only dispatch expensive work. Reduce repeated calls, batch across the expensive boundary or optimize the hot leaf. Validate with unprofiled latency and throughput."),
      ask("A background worker’s profile suggests 80% idle time despite a queue backlog. What next?",
        "Check whether the profiler includes blocked threads and whether the backlog belongs to that worker’s partition. Inspect connection acquisition, synchronization, partition skew and rate-limit waits. Measure actual service time after dequeue.")
    ]),

    // 12. Vectorization
    lesson([
      "Vectorization expresses work over a block of typed values so a compiled loop can process many elements per Python call. Its largest benefit often comes from avoiding repeated Python object dispatch. Contiguous access, low temporary allocation and suitable arithmetic types determine whether that advantage survives at scale.",
      "Plan the shape of every intermediate before running the expression. Broadcasting can reuse inputs without copying them, yet the result can still be enormous. The fastest safe approach may be a Python loop over tiles with vectorized work inside each tile."
    ],[
      "A NumPy ndarray describes a data buffer using dtype, shape, strides and an offset. In a strided view the byte displacement of element (i, j) from the view’s first element is i times stride0 plus j times stride1. A C-contiguous float64 matrix with four columns typically has strides (32, 8). Transposition can swap the strides without moving data.",
      table(["Operation","Storage consequence"],
        ["Basic slice or transpose","Usually a view. Negative or large strides can hurt locality. A small view can keep a large owner alive."],
        ["Integer-array or Boolean indexing","Advanced indexing generally allocates a new result."],
        ["Broadcasting","Align dimensions from the right. Matching dimensions or a size of one are compatible. A singleton input can be reused with a zero stride."],
        ["ufunc with out=","Reuse a compatible destination. Overlap, casting or alignment may still require internal buffering."],
        ["np.vectorize","Convenience interface that usually calls Python per element. It does not automatically compile the function."]),
      "An input shaped (100000, 64) compared against (1000, 64) using a three-dimensional difference creates 6.4 billion elements. At eight bytes each that is 51.2 GB before squaring or reducing. Tile the rows, reuse scratch memory or choose a lower-dimensional formulation."
    ],[
      py("feature_distance.py · blocked nearest-centroid search with a correctness oracle",`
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
      "The input uses a non-contiguous slice. The final block has one row, which tests the shortened scratch view. The main scratch array occupies 32 × 12 × 4 × 8 = 12,288 bytes. Each full reduction result adds 3,072 bytes, plus checks, outputs and possible internal buffers. Squared distance preserves the minimum without a square root.",
      py("layout_probe.py · inspect views and copies on the deployment build",`
import numpy as np

matrix = np.arange(12, dtype=np.float64).reshape(3, 4)
for name, view in (("base", matrix), ("transpose", matrix.T),
                   ("step", matrix[:, ::2]), ("gather", matrix[:, [0, 2]])):
    print(name, view.shape, view.strides, np.shares_memory(matrix, view))
assert np.shares_memory(matrix, matrix.T)
assert not np.shares_memory(matrix, matrix[:, [0, 2]])
`)
    ],[
      "Integer arithmetic can overflow before a later float conversion. Cast before subtraction or squaring and document tolerance. Floating-point reduction order can affect near-ties. Define behavior for invalid values, duplicate centroids, empty inputs and out-of-range magnitudes.",
      "Contiguous copies add memory traffic. A one-time copy can pay off across many kernels but lose on a single pass. Benchmark cold conversion and reused arrays separately. Limit native BLAS worker counts when combining numerical libraries with process pools.",
      "For many centroids, the identity squared distance = squared norm of x + squared norm of c − 2 times their dot product avoids the three-dimensional intermediate. It can suffer cancellation for nearly equal large vectors. Verify ranking and memory bounds before adopting it."
    ],[
      ask("A vectorized rewrite is slower on 16-row batches. Is the array library malfunctioning?",
        "Measure conversion, allocation and kernel time separately. Dispatch can dominate tiny arrays. Reuse typed buffers, batch only within the latency budget and keep a simple scalar path if a representative crossover benchmark supports it."),
      ask("A broadcast consumes 20 GiB even though both inputs are small. What should be reviewed?",
        "Write every intermediate shape and multiply by the promoted dtype size. Count simultaneously live arrays and account for any copies. Bound tile dimensions from a per-worker memory budget and assert equivalence against a small scalar implementation.")
    ]),


    // 13. Native kernels
    lesson([
      "Move a hot loop across a native boundary when profiling demonstrates that per-element dispatch or temporary arrays dominate. Choose a kernel with enough work per call to pay for validation, conversions and return-value construction. Keep orchestration, cancellation and observability in Python.",
      "The running example computes a clipped sum of squares for a telemetry window. Large values contribute at most cap squared. A fused loop reads the input once and keeps the reduction in a scalar. Define the numeric contract before optimizing it, including which inputs to reject."
    ],[
      table(["Approach","Execution and distribution","Best fit"],
        ["Cython","Translate typed source to C or C++, then compile a Python extension ahead of time. Ship compatible wheels.","Predictable startup, buffer access, existing C libraries and explicit control over critical loops."],
        ["Numba @njit","Compile supported numerical Python operations to native code specialized for argument types. First use can compile a new signature.","Iterating on numerical kernels with supported NumPy types and acceptable warm-up."],
        ["Rust with PyO3","Build a native library with explicit Python bindings, often packaged through maturin.","Complex native data structures, ownership-sensitive code and a reusable Rust core."],
        ["NumPy","Call precompiled array operations and reductions.","Existing operations already fit the desired shape and temporary budget."]),
      "A Cython typed memoryview describes a buffer, its format and strides. const double[::1] accepts a one-dimensional contiguous double buffer for reading without requiring a writable exporter. A strided input may need a deliberate contiguous copy. Hold the exporter alive throughout the native call.",
      "A function marked nogil is safe to call without the GIL. The with nogil block actually releases it on a conventional build. Avoid Python object operations inside that block. noexcept avoids hidden exception checks in a genuinely non-raising C helper. Never use it to conceal possible Python failures.",
      "Numba’s @njit requests nopython compilation. Unsupported operations can fail at specialization. nogil=True can release the GIL while compiled code executes. parallel=True is a separate choice and requires a suitable loop or transformation. Neither option makes overlapping writes safe."
    ],[
      note("The reference runs with the standard library. The two native implementations require optional packages and a compiler. The Phase 4 bundle includes the source files together under examples/module3/13/. The native builds were not verified on the reference host."),
      h("Establish a reference result"),
      py("energy_reference.py · dependency-free numerical oracle",`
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
      "Use finite float64 sensor values and a positive cap small enough that the accumulated result fits float64. The reference uses fsum for a more accurate baseline. A native sequential sum can have different rounding. Choose an error budget from the application’s accuracy requirements.",
      h("Compile a checked Cython boundary"),
      {caption:"energy_ext.pyx · Cython 3 source",lang:"python",code:`from libc.math cimport fabs, isfinite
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
    return result`},
      shell("Local Cython build · active Python 3.13 environment with compiler and headers",`
python -m pip install "Cython>=3.0.11" setuptools
cythonize -i -a energy_ext.pyx
`),
      "Save the three source files in this lesson together. The build produces an importable local extension and annotated HTML showing Python interactions. Bounds checks are disabled only in the loop whose index is constrained by the view length. The negative sentinel is outside the valid result domain, so the wrapper can raise after reattaching to Python.",
      h("Compare independently compiled kernels"),
      py("kernel_check.py · optional NumPy, Numba and local Cython extension",`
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
      shell("Run from the build directory with a compatible Numba release",`
python -m pip install numpy numba
python energy_reference.py
python kernel_check.py
`),
      "Both kernels assume ownership rules that prevent concurrent mutation and use a contiguous one-dimensional float64 input. Validate shape and layout once at your public boundary. Track conversion time separately. The first Numba call can load a cached specialization or invoke compilation, so test an empty cache and a warm cache separately."
    ],[
      "Releasing the GIL can improve concurrent throughput while leaving single-call speed unchanged. A const view does not prevent a second writer from modifying the same buffer. Use exclusive ownership or an immutable snapshot. Disabling bounds checks on an unverified index can turn a Python exception into memory corruption.",
      "fastmath may relax floating-point rules, changing reductions and invalidating assumptions about NaN or infinity. Keep it disabled for this contract. Test empty inputs, extreme finite values, non-contiguous views, invalid types, duplicate work and aliasing at the boundary.",
      "An FFI call can erase gains if it copies every row into native storage or repeatedly crosses back into Python. With PyO3, separate owned native data from Python-bound objects, release interpreter access only for suitable work and translate errors at the boundary. Budget for wheel builds and native debugging on every deployment target."
    ],[
      ask("A JIT kernel is excellent after warm-up but new workers miss their first deadline. How do you respond?",
        "Record first-use compilation by signature and shape-related layout, then warm supported signatures before readiness. Test cache invalidation across deployments. If startup remains dominant, compare ahead-of-time wheels or a NumPy fallback using the same correctness suite."),
      ask("Eight processes each launch eight numerical threads on an eight-core host. What experiment would you run?",
        "Fix total CPU and memory budgets. Compare one process with native parallelism, multiple single-threaded workers and a small hybrid configuration. Measure throughput, context switches, bandwidth, p99 and numerical stability. Keep one layer in charge of parallelism unless the hybrid demonstrates a repeatable benefit.")
    ])
  ]);
})();

