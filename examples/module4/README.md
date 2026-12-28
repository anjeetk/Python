# Module 4 · Production Python Lab Files

This folder holds runnable scripts and a complete mini-package (`batchmeter/`) that accompany **Module 4** of the handbook.

## Key Terms Used Here

- **Wheel (`.whl`):** A pre-built Python package archive that installs quickly without rebuilding from source.
- **Hash pinning (`--require-hashes`):** Listing each package's exact SHA-256 fingerprint so the installer refuses tampered or unexpected files.
- **Virtual environment (`venv`):** An isolated folder containing its own Python interpreter and installed libraries so projects don't clash.
- **Source layout (`src/`):** Putting package code inside a `src/` folder so tests import the *installed* package rather than accidentally importing local files.

## Before You Start

- Make sure you extracted the entire archive and opened `index.html` at the root for the handbook.
- Use **CPython 3.13** and a fresh virtual environment.
- Commands below use POSIX paths (Linux/macOS) starting inside `examples/module4`. On Windows, replace `bin/` with `Scripts/`.

---

## Offline Smoke Test (No Internet Needed)

The `batchmeter` wheel has **no third-party runtime dependencies**, so you can install and test it completely offline.

### Option A: Using `uv`

```bash
cd batchmeter
uv venv --offline --python 3.13 .smoke
uv pip install --offline --python .smoke/bin/python --no-index --find-links dist --require-hashes -r reviewed.txt
.smoke/bin/batchmeter 12 8 5
.smoke/bin/python -I smoke.py -v
.smoke/bin/python ../13/inventory.py
```

### Option B: Using only standard `pip`

```bash
python3.13 -m venv .pip-check
.pip-check/bin/python -m pip install --no-index --find-links dist --require-hashes -r reviewed.txt
.pip-check/bin/python -I smoke.py -v
```

**What you should see:**
- `batchmeter 12 8 5` prints **`25`**.
- `smoke.py` reports **6 passing tests**.
- `inventory.py` lists **`batchmeter 0.1.0`** among installed packages.

> **Hash tip:** The hash in `reviewed.txt` matches the pre-built wheel included here. If you rebuild the wheel yourself, the file bytes (and therefore its hash) may change—always compare against the original manifest before updating a pinned hash.

---

## Lesson-to-File Map

| Lesson | Files & What They Show |
| --- | --- |
| **01** | `01/environment_report.py` — Prints your active interpreter and package paths. *(Review paths before sharing logs publicly.)* |
| **02** | `batchmeter/uv.lock`, `batchmeter/Dockerfile` — Lockfiles, reproducible syncs, and smart Docker layer ordering. |
| **03** | `batchmeter/pyproject.toml`, `03/metadata_check.py` — Modern project metadata and inspecting built distributions in `dist/`. |
| **04** | `batchmeter/src/`, `batchmeter/dist/` — Typed package API, console command entry point, wheel, and source archive. |
| **05** | `05/events.py` — Keeping correlation IDs isolated across concurrent `asyncio` tasks with `contextvars`. |
| **06** | `06/failures.py` — Splitting an `ExceptionGroup` into separate recovery categories. |
| **07** | `07/settings_probe.py` — Typed config loading with `pydantic-settings` and Pydantic v2 (uses sample test-only inputs). |
| **08** | `08/events_v2.py` — Strict schema validation using Pydantic v2. |
| **09** | `batchmeter/tests/` — Tests using `pytest` and `pytest-asyncio`. Install the wheel into the same environment first. |
| **10** | `10/submissions.py` — Isolating dependencies with `unittest.mock` (and `monkeypatch` in the shared package tests). |
| **11** | `batchmeter/quality.sh`, `batchmeter/.pre-commit-config.yaml` — Linting/formatting checks (run `quality.sh` from inside `batchmeter/`). |
| **12** | `12/checked_feed.py` — Static typing with stub files (`.pyi`). Run with `python3.13 12/checked_feed.py` so the sibling module imports cleanly. |
| **13** | `13/inventory.py`, `13/wheel_pin.py` — Inspecting installed packages and computing a local SHA-256 artifact pin. |

---

## Optional Development Environment

To run the Pydantic, pytest, Ruff, mypy, and Pyright examples, create a dedicated dev environment from inside `batchmeter/` (requires internet access to fetch packages):

```bash
uv venv --python 3.13 .tools
. .tools/bin/activate
uv pip install --python .tools/bin/python dist/*.whl 'pydantic>=2,<3' 'pydantic-settings>=2,<3' pytest pytest-asyncio mypy pyright ruff pre-commit
python ../07/settings_probe.py
python ../08/events_v2.py
python -m pytest -q
sh quality.sh
```

> **Good to know:** `batchmeter` itself ships with zero third-party runtime dependencies, so its lockfile doesn't pin these separate dev tools. Pin dev tools separately in real CI pipelines. Pyright may require Node.js, and Docker builds or live vulnerability scans may contact external services.

## Verification Notes

- Standard-library scripts were verified on Linux with **CPython 3.13.5**.
- The Pydantic examples were verified on CPython 3.12.16 with Pydantic 2.13.4 and `pydantic-settings` 2.15.0.
- The wheel was built with `uv 0.13.15` and installed offline into clean Python 3.13 environments using both `uv` and `pip` with hash verification; all 6 smoke tests passed.
- Pytest, Ruff, pre-commit, mypy, Pyright, Docker builds, and live vulnerability scans were not executed in the authoring environment.
