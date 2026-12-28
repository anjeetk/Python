import asyncio
import unittest

from pulseflow.resilience import Delivery, Policy, Temporary


class Limits(unittest.IsolatedAsyncioTestCase):
    async def test_timeout(self) -> None:
        middleware = Delivery(1, Policy(attempts=1, timeout=0.02))

        async def blocked() -> str:
            await asyncio.Event().wait()
            raise AssertionError

        with self.assertRaises(Temporary):
            await middleware.send(blocked)
        self.assertFalse(middleware.slots.locked())

    async def test_concurrency(self) -> None:
        middleware = Delivery(2, Policy())
        entered, release = asyncio.Event(), asyncio.Event()
        active = peak = 0

        async def probe() -> str:
            nonlocal active, peak
            active += 1
            peak = max(active, peak)
            if active == 2:
                entered.set()
            try:
                await release.wait()
                return "stored"
            finally:
                active -= 1

        async with asyncio.timeout(3), asyncio.TaskGroup() as group:
            tasks = [group.create_task(middleware.send(probe)) for _ in range(20)]
            await entered.wait()
            release.set()
        self.assertEqual(peak, 2)
        self.assertEqual(active, 0)
        self.assertTrue(all(task.result() == "stored" for task in tasks))

    async def test_invalid_policy(self) -> None:
        for duration in (0.0, float("inf"), float("nan")):
            with self.assertRaises(ValueError):
                Policy(timeout=duration)
