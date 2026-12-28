# Module 4 · Production Python labs

Extract the complete archive. Open index.html at its root for the handbook.
The browser app is offline. Python experiments run in a terminal.
Use CPython 3.13 and a fresh environment. Shell commands here use POSIX paths.
Start in examples/module4. On Windows, use the Scripts directory of the environment.

## Offline smoke test

The packaged wheel has no third-party runtime requirements. With uv installed locally,
run these commands from the batchmeter directory. No package index is needed.

```bash
cd batchmeter
uv venv --offline --python 3.13 .smoke
uv pip install --offline --python .smoke/bin/python --no-index --find-links dist --require-hashes -r reviewed.txt
.smoke/bin/batchmeter 12 8 5
.smoke/bin/python -I smoke.py -v
.smoke/bin/python ../13/inventory.py
```

Expect 25, six passing tests and an inventory containing batchmeter 0.1.0.
For a pip-only installation use a new environment with pip available.

```bash
python3.13 -m venv .pip-check
.pip-check/bin/python -m pip install --no-index --find-links dist --require-hashes -r reviewed.txt
.pip-check/bin/python -I smoke.py -v
```

The reviewed.txt hash matches the supplied wheel. A rebuild may produce different bytes.
Keep the original manifest and compare new output before accepting a replacement.

## Lesson map

| Lesson | Files and purpose |
|---|---|
| 01 | environment_report.py reports interpreter paths. Run locally and review paths before sharing. |
| 02 | batchmeter/uv.lock and Dockerfile show dependency synchronization and layer ordering. |
| 03 | batchmeter/pyproject.toml declares metadata. Run 03/metadata_check.py against dist. |
| 04 | batchmeter/src contains the typed API and console entry point. The dist directory contains a wheel and source archive. |
| 05 | events.py exercises isolated correlation IDs across asyncio tasks. |
| 06 | failures.py splits an ExceptionGroup into recovery categories. |
| 07 | settings_probe.py requires pydantic-settings and Pydantic v2. It uses test-only input. |
| 08 | events_v2.py requires Pydantic v2. |
| 09 | batchmeter/tests requires pytest and pytest-asyncio. Use the installed wheel in the same environment. |
| 10 | submissions.py uses unittest.mock. The shared package includes a pytest monkeypatch example. |
| 11 | batchmeter/quality.sh and .pre-commit-config.yaml expect preinstalled tools. Run the script from batchmeter. |
| 12 | Run python3.13 12/checked_feed.py normally so the adjacent provider is importable. |
| 13 | inventory.py inspects the current environment. wheel_pin.py computes a local artifact pin. |

## Optional development environment

From batchmeter, create a dedicated environment with an available package index.
These commands are for exploration. Pin development tools separately for repeatable CI.

```bash
uv venv --python 3.13 .tools
. .tools/bin/activate
uv pip install --python .tools/bin/python dist/*.whl 'pydantic>=2,<3' 'pydantic-settings>=2,<3' pytest pytest-asyncio mypy pyright ruff pre-commit
python ../07/settings_probe.py
python ../08/events_v2.py
python -m pytest -q
sh quality.sh
```

The release package uses no third-party runtime packages. Its project lock does not pin the
separate development tools. Pyright may require Node. Docker builds and online audit
commands have their own requirements and may contact external services.

## Verification scope

The reference host ran the standard-library programs on Linux with CPython 3.13.5.
The Pydantic examples ran on CPython 3.12.16 with Pydantic 2.13.4 and pydantic-settings 2.15.0.
The wheel was built with uv 0.13.15, then installed offline into clean Python 3.13 environments.
Both uv and pip accepted the hash pin. Six installed-package smoke tests passed.
The pytest suite, Ruff, pre-commit, mypy, Pyright, Docker build and live vulnerability scan
were not executed. The standard-library smoke tests cover the core behavior independently.
