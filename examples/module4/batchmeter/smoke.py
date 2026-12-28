"""Exercise the installed distribution with only the standard library."""
import asyncio
import importlib.metadata
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from batchmeter import total


class InstalledContract(unittest.TestCase):
    def test_total(self) -> None:
        self.assertEqual(total(iter([3, 5, 8])), 16)
        self.assertEqual(total([]), 0)
        self.assertEqual(total([0]), 0)

    def test_bad_data(self) -> None:
        for bad in (True, -1):
            with self.subTest(value=bad), self.assertRaises(ValueError):
                total([bad])

    def test_size(self) -> None:
        self.assertEqual(total([5, 6], limit=2), 11)
        with self.assertRaises(ValueError):
            total(range(3), limit=2)
        with self.assertRaises(ValueError):
            total([], limit=0)

    def test_package(self) -> None:
        dist = importlib.metadata.distribution("batchmeter")
        self.assertTrue(dist.locate_file("batchmeter/py.typed").is_file())
        scripts = {ep.name: ep.value for ep in dist.entry_points}
        self.assertEqual(scripts["batchmeter"], "batchmeter.cli:main")

    def test_command(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            for args, status in [(["3", "5", "8"], 0), (["-1"], 2), ([], 2)]:
                result = subprocess.run(
                    [sys.executable, "-I", "-m", "batchmeter.cli", *args],
                    timeout=5,
                    capture_output=True,
                    text=True,
                    cwd=directory,
                )
                self.assertEqual(result.returncode, status)
                if status == 0:
                    self.assertEqual(result.stdout.strip(), "16")
                else:
                    self.assertIn("error", result.stderr)


class QueueContract(unittest.IsolatedAsyncioTestCase):
    async def test_consumption(self) -> None:
        queue: asyncio.Queue[int] = asyncio.Queue(maxsize=3)
        for value in (3, 5, 8):
            queue.put_nowait(value)
        values: list[int] = []
        try:
            async with asyncio.timeout(2):
                for _ in range(3):
                    values.append(await queue.get())
                    queue.task_done()
                await queue.join()
        finally:
            queue.shutdown(immediate=True)
        self.assertEqual(total(values), 16)


if __name__ == "__main__":
    unittest.main()
