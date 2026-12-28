def read(key: str, /) -> object:
    data: dict[str, object] = {"accepted": 12, "rejected": "4", "flag": True}
    return data.get(key)
