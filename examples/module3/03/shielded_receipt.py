import asyncio

async def wait_for_receipt(receipt: asyncio.Future[str],
                           started: asyncio.Event) -> str:
    started.set()
    return await asyncio.shield(receipt)

async def main() -> None:
    loop = asyncio.get_running_loop()
    receipt: asyncio.Future[str] = loop.create_future()
    started = asyncio.Event()
    waiter = asyncio.create_task(wait_for_receipt(receipt, started))
    await started.wait()
    waiter.cancel()
    try:
        await waiter
    except asyncio.CancelledError:
        assert not receipt.cancelled()
    receipt.set_result("committed")
    print(await receipt)

asyncio.run(main())
