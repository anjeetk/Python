import asyncio
import sqlite3
from contextlib import closing
from pathlib import Path
from typing import Protocol

from .model import Event, Record
from .resilience import Temporary

SCHEMA = """
CREATE TABLE IF NOT EXISTS events (
    event_id TEXT PRIMARY KEY, body TEXT NOT NULL, energy INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS outcomes (
    record_key TEXT PRIMARY KEY, event_id TEXT REFERENCES events(event_id),
    reason TEXT, payload BLOB,
    CHECK ((event_id IS NOT NULL AND reason IS NULL AND payload IS NULL)
        OR (event_id IS NULL AND reason IS NOT NULL AND payload IS NOT NULL))
);
CREATE VIEW IF NOT EXISTS dlq AS
    SELECT record_key, reason, payload FROM outcomes WHERE reason IS NOT NULL;
"""


class Store(Protocol):
    async def write(self, record: Record, event: Event, score: int) -> str: ...
    async def reject(self, record: Record, reason: str) -> str: ...


class SQLiteStore:
    """One transaction per outcome. Each connection lives in its calling thread."""

    def __init__(self, path: Path):
        self.path = path

    def connect(self) -> sqlite3.Connection:
        db = sqlite3.connect(self.path, timeout=1.0, isolation_level=None)
        db.execute("PRAGMA foreign_keys=ON")
        db.execute("PRAGMA synchronous=FULL")
        return db

    def initialize(self) -> None:
        with closing(self.connect()) as db:
            db.execute("PRAGMA journal_mode=WAL")
            db.executescript(SCHEMA)

    async def write(self, record: Record, event: Event, score: int) -> str:
        try:
            return await asyncio.to_thread(self._commit, record, event, score, None)
        except sqlite3.OperationalError as exc:
            code = getattr(exc, "sqlite_errorcode", 0) & 255
            if code in (sqlite3.SQLITE_BUSY, sqlite3.SQLITE_LOCKED):
                raise Temporary("database contention") from exc
            raise

    async def reject(self, record: Record, reason: str) -> str:
        # The DLQ bypasses the breaker. Its own failure must stop the run.
        return await asyncio.to_thread(self._commit, record, None, 0, reason)

    def _commit(self, record: Record, event: Event | None, score: int, reason: str | None) -> str:
        with closing(self.connect()) as db, db:
            db.execute("BEGIN IMMEDIATE")
            previous = db.execute(
                "SELECT event_id FROM outcomes WHERE record_key=?", (record.key,)
            ).fetchone()
            if previous is not None and previous[0] is not None:
                return "duplicate"
            if event is not None:
                body = event.model_dump_json()
                found = db.execute(
                    "SELECT body FROM events WHERE event_id=?", (event.event_id,)
                ).fetchone()
                if found is None:
                    db.execute("INSERT INTO events VALUES (?, ?, ?)", (event.event_id, body, score))
                if found is None or found[0] == body:
                    db.execute(
                        """INSERT INTO outcomes VALUES (?, ?, NULL, NULL)
                           ON CONFLICT(record_key) DO UPDATE SET
                           event_id=excluded.event_id, reason=NULL, payload=NULL""",
                        (record.key, event.event_id),
                    )
                    return "stored" if found is None else "duplicate"
                reason = "conflicting_id"
            if reason is None:
                raise ValueError("missing rejection reason")
            db.execute(
                """INSERT INTO outcomes VALUES (?, NULL, ?, ?)
                   ON CONFLICT(record_key) DO UPDATE SET reason=excluded.reason,
                   payload=excluded.payload""",
                (record.key, reason, record.raw),
            )
            return reason
