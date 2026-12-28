#!/bin/sh
set -eu
uv lock --check
ruff check src tests
ruff format --check src tests
mypy src
pyright
python -m pytest -q
