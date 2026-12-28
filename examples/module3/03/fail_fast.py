import asyncio

class InvalidPartition(Exception):
    pass

async def consume(ready: asyncio.Event, released: asyncio.Event) -> None:
    try:
        ready.set()
        await asyncio.Event().wait()
    finally:
        released.set()

async def validate(ready: asyncio.Event) -> None:
    await ready.wait()
    raise InvalidPartition("missing offset")

async def main() -> None:
    ready, released = asyncio.Event(), asyncio.Event()
    seen: list[str] = []
    async with asyncio.timeout(3):
        try:
            async with asyncio.TaskGroup() as group:
                group.create_task(consume(ready, released), name="consumer")
                group.create_task(validate(ready), name="validator")
        except* InvalidPartition as failures:
            seen.extend(str(exc) for exc in failures.exceptions)
    assert released.is_set() and seen == ["missing offset"]
    print(seen, "consumer released")

asyncio.run(main())
