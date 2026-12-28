import asyncio

async def main() -> None:
    claimed: set[str] = set()
    gate = asyncio.Lock()

    async def claim(key: str) -> bool:
        async with gate:
            if key in claimed:
                return False
            claimed.add(key)
        await asyncio.sleep(0)  # downstream processing
        return True

    results = await asyncio.gather(*(claim("order-1") for _ in range(50)))
    assert sum(results) == 1
    print("unique claims", len(claimed))

asyncio.run(main())
