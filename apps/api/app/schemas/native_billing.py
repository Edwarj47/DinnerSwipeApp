from typing import Literal

from pydantic import Field, model_validator

from app.schemas.common import ApiModel


class NativeVerificationIn(ApiModel):
    provider: Literal["apple", "google"]
    reference: str = Field(min_length=1, max_length=4096, pattern=r"^[A-Za-z0-9._~+:/=-]+$")
    environment: Literal["Production", "Sandbox"] | None = None

    @model_validator(mode="after")
    def apple_environment_only(self) -> "NativeVerificationIn":
        if self.provider != "apple" and self.environment is not None:
            raise ValueError("Only Apple accepts an environment routing hint")
        return self


class AppleNotificationIn(ApiModel):
    signedPayload: str = Field(min_length=20, max_length=65536)
