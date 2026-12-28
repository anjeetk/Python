import asyncio
from contextvars import ContextVar
from datetime import UTC, datetime
import io
import json
import logging

request_id = ContextVar[str]("request_id", default="-")

class ContextFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        record.request_id = request_id.get()
        return True

class EventJSON(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload = {
            "time": datetime.fromtimestamp(record.created, UTC).isoformat(),
            "level": record.levelname,
            "event": record.getMessage(),
            "request_id": getattr(record, "request_id", "-"),
            "count": getattr(record, "count", 0),
        }
        return json.dumps(payload, separators=(",", ":"), allow_nan=False)

async def process(log: logging.Logger, key: str, count: int) -> None:
    token = request_id.set(key)
    try:
        await asyncio.sleep(0)
        log.info("batch.accepted", extra={"count": count})
    finally:
        request_id.reset(token)

async def main() -> None:
    stream = io.StringIO()
    handler = logging.StreamHandler(stream)
    handler.addFilter(ContextFilter())
    handler.setFormatter(EventJSON())
    logger = logging.getLogger("batchmeter.events")
    logger.setLevel(logging.INFO)
    logger.propagate = False
    logger.addHandler(handler)
    try:
        async with asyncio.TaskGroup() as group:
            group.create_task(process(logger, "r-1", 8))
            group.create_task(process(logger, "r-2", 3))
    finally:
        logger.removeHandler(handler)
        handler.close()
    rows = [json.loads(line) for line in stream.getvalue().splitlines()]
    assert {r["request_id"]: r["count"] for r in rows} == {"r-1": 8, "r-2": 3}
    print(stream.getvalue(), end="")

if __name__ == "__main__":
    asyncio.run(main())
