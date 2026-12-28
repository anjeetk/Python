import json
import logging
from contextvars import ContextVar
from datetime import UTC, datetime

trace_id = ContextVar[str]("trace_id", default="-")
logger = logging.getLogger("pulseflow")


def configure(verbose: bool) -> None:
    handler = logging.StreamHandler()
    handler.setFormatter(logging.Formatter("%(message)s"))
    logger.handlers[:] = [handler]
    logger.propagate = False
    logger.setLevel(logging.INFO if verbose else logging.WARNING)


def emit(event: str, *, warning: bool = False, **fields: str | float) -> None:
    level = logging.WARNING if warning else logging.INFO
    if logger.isEnabledFor(level):
        row = {
            "time": datetime.now(UTC).isoformat(),
            "level": logging.getLevelName(level),
            "trace_id": trace_id.get(),
            "event": event,
            **fields,
        }
        logger.log(level, json.dumps(row, separators=(",", ":"), allow_nan=False))
