from legacy_feed import read

def checked_count(key: str) -> int:
    raw = read(key)
    if type(raw) is not int or raw < 0:
        raise ValueError(f"invalid count for {key}")
    return raw

if __name__ == "__main__":
    assert checked_count("accepted") == 12
    for name in ("rejected", "flag", "missing"):
        try:
            checked_count(name)
        except ValueError:
            print("rejected", name)
        else:
            raise AssertionError("invalid data passed")
