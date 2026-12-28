import asyncio
import random
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from math import isfinite

from .telemetry import emit


class Temporary(Exception):
    """Only explicitly classified, safe-to-retry failures cross this boundary."""


class CircuitOpen(Exception):
    """Fail fast until the next permitted recovery probe."""


@dataclass(frozen=True, slots=True)
class Policy:
    attempts: int = 3
    threshold: int = 5
    cooldown: float = 2.0
    base: float = 0.05
    cap: float = 1.0
    timeout: float = 3.0

    def __post_init__(self) -> None:
        if not 1 <= self.attempts <= 20 or self.threshold < 1:
            raise ValueError("invalid attempts or failure threshold")
        durations = (self.cooldown, self.base, self.cap, self.timeout)
        if any(not isfinite(x) or x <= 0 for x in durations) or self.base > self.cap:
            raise ValueError("invalid timing policy")


class Breaker:
    """Single event-loop ownership. All transitions are synchronous."""

    def __init__(self, policy: Policy, clock: Callable[[], float] = time.monotonic):
        self.policy = policy
        self.clock = clock
        self.state = "closed"
        self.generation = 0
        self.failures = 0
        self.until = 0.0

    def admit(self) -> int:
        if self.state == "open" and self.clock() >= self.until:
            self.state = "half-open"
            emit("breaker.probe")
        elif self.state != "closed":
            raise CircuitOpen
        return self.generation

    def finish(self, ticket: int, success: bool) -> None:
        if ticket != self.generation:
            return  # an older call cannot undo a newer transition
        if success:
            self.failures = 0
            if self.state == "half-open":
                self.generation += 1
                self.state = "closed"
                emit("breaker.recovered")
            return
        self.failures += 1
        if self.state == "half-open" or self.failures >= self.policy.threshold:
            self.generation += 1
            self.state = "open"
            self.until = self.clock() + self.policy.cooldown
            emit("breaker.open", warning=True, failures=self.failures)

    def abandon(self, ticket: int) -> None:
        if ticket == self.generation and self.state == "half-open":
            self.finish(ticket, False)


class Delivery:
    def __init__(
        self,
        concurrency: int,
        policy: Policy,
        *,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
        jitter: Callable[[float, float], float] = random.uniform,
    ):
        if concurrency < 1:
            raise ValueError("concurrency must be positive")
        self.slots = asyncio.BoundedSemaphore(concurrency)
        self.policy = policy
        self.breaker = Breaker(policy)
        self.sleep = sleep
        self.jitter = jitter
        self.retries = 0

    async def send(self, operation: Callable[[], Awaitable[str]]) -> str:
        p = self.policy
        for attempt in range(p.attempts):
            async with self.slots:
                ticket = self.breaker.admit()
                try:
                    async with asyncio.timeout(p.timeout):
                        result = await operation()
                except (Temporary, TimeoutError) as failure:
                    self.breaker.finish(ticket, False)
                    if attempt + 1 == p.attempts:
                        raise Temporary("attempts exhausted") from failure
                except BaseException:
                    self.breaker.abandon(ticket)
                    raise
                else:
                    self.breaker.finish(ticket, True)
                    return result
            # No connection permit is held while backing off.
            if self.breaker.state == "open":
                raise CircuitOpen
            delay = self.jitter(0.0, min(p.cap, p.base * 2**attempt))
            self.retries += 1
            emit("delivery.retry", attempt=attempt + 1, delay=delay)
            await self.sleep(delay)
        raise AssertionError("empty attempt policy")
