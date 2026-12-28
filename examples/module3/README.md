# Module 3 · Concurrency and Performance Lab Files

This folder contains runnable Python scripts that pair with **Module 3** of the handbook. Each two-digit folder matches a lesson number (for example, `02/` goes with Lesson 2, *Multiprocessing*).

## Key Terms Used Here

- **Shared memory:** A region of RAM that two or more separate processes can read and write without copying the entire data structure over a pipe.
- **Event loop lag:** How late the `asyncio` scheduler wakes up to run a waiting task—a high lag means something is blocking the loop.
- **Overselling (race condition):** Two concurrent updates read the same stale count (e.g., "1 seat left") and both succeed, leaving a negative balance.
- **Extension module (Cython):** Python-like code compiled into a native C library so tight numeric loops run much faster.

## Quick Start

Use **CPython 3.13**. Run these commands from the **root folder** (the one containing `index.html`) so each script starts in a fresh interpreter with assertions enabled:

```bash
python3.13 examples/module3/02/shared_scan.py
python3.13 examples/module3/04/lag_probe.py
python3.13 examples/module3/07/last_seat.py
python3.13 examples/module3/10/retained_callbacks.py
```

### What Each Quick Check Demonstrates

- **`02/shared_scan.py`** — Uses OS shared memory and creates child processes to scan data without duplicating it.
- **`04/lag_probe.py`** — Deliberately blocks its own event loop during the control test so you can *see* event-loop lag spike, then contrasts it with non-blocking behavior.
- **`07/last_seat.py`** — Deliberately triggers an overselling bug first, then runs the properly locked version to show the fix.
- **`10/retained_callbacks.py`** — Temporarily holds about **4 MiB** of sample buffers in memory to demonstrate how callbacks can keep objects alive longer than expected.

### Other Notable Files

- **Lesson 08 (`08/stack_sample.py`)** — Uses Python's process-wide `faulthandler` watchdog to dump thread stacks.
- **Lesson 12 (`12/feature_distance.py`, `12/layout_probe.py`)** — Uses **NumPy** (reference run used NumPy 2.2.4).
- **Lesson 13 (`13/energy_reference.py`)** — Pure standard-library baseline implementation (no extra packages needed).

## Optional Packages & Profilers

The handbook itself needs **zero** third-party packages. When you want to try optional lab tools, create a disposable Python 3.13 virtual environment first so you don't clutter your global install:

- **`ownership_path.py`** (Lesson 10) needs `objgraph` installed.
- **Memray, py-spy, and Scalene** are optional memory/CPU profilers discussed in Lessons 10–11. Check each tool's `--help` output and platform support before recording.

### Compiling the Cython Example (Lesson 13)

To compare pure Python, Cython, and Numba, install a C compiler and your OS's Python development headers first, then run from inside `examples/module3/13/` with your virtual environment activated:

```bash
python -m pip install "Cython>=3.0.11" setuptools numpy numba
cythonize -i -a energy_ext.pyx
python energy_reference.py
python kernel_check.py
```

- `energy_ext.pyx` is Cython source code—**compile it first** with `cythonize` before trying to import `energy_ext`.
- Run `kernel_check.py` directly from that directory so it can import the sibling modules cleanly.

## Verification Notes

- **18 standard scripts** were tested on Linux with CPython 3.13.5.
- `ownership_path.py` and `kernel_check.py` passed Python syntax checks only (optional packages were not installed during authoring).
- The Cython build and external profiler commands were not executed during authoring.
- **Timing tip:** Exact speeds depend heavily on your CPU, OS, and background load—always compare *relative* differences measured on your own machine.
