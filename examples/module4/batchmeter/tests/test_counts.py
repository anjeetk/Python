import asyncio
import subprocess
import sys
from pathlib import Path

import pytest

from batchmeter import total


@pytest.mark.parametrize(
    ("values", "expected"),
    [([], 0), ([3, 5, 8], 16), ([0], 0)],
    ids=["empty", "batch", "zero"],
)
def test_total(values: list[int], expected: int) -> None:
    assert total(iter(values)) == expected


@pytest.mark.parametrize("bad", [[-1], [True]], ids=["negative", "boolean"])
def test_invalid(bad: list[int]) -> None:
    with pytest.raises(ValueError, match="nonnegative"):
        total(bad)


def test_limit() -> None:
    with pytest.raises(ValueError, match="too large"):
        total(range(3), limit=2)


@pytest.mark.asyncio
async def test_queue(counts: asyncio.Queue[int]) -> None:
    values: list[int] = []
    async with asyncio.timeout(2):
        for _ in range(3):
            values.append(await counts.get())
            counts.task_done()
        await counts.join()
    assert total(values) == 16


@pytest.mark.integration
def test_command(counter_file: Path) -> None:
    args = counter_file.read_text(encoding="utf-8").split()
    result = subprocess.run(
        [sys.executable, "-I", "-m", "batchmeter.cli", *args],
        capture_output=True,
        text=True,
        cwd=counter_file.parent,
        timeout=5,
        check=True,
    )
    assert result.stdout.strip() == "16"
