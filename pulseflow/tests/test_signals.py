import asyncio
import json
import os
import signal
import sqlite3
import sys
import tempfile
import unittest
from contextlib import closing
from pathlib import Path


@unittest.skipUnless(os.name == "posix", "requires POSIX signal delivery")
class ShutdownTests(unittest.IsolatedAsyncioTestCase):
    async def exercise(self, sig: signal.Signals) -> None:
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "input.jsonl"
            database = Path(directory) / "test.db"
            source.write_bytes(b'{"event_id":"sensor","samples":[3,4]}\n' * 20000)
            process = await asyncio.create_subprocess_exec(
                sys.executable, "-m", "pulseflow.cli", str(source), "--db", str(database),
                "--capacity", "4", "--verbose", stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            try:
                async with asyncio.timeout(15):
                    assert process.stderr is not None
                    while True:
                        line = await process.stderr.readline()
                        if not line:
                            self.fail("no committed record before process exit")
                        if json.loads(line)["event"] == "record.outcome":
                            break
                    process.send_signal(sig)
                    output, _ = await process.communicate()
                self.assertEqual(process.returncode, 130)
                summary = json.loads(output)
                self.assertTrue(summary["stopped"])
                self.assertLess(summary["admitted"], 20000)
                with closing(sqlite3.connect(database)) as db:
                    count = db.execute("SELECT count(*) FROM outcomes").fetchone()[0]
                    self.assertGreater(count, 0)
                    self.assertEqual(count, summary["admitted"])
            finally:
                if process.returncode is None:
                    process.kill()
                    await process.wait()

    async def test_sigterm(self) -> None:
        await self.exercise(signal.SIGTERM)

    async def test_sigint(self) -> None:
        await self.exercise(signal.SIGINT)
