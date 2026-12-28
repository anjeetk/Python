import os

import pytest


def selected_limit() -> int:
    return int(os.environ.get("BATCH_LIMIT", "100"))


def test_override(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("BATCH_LIMIT", raising=False)
    assert selected_limit() == 100
    with monkeypatch.context() as local:
        local.setenv("BATCH_LIMIT", "7")
        assert selected_limit() == 7
    assert selected_limit() == 100
