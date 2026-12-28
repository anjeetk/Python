import os
from typing import Self
from unittest.mock import patch

from pydantic import Field, SecretStr, ValidationError, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="BATCH_", env_file=None, frozen=True, hide_input_in_errors=True
    )
    workers: int = Field(ge=1, le=128)
    connections: int = Field(ge=1, le=128)
    timeout_s: float = Field(default=3.0, gt=0, le=30)
    token: SecretStr = Field(min_length=1)

    @model_validator(mode="after")
    def validate_capacity(self) -> Self:
        if self.workers > self.connections:
            raise ValueError("worker count exceeds connection budget")
        if not self.token.get_secret_value().strip():
            raise ValueError("blank credential")
        return self

def load() -> Settings:
    try:
        return Settings()
    except ValidationError as exc:
        failures = [(item["loc"], item["type"])
                    for item in exc.errors(include_input=False, include_context=False)]
        raise RuntimeError(f"invalid startup settings: {failures}") from None

if __name__ == "__main__":
    values = {"BATCH_WORKERS": "3", "BATCH_CONNECTIONS": "4",
              "BATCH_TOKEN": "test-only-value"}
    with patch.dict(os.environ, values, clear=True):
        config = load()
        assert config.workers == 3
        print(config.model_dump(include={"workers", "connections", "timeout_s"}))
        os.environ["BATCH_WORKERS"] = "8"
        try:
            load()
        except RuntimeError as error:
            assert "test-only-value" not in str(error)
            print(error)
        else:
            raise AssertionError("invalid capacity accepted")
