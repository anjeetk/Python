from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError
from pydantic import field_validator, model_validator

class Envelope(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid", frozen=True)
    event_id: str = Field(max_length=64)

    @field_validator("event_id")
    @classmethod
    def canonical_id(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("blank event ID")
        return value

class Created(Envelope):
    kind: Literal["created"]
    count: int = Field(ge=0)

class Changed(Envelope):
    kind: Literal["changed"]
    previous: int = Field(ge=0)
    current: int = Field(ge=0)

    @model_validator(mode="after")
    def different(self) -> Self:
        if self.previous == self.current:
            raise ValueError("no state change")
        return self

Event = Annotated[Created | Changed, Field(discriminator="kind")]
adapter = TypeAdapter(Event)

def decode(data: bytes) -> Created | Changed:
    if len(data) > 65_536:
        raise ValueError("payload too large")
    return adapter.validate_json(data, strict=True)

event = decode(b'{"kind":"created","event_id":" e7 ","count":3}')
assert event.event_id == "e7"
wire = adapter.dump_json(event)
assert decode(wire) == event
print(wire.decode())
for raw in (
    b'{"kind":"created","event_id":"e1","count":"3"}',
    b'{"kind":"changed","event_id":"e2","previous":2,"current":2}',
    b'{"kind":"removed","event_id":"e3"}',
):
    try:
        decode(raw)
    except ValidationError as failure:
        print(failure.errors(include_input=False)[0]["type"])
    else:
        raise AssertionError("bad record accepted")
