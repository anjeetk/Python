import asyncio
from collections.abc import AsyncGenerator
from contextlib import aclosing
from inspect import getcoroutinestate

async def page(offset: int) -> tuple[int, ...]:
    await asyncio.sleep(0)
    return tuple(range(offset, offset + 4))

async def records(audit: list[str]) -> AsyncGenerator[int, None]:
    try:
        for start in range(0, 12, 4):
            audit.append(f"fetch:{start}")
            for item in await page(start):
                yield item
    finally:
        await asyncio.sleep(0)
        audit.append("closed")

async def main() -> None:
    request = page(0)
    print(getcoroutinestate(request))
    await request
    print(getcoroutinestate(request))
    audit: list[str] = []
    async with aclosing(records(audit)) as stream:
        async for item in stream:
            if item == 4:
                break
    assert audit == ["fetch:0", "fetch:4", "closed"]
    selected = [item async for item in records([]) if item % 4 == 0]
    assert selected == [0, 4, 8]
    print(audit, selected)

asyncio.run(main())
