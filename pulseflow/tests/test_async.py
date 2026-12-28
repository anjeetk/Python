import asyncio
from pathlib import Path

import pytest

from pulseflow.engine import Config, Pipeline
from pulseflow.model import read_jsonl
from pulseflow.resilience import Delivery, Policy, Temporary
from pulseflow.storage import SQLiteStore


@pytest.mark.asyncio
@pytest.mark.parametrize("capacity", [1, 4, 32])
async def test_file_replay(tmp_path: Path, capacity: int) -> None:
    source = tmp_path / "events.jsonl"
    source.write_bytes(b'{"event_id":"p","samples":[5]}\n' * 10)
    store = SQLiteStore(tmp_path / "events.db")
    store.initialize()
    for expected in (1, 0):
        pipeline = Pipeline(store, Config(3, capacity, 2))
        stop = asyncio.Event()
        async with asyncio.timeout(5):
            result = await pipeline.run(read_jsonl(source, stop), stop)
        assert result.get("stored", 0) == expected
        assert result["duplicate"] == 10 - expected
        assert result["peak_queue"] <= capacity


@pytest.mark.asyncio
async def test_real_deadline_releases_permit() -> None:
    sender = Delivery(1, Policy(attempts=1, timeout=0.02))

    async def stalled() -> str:
        await asyncio.Event().wait()
        raise AssertionError

    with pytest.raises(Temporary):
        await sender.send(stalled)
    assert not sender.slots.locked()
