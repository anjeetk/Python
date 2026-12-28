import asyncio
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
import pytest_asyncio


@pytest.fixture
def counter_file(tmp_path: Path) -> Path:
    path = tmp_path / "counts.txt"
    path.write_text("3 5 8", encoding="utf-8")
    return path


@pytest_asyncio.fixture
async def counts() -> AsyncIterator[asyncio.Queue[int]]:
    queue: asyncio.Queue[int] = asyncio.Queue(maxsize=3)
    for value in (3, 5, 8):
        queue.put_nowait(value)
    try:
        yield queue
    finally:
        queue.shutdown(immediate=True)
