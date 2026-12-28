from threading import Event, Thread
import faulthandler
import tempfile

ready, release = Event(), Event()

def await_release() -> None:
    ready.set()
    release.wait(timeout=5)

thread = Thread(target=await_release, name="diagnostic-reader")
thread.start()
try:
    if not ready.wait(timeout=2):
        raise TimeoutError("worker failed to start")
    with tempfile.TemporaryFile(mode="w+b") as report:
        faulthandler.dump_traceback(file=report, all_threads=True)
        report.seek(0)
        print("worker visible", b"await_release" in report.read())
finally:
    release.set()
    thread.join(timeout=6)
assert not thread.is_alive()
