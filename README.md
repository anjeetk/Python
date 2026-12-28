# Advanced Python Field Guide

An interactive, offline handbook for engineers who know Python syntax and want to understand how Python behaves under load, where performance goes, and how to recover when a service fails.

**5 modules · 51 topic lessons · 4 interactive labs · 104 engineering checkpoints · 1 capstone**

## Open the handbook

1. Clone this repository or download and extract the ZIP.
2. Open `index.html` in a modern browser. Keep `app.js`, `styles.css`, and the `data/` directory beside it.
3. Press **/** to search for a topic, or open **Interactive labs** to explore a runtime behavior.

The handbook runs locally with HTML, CSS, and vanilla JavaScript. It needs no server, build step, or internet connection. Reading progress and theme preferences are stored in your browser when local storage is available.

Run the Python examples separately in a terminal. The guide targets Python 3.13+. Some labs require additional packages.

## Curriculum

| Module | Coverage | Topics |
| --- | --- | ---: |
| 01 · Python internals | Execution, object layout, frames, reference counting, garbage collection, the GIL, free threading, bytecode, and memory management | 12 |
| 02 · Advanced Python | Decorators, generators, closures, context managers, descriptors, metaclasses, typing, protocols, and dependency injection | 13 |
| 03 · Concurrency and performance | Threads, processes, asyncio, synchronization, profiling, NumPy, Cython, and Numba | 13 |
| 04 · Production Python | Packaging, dependency management, logging, configuration, Pydantic, testing, linting, and static analysis | 13 |
| 05 · PulseFlow | Design, run, and test a fault-tolerant asynchronous data pipeline | Capstone |

Each topic starts with a mental model, explains the runtime mechanics, and develops a practical example. Trade-offs and expandable checkpoint answers help you test your engineering judgment.

## Interactive labs

| Lab | Try this |
| --- | --- |
| Reference counting and cyclic GC | Remove the last external reference to a cycle and see why the objects survive until collection. |
| Descriptors and method resolution order | Change the class definition and instance dictionary to predict which value an attribute read returns. |
| Event loop and threads | Switch between I/O-first and CPU-first workloads to compare scheduling under four execution models. |
| PulseFlow architecture | Follow a successful write, malformed input, exhausted retries, an open circuit, a replay, or a conflicting event ID. Select any stage to inspect its implementation. |

The scheduling timelines illustrate possible execution orders. Use the included profiling programs to measure performance on your own machine.

## Run the PulseFlow capstone

[PulseFlow](pulseflow/README.md) reads JSON Lines telemetry, validates each record with Pydantic v2, computes the sum of squared readings, and stores results in SQLite.

A bounded queue applies backpressure. An `asyncio.TaskGroup` owns the workers, and a semaphore limits concurrent sink attempts. Transient failures trigger exponential backoff with jitter. A circuit breaker limits repeated calls to a failing sink. Invalid or exhausted records go to a dead-letter queue for inspection.

### Try a replay

With [uv](https://docs.astral.sh/uv/) installed, run these commands from the repository root. The first sync normally needs internet access to resolve dependencies and create `uv.lock`.

```bash
cd pulseflow
uv sync --python 3.13
uv run --locked pulseflow examples/events.jsonl --db demo.sqlite3 --verbose
uv run --locked pulseflow examples/events.jsonl --db demo.sqlite3
```

With a fresh database, the first run stores two events and recognizes one duplicate. The second run recognizes all three records as duplicates. The database still contains two canonical events.

To exercise the rejection path, run the invalid fixture.

```bash
uv run --locked pulseflow examples/invalid.jsonl --db demo.sqlite3
```

This command deliberately returns exit code `2` and quarantines three records. The [PulseFlow README](pulseflow/README.md) explains how to inspect the database, replay input, and handle shutdown.

### Test and benchmark

Run from the `pulseflow/` directory after syncing dependencies.

```bash
uv run --locked pytest -q
uv run --locked pulseflow-bench --count 2000 --width 32
uv run --locked pulseflow-bench --count 2000 --width 32 --trace
```

Compare throughput and event-loop lag across the two runs. The traced run also reports peak Python allocations. Tracing itself can affect performance.

**Recovery boundary:** PulseFlow uses an immutable input file and one SQLite database per dataset. Replaying the file preserves committed event identities. External side effects need their own idempotency and recovery guarantees.

## Repository map

| Path | Purpose |
| --- | --- |
| [index.html](index.html) | Browser entry point |
| [styles.css](styles.css) | Responsive layout and light and dark themes |
| [app.js](app.js) | Navigation, search, progress tracking, code highlighting, and interactive labs |
| [data/](data/) | Five handbook content modules |
| [Concurrency labs](examples/module3/README.md) | Scheduling, profiling, vectorization, and native-code exercises |
| [Production labs](examples/module4/README.md) | Packaging, testing, and a working BatchMeter CLI |
| [PulseFlow](pulseflow/README.md) | Capstone source, fixtures, tests, benchmarks, and setup instructions |

## Contributing

For a technical correction, include the module, topic, Python version, and a minimal example showing the discrepancy. For a new exercise, include the expected outcome and explain which runtime behavior or engineering trade-off it demonstrates.
