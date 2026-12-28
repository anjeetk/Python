from collections.abc import Callable
from unittest.mock import call, patch
import sys

class ReceiptStore:
    def __init__(self) -> None:
        self.rows: dict[str, bytes] = {}

    def send(self, key: str, payload: bytes) -> str:
        existing = self.rows.setdefault(key, payload)
        if existing != payload:
            raise ValueError("conflicting replay")
        return key

store = ReceiptStore()
send = store.send

def submit(key: str, payload: bytes) -> str:
    try:
        return send(key, payload)
    except TimeoutError:
        return send(key, payload)

def ambiguous(real: Callable[[str, bytes], str]) -> Callable[[str, bytes], str]:
    first = True

    def invoke(key: str, payload: bytes) -> str:
        nonlocal first
        receipt = real(key, payload)
        if first:
            first = False
            raise TimeoutError("acknowledgement lost")
        return receipt

    return invoke

if __name__ == "__main__":
    fake = ReceiptStore()
    with patch.object(sys.modules[__name__], "send", autospec=True) as spy:
        spy.side_effect = ambiguous(fake.send)
        assert submit("order-4", b"paid") == "order-4"
        assert spy.call_args_list == [call("order-4", b"paid")] * 2
        assert fake.rows == {"order-4": b"paid"}
        try:
            submit("order-4", b"cancelled")
        except ValueError:
            assert spy.call_count == 3
        else:
            raise AssertionError("conflict was ignored")
    print("one write, one replay, one rejected conflict")
