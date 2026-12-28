import asyncio
from time import sleep

async def trial(offload: bool) -> float:
    loop = asyncio.get_running_loop()
    observed: asyncio.Future[float] = loop.create_future()
    due = loop.time() + 0.010

    def record() -> None:
        if not observed.done():
            observed.set_result(max(0.0, loop.time() - due))

    handle = loop.call_at(due, record)
    try:
        if offload:
            await asyncio.to_thread(sleep, 0.060)
        else:
            sleep(0.060)  # deliberate fault, isolated benchmark only
        return 1000 * await observed
    finally:
        handle.cancel()

async def main() -> None:
    await asyncio.to_thread(lambda: None)
    for offload in (False, True):
        samples = [await trial(offload) for _ in range(5)]
        print("offload", offload, "lag ms", [round(x, 2) for x in samples])

asyncio.run(main())
