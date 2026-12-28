# PulseFlow

PulseFlow processes newline-delimited telemetry with a bounded asyncio pipeline and a file-backed SQLite store. It is a local reference implementation for Python 3.13+. Use a regular, immutable input file, a local disk and one supervising CLI process per dataset.

## Quick start

From this directory, use Python 3.13 and uv with access to the package index for the first installation. The first sync resolves dependencies and creates uv.lock. Review and commit that lock for your deployment. A pre-resolved third-party lock is not included.

```bash
uv sync --python 3.13
uv run --locked pulseflow examples/events.jsonl --db run.sqlite3 --verbose
uv run --locked pulseflow examples/events.jsonl --db run.sqlite3
uv run --locked pulseflow examples/invalid.jsonl --db run.sqlite3
```

In a fresh database expect two new events and one duplicate on the first run. A second run reports three duplicates. The third command deliberately returns 2 and records three invalid rows. Exit 0 means all inputs were stored or duplicates. Exit 1 means a fatal operational failure. Usage errors also return 2. A drained interrupt returns 130. The summary is JSON on stdout. Operational JSON logs go to stderr.

Alternative with pip in an activated Python 3.13 virtual environment:

```bash
python -m pip install .
pulseflow examples/events.jsonl --db run.sqlite3
```

The wheel installs the CLI and benchmark. Run the examples and tests from this source project. If Pydantic v2 is already installed, the source also runs without installation on POSIX:

```bash
PYTHONPATH=src python3.13 -m pulseflow.cli examples/events.jsonl --db local.sqlite3
```

## Inspect and replay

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

Expected energies are 25 and 8. The DLQ view includes raw payloads. Restrict access to the database and its WAL files, apply retention and avoid printing payloads in routine diagnostics.

Each JSON object has an ASCII event_id of 1–80 letters, digits, underscores or hyphens and 1–4096 integer samples in [-1000000, 1000000]. Fields are strict and additional fields are rejected. The physical line including its terminator must be at most 65536 bytes. An oversized line stops the run instead of being split or buffered without limit. Repair it before retrying. Ordinary malformed lines go to the DLQ.

Ingestion is replay-based. Keep the original file until outcomes are verified. On restart rerun the unchanged file against the same database. Every row is processed again. A record key combines a SHA-256 fingerprint of its exact bytes with its one-based line number. Use a separate database per dataset. Changing bytes or order changes those keys. A corrected line creates a new outcome and does not automatically retire the old invalid row.

The sink stores one canonical body and energy per event ID. Equal replays converge. Two different bodies sharing one ID cause a conflict for the later commit. Workers may finish out of order, so first commit wins, not necessarily first line. Stable success cannot be overwritten by a delayed DLQ write. A later success clears an earlier transient DLQ status for the same record. A shared-storage outage can prevent DLQ writes too. Such failures abort the run. This design does not provide exactly-once delivery to external systems.

## Capacity and shutdown

```bash
uv run --locked pulseflow examples/events.jsonl --db cpu.sqlite3 --workers 4 --capacity 32 --concurrency 2 --processes 2 --grace 10
```

The queue bound excludes workers, the current producer item, parsed values, SQLite buffers and native work. Workers share a per-process breaker and semaphore for sink attempts. Rejections bypass that breaker. Send SIGINT or SIGTERM to the main process. It requests stop, finishes an already blocked admission and drains accepted items. The grace timer bounds cooperative waiting. It cannot forcibly interrupt an OS call, thread or process-pool shutdown. Use an external supervisor with a longer termination deadline. After forced termination, inspect outcomes and replay.

## Tests and performance

```bash
uv run --locked pytest -q
uv run --locked ruff check src tests
uv run --locked mypy src
uv run --locked pulseflow-bench --count 2000 --width 32
uv run --locked pulseflow-bench --count 2000 --width 32 --trace
uv build
```

The unittest suites also run without pytest in an environment with Pydantic v2:

```bash
PYTHONPATH=src python3.13 -m unittest discover -s tests -p 'test_p*.py' -v
PYTHONPATH=src python3.13 -m unittest discover -s tests -p test_signals.py -v
```

The benchmark uses synthetic in-memory JSON generation and a fresh temporary SQLite database. It excludes file reading, file fingerprints and schema initialization. Trace mode reports peak traced Python allocations. Compare independent runs, including the real CLI on the target filesystem. The loop monitor targets 10 ms ticks and retains 10000 recent lags. It omits p95 when fewer than 20 samples are available.

## Verification in the authoring environment

The target distribution requires Python 3.13+. Source-level integration and benchmark runs used Python 3.12.16 with Pydantic 2.13.4. Python 3.13.5 compiled the source and ran the dependency-free policy suite. Pytest, Ruff, mypy and the full Python 3.13 dependency environment were unavailable. See the handbook for the fault model, architecture explorer and complete source.
