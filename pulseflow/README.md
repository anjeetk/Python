# PulseFlow

PulseFlow is a local, fault-tolerant **asynchronous data pipeline** written for **Python 3.13+**. It reads telemetry records from a **JSON Lines** file (one JSON object per line), validates each record, computes a numeric summary (`energy`), and stores the results safely in a **SQLite** database.

## Key Terms Used Here

- **JSON Lines (`.jsonl`):** A plain text file where every line is its own self-contained JSON object.
- **Bounded queue & backpressure:** A waiting line with a maximum size. When workers fall behind, the reader pauses instead of filling up all your RAM.
- **Idempotency (safe replay):** Running the same input more than once produces the same final database state without duplicating records.
- **Dead-letter queue (DLQ):** A quarantine table in SQLite where invalid or repeatedly failing records are saved for inspection instead of stopping the whole pipeline.
- **Circuit breaker:** A safety switch that temporarily stops sending requests to a failing database/sink so it isn't overwhelmed.

> **Designed for:** One local, unchanged input file on a local disk, run by a single supervising CLI process per SQLite database.

---

## Quick Start

### Option A: Using `uv` (Recommended)

Run these commands inside the `pulseflow/` folder. *(The first `uv sync` needs internet access to download Pydantic and generate `uv.lock`. Commit that lockfile in real projects.)*

```bash
uv sync --python 3.13
uv run --locked pulseflow examples/events.jsonl --db run.sqlite3 --verbose
uv run --locked pulseflow examples/events.jsonl --db run.sqlite3
uv run --locked pulseflow examples/invalid.jsonl --db run.sqlite3
```

**What happens on each command:**
1. **`uv sync`** creates the virtual environment and resolves dependencies.
2. **First `events.jsonl` run** (fresh DB) stores **2 new events** and recognizes **1 duplicate** → exits with **`0`**.
3. **Second `events.jsonl` run** (same DB) recognizes **all 3 rows as duplicates** → exits with **`0`**.
4. **`invalid.jsonl` run** quarantines **3 bad rows** into the DLQ table → deliberately exits with **`2`**.

### Exit Codes & Output Streams

| Exit Code | Meaning |
| --- | --- |
| **`0`** | Every input line was stored or matched an existing duplicate. |
| **`2`** | One or more invalid/rejected records were sent to the DLQ, *or* there was a CLI usage error. |
| **`1`** | Fatal operational failure (e.g., storage failure or oversized line). |
| **`130`** | Graceful shutdown triggered by `SIGINT` / `SIGTERM` after draining accepted work. |

- **Final summary:** Printed as JSON to **`stdout`** (easy for scripts to parse).
- **Operational logs:** Printed as JSON to **`stderr`** (kept separate from the summary).

### Option B: Using `pip` or Running Directly from Source

Inside an activated Python 3.13 virtual environment:

```bash
python -m pip install .
pulseflow examples/events.jsonl --db run.sqlite3
```

If **Pydantic v2** is already installed, you can also run directly from source without installing on POSIX systems:

```bash
PYTHONPATH=src python3.13 -m pulseflow.cli examples/events.jsonl --db local.sqlite3
```

*(Note: The built wheel installs the `pulseflow` CLI and `pulseflow-bench` benchmark command. Keep using this source directory when running the example files and test suite.)*

---

## Inspecting Results & How Replay Works

Query the SQLite database to verify what PulseFlow stored:

```bash
uv run --locked python - <<'PY'
from contextlib import closing
import sqlite3
with closing(sqlite3.connect("run.sqlite3")) as db:
    print(db.execute("SELECT event_id, energy FROM events ORDER BY event_id").fetchall())
    print(db.execute("SELECT reason, count(*) FROM dlq GROUP BY reason").fetchall())
    print(db.execute("PRAGMA integrity_check").fetchone())
PY
```

**Expected energies:** **`25`** and **`8`**.

> **Privacy & security tip:** The `dlq` table stores raw input payloads so you can debug failures. Protect access to the database and its `-wal` files, set a retention policy, and avoid printing raw payloads in normal logs.

### Input Validation Rules

Each line must satisfy strict rules before it reaches the database:
- **Line length:** At most **65,536 bytes** including the newline terminator. An oversized line **stops the run** immediately rather than splitting the line or buffering unbounded memory—fix it before retrying.
- **`event_id`:** ASCII string, 1–80 characters, letters/digits/underscores/hyphens only.
- **`samples`:** List of 1–4,096 integers, each between `-1,000,000` and `1,000,000`.
- **No extra fields:** Unexpected JSON keys are rejected and sent to the DLQ.

### Replay, Conflicts & Failure Guarantees

- **Record identity:** Each input row gets a key combining the **SHA-256 fingerprint** of its exact bytes and its **1-based line number**. Keep the original file unchanged until you verify outcomes. Use **one database per dataset**—editing bytes or reordering lines changes record keys.
- **One canonical event per ID:** Replaying an identical body converges cleanly. If two *different* bodies share the same `event_id`, the later commit is quarantined as a conflict. Because workers can finish out of order, **first commit wins** (not necessarily first line).
- **Safe status transitions:** A delayed DLQ write cannot overwrite a committed success. A later successful replay clears an earlier transient DLQ row for that same record.
- **Shared-storage outage:** If SQLite itself fails, even DLQ writes may fail, so PulseFlow aborts the run.
- **Boundary:** PulseFlow does **not** guarantee exactly-once delivery to external APIs or webhooks.

---

## Tuning Capacity & Graceful Shutdown

```bash
uv run --locked pulseflow examples/events.jsonl --db cpu.sqlite3 --workers 4 --capacity 32 --concurrency 2 --processes 2 --grace 10
```

- **`--capacity`** limits only items waiting in the bounded queue (it does *not* count items already inside workers, the producer's current line, parsed values, SQLite buffers, or native memory).
- **`--concurrency`** sets the shared semaphore limit for simultaneous sink attempts. *(Early validation rejections bypass the circuit breaker.)*
- **`--workers`** sets the number of `asyncio` worker tasks in the `TaskGroup`.
- **`--processes`** enables process-pool workers for heavier CPU work.
- **`--grace`** bounds how long PulseFlow waits cooperatively after **`SIGINT` or `SIGTERM`** to finish an in-progress admission and drain accepted items.

> **Shutdown caveat:** A grace timer cannot forcibly interrupt a blocked OS call or stuck process-pool shutdown. In production, use an external process supervisor with a slightly longer hard-stop timeout. After any forced kill, inspect the database and safely replay the file.

---

## Tests, Checks & Benchmarks

Run inside `pulseflow/`:

```bash
uv run --locked pytest -q
uv run --locked ruff check src tests
uv run --locked mypy src
uv run --locked pulseflow-bench --count 2000 --width 32
uv run --locked pulseflow-bench --count 2000 --width 32 --trace
uv build
```

You can also run the built-in `unittest` suites without `pytest` (with Pydantic v2 installed):

```bash
PYTHONPATH=src python3.13 -m unittest discover -s tests -p 'test_p*.py' -v
PYTHONPATH=src python3.13 -m unittest discover -s tests -p test_signals.py -v
```

### Understanding `pulseflow-bench`

- Generates synthetic JSON data in memory and writes to a fresh temporary SQLite database.
- Excludes disk reading, file hashing, and schema creation—so always also time the real CLI on your target disk!
- **`--trace`** reports peak Python allocations tracked by `tracemalloc`.
- The event-loop monitor checks roughly every **10 ms** and keeps the most recent **10,000** lag samples (`p95` lag is omitted when fewer than 20 samples are recorded).

---

## Verification Notes

- Target requirement is **Python 3.13+**.
- Source-level integration and benchmark runs during authoring used **Python 3.12.16** with **Pydantic 2.13.4**.
- **Python 3.13.5** compiled the source and passed the dependency-free policy test suite.
- `pytest`, `ruff`, `mypy`, and the full Python 3.13 dependency stack were unavailable in the authoring environment. See Module 5 of the browser handbook for the interactive architecture explorer, fault model, and full source listings.
