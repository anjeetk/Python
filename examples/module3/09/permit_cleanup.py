import asyncio

async def main() -> None:
    slots = asyncio.BoundedSemaphore(1)
    entered = asyncio.Event()

    async def worker() -> None:
        async with slots:
            entered.set()
            await asyncio.Event().wait()

    async with asyncio.timeout(3):
        async with asyncio.TaskGroup() as group:
            job = group.create_task(worker())
            await entered.wait()
            job.cancel()
        async with slots:
            print("permit recovered")

asyncio.run(main())
