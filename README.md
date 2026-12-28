# Python Field Guide

An offline, beginner-friendly interactive handbook for learning how Python works under the hood, how to write clean advanced code, how concurrency and performance work, and how to ship reliable production software.

**5 modules · 51 topic lessons · 1 capstone project · 4 interactive labs · Practice exercises & quizzes in every lesson**

---

## Live Website & Auto-Sync

This handbook is hosted on **GitHub Pages** and can be accessed from anywhere:

- **Live URL:** **https://anjeetk.github.io/Python/**
- **Automatic deployment:** Every push to `main` runs the GitHub Actions workflow [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml), which checks `app.js` and all `data/module*.js` files with Node.js and deploys the updated site automatically.
- **One-command local sync:** Run `./scripts/sync.sh "Your commit message"` to validate, commit, and push local changes in one step.
- **Automatic push on commit:** After cloning, run `git config core.hooksPath .githooks` once to enable automatic JS checks (`pre-commit`) and automatic pushing to `main` (`post-commit`). Set `PYGUIDE_NO_PUSH=1` to skip auto-push for a single commit.

---

## Quick Start

1. Clone this repository or download and extract the ZIP archive.
2. Open **`index.html`** in a modern browser. Keep `app.js`, `styles.css`, and the `data/` folder right next to it.
3. Use the **syllabus sidebar** to pick a topic, press **`/`** to search, or click **Interactive labs** to experiment with runtime behavior.

### Good to Know

- **Works offline:** Built with plain HTML, CSS, and JavaScript—no server, build step, or internet connection required.
- **Saves your progress:** Completed lessons and your light/dark theme preference are stored in your browser when local storage is available.
- **Python version:** Code examples target **Python 3.13+**. Run them separately in a terminal; some optional labs need extra packages.

---

## Curriculum Overview

Every module builds on the previous one. Each lesson ends with **highlighted takeaways**, **3 progressive practice exercises** (with hints and full walkthroughs), and **multiple-choice questions** (with instant feedback and an answer key).

| Module | What You Will Learn | Lessons |
| --- | --- | ---: |
| **01 · Python internals** | How Python reads, compiles, and runs code; memory layout, call stack vs. heap, reference counting, garbage collection, the GIL, free-threaded Python, mutability, copying, object lifecycle, bytecode, and memory management | 12 |
| **02 · Advanced Python** | Decorators, generators and iterators, closures, context managers, descriptors, metaclasses, abstract base classes, dataclasses, type hints, generics, protocols, dependency injection, and functional programming | 13 |
| **03 · Concurrency & performance** | Multithreading, multiprocessing, `asyncio`, event loops, coroutines, pools, race conditions, deadlocks, locks/semaphores, memory & CPU profiling, NumPy vectorization, and Cython/Numba | 13 |
| **04 · Production Python** | Virtual environments, `pip` and `uv`, `pyproject.toml`, packaging, structured logging, exception groups, configuration, Pydantic, Pytest, mocking, Ruff, static type checking, and dependency management | 13 |
| **05 · PulseFlow project** | Design, run, test, and benchmark a fault-tolerant asynchronous data pipeline end to end | 1 capstone |

---

## How Each Lesson Is Organized

1. **Core mental model** — Plain-language overview, an analogy or everyday example, and a glossary defining technical jargon on first use.
2. **Under the hood** — Step-by-step mechanics with headings, bullet lists, and summary tables.
3. **Worked example & walkthrough** — Runnable Python code, expected output, and a beginner-friendly explanation.
4. **Common pitfalls & trade-offs** — Mistakes to avoid and practical rules of thumb.
5. **Key takeaways & checkpoints** — Highlighted summary points plus expandable Q&A checks.
6. **Practice exercises** — 3 hands-on exercises (Easy → Medium → Challenging), each with a collapsible **Hint** and **Solution & Walkthrough**.
7. **Multiple-choice questions** — Interactive A–D quiz with instant checking and a collapsible **Answer Key & Explanations**.

---

## Interactive Browser Labs

| Lab | What to Experiment With |
| --- | --- |
| **Reference counting & cyclic GC** | Watch two lists point to each other, delete their variable names, and see why Python's garbage collector is needed to clean up reference cycles. |
| **Descriptor & MRO lookup** | Toggle class attributes, instance values, and `__getattr__` to trace the exact order Python searches when reading `account.limit`. |
| **Event loop vs. threads** | Compare I/O-first and CPU-first workloads across blocking code, GIL threads, free-threaded Python, and `asyncio`. |
| **PulseFlow architecture** | Trace 6 real scenarios—stored event, invalid input, exhausted retries, open circuit, replay, and conflicting ID—and inspect the matching Python code at each stage. |

> **Note:** The scheduling lab shows *possible* execution orders to build intuition. Always measure real performance on your own machine using the profiling labs.

---

## Running the PulseFlow Capstone

[PulseFlow](pulseflow/README.md) is a complete, runnable data pipeline. Think of it as an automated mailroom:

- It reads **JSON Lines** telemetry records (one JSON object per line) from a file.
- It checks each record with **Pydantic v2** to make sure it is valid.
- It calculates a simple summary value (the sum of squared readings) and saves the result in **SQLite**.
- A **bounded queue** applies **backpressure** (it pauses reading if workers fall behind, so memory stays safe).
- An `asyncio.TaskGroup` manages the worker tasks, and a **semaphore** limits how many database write attempts run at once.
- Temporary failures trigger **exponential backoff with jitter** (wait longer between retries, with a tiny random offset). A **circuit breaker** pauses calls to a failing sink so it can recover.
- Bad or repeatedly failing records go into a **dead-letter queue (DLQ)** table instead of crashing the whole job.

### Run a Quick Replay

With [uv](https://docs.astral.sh/uv/) installed, run these commands from the repository root. *(The first `uv sync` normally needs internet access to download Pydantic and generate `uv.lock`.)*

```bash
cd pulseflow
uv sync --python 3.13
uv run --locked pulseflow examples/events.jsonl --db demo.sqlite3 --verbose
uv run --locked pulseflow examples/events.jsonl --db demo.sqlite3
```

**What to expect:**
- **First run** (fresh database): stores **2 new events** and recognizes **1 duplicate**.
- **Second run** (same file, same database): recognizes **all 3 records as duplicates**. The database still safely holds only 2 unique events.

### Test the Rejection Path

```bash
uv run --locked pulseflow examples/invalid.jsonl --db demo.sqlite3
```

This intentionally returns exit code **`2`** and places **3 invalid records** in the DLQ table so you can inspect them. See [pulseflow/README.md](pulseflow/README.md) for SQL queries, replay rules, and shutdown details.

### Run Tests and Benchmarks

From inside `pulseflow/` after syncing dependencies:

```bash
uv run --locked pytest -q
uv run --locked pulseflow-bench --count 2000 --width 32
uv run --locked pulseflow-bench --count 2000 --width 32 --trace
```

Compare throughput and event-loop lag between the two benchmark runs. Adding `--trace` also prints peak Python memory allocations (tracing itself slows execution slightly, which is normal).

> **Important recovery boundary:** PulseFlow expects an **unchanged input file** and **one SQLite database per dataset**. Replaying that file preserves committed event IDs. If you ever trigger external side effects (like sending emails or calling webhooks), those external systems need their own duplicate-protection logic.

---

## Repository Map

| Path | What It Contains |
| --- | --- |
| [START-HERE.md](START-HERE.md) | 2-minute getting-started guide |
| [index.html](index.html) | Browser entry point for the handbook |
| [styles.css](styles.css) | Responsive layout, light/dark themes, and study-block styles |
| [app.js](app.js) | Navigation, search, progress tracking, code highlighting, quizzes, and interactive labs |
| [data/](data/) | All 5 rewritten handbook modules (lessons, exercises, and quizzes) |
| [examples/module3/](examples/module3/README.md) | Runnable concurrency, profiling, vectorization, and native-code labs |
| [examples/module4/](examples/module4/README.md) | Runnable packaging, testing, typing, and BatchMeter CLI labs |
| [pulseflow/](pulseflow/README.md) | PulseFlow capstone source code, fixtures, tests, benchmarks, and setup guide |

---

## Practice Exercises & Quick Check

### Exercise 1: Explore the Handbook *(Easy)*
Open `index.html`, press `/`, and search for `GIL`. Read Module 1's **Core mental model** and mark the lesson complete.
- **Hint:** The search bar accepts any topic title or keyword from a lesson.
- **Solution:** Pressing `/` focuses the top search bar. Typing `GIL` surfaces *Global interpreter lock*. Clicking **Mark complete** at the bottom updates the reading progress bar in the sidebar.

### Exercise 2: Verify Safe Replay in PulseFlow *(Medium)*
Run the two `events.jsonl` commands above on a brand-new database file named `practice.sqlite3`. Predict how many rows will be in the `events` table after the second run.
- **Hint:** Replaying the exact same file should never create duplicate rows.
- **Solution:** After both runs, `events` contains **2 rows** (not 4 and not 6). Run 1 stores 2 events and skips 1 duplicate inside the file; Run 2 treats all 3 lines as duplicates because their content matches what is already stored.

### Multiple-Choice Check

1. **Where does the handbook save your reading progress?**
   - A) In a remote cloud database
   - B) Inside `data/module1.js`
   - C) In your browser's local storage
   - D) Inside the SQLite demo database
2. **Which command deliberately exits with status code `2`?**
   - A) `uv sync --python 3.13`
   - B) `uv run --locked pulseflow examples/invalid.jsonl --db demo.sqlite3`
   - C) `uv run --locked pytest -q`
   - D) `uv run --locked pulseflow-bench --count 2000 --width 32`

**Answer Key:** **1 → C** (The handbook runs completely offline and stores completion status and theme preference in `localStorage`.) · **2 → B** (Running `invalid.jsonl` tests the rejection/DLQ path, which signals quarantined rows with exit code `2`.)

---

## Contributing

- **Spotted a technical error?** Mention the module, lesson title, Python version, and a short code snippet that shows the difference.
- **Want to add an exercise?** Include the expected outcome and explain which runtime behavior or trade-off it teaches.
