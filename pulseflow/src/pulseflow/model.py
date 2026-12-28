import asyncio
import hashlib
from collections.abc import AsyncIterator
from dataclasses import dataclass
from pathlib import Path
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field

MAX_LINE = 65_536
Reading = Annotated[int, Field(ge=-1_000_000, le=1_000_000)]


class Event(BaseModel):
    model_config = ConfigDict(strict=True, frozen=True, extra="forbid")
    event_id: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,80}$")
    samples: tuple[Reading, ...] = Field(min_length=1, max_length=4096)


@dataclass(frozen=True, slots=True)
class Record:
    key: str
    raw: bytes


async def read_jsonl(path: Path, stop: asyncio.Event) -> AsyncIterator[Record]:
    """Require a regular immutable input file. Include newline in the byte limit."""
    if not path.is_file():
        raise ValueError("expected a regular input file")
    with path.open("rb") as stream:
        line = 0
        while not stop.is_set():
            raw = await asyncio.to_thread(stream.readline, MAX_LINE + 1)
            if not raw:
                return
            line += 1
            if len(raw) > MAX_LINE:
                raise ValueError(f"line {line} exceeds {MAX_LINE} bytes")
            fingerprint = hashlib.sha256(raw).hexdigest()
            yield Record(f"{fingerprint}:{line}", raw)


def energy(samples: tuple[int, ...]) -> int:
    """The schema bounds the result below SQLite's signed 64-bit maximum."""
    return sum(value * value for value in samples)
