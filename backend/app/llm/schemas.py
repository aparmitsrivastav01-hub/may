from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=8000)

    @field_validator("content")
    @classmethod
    def content_must_not_be_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Message content cannot be blank")
        return value.strip()


class AssistantRequest(BaseModel):
    messages: list[ChatMessage] = Field(min_length=1, max_length=16)

    @model_validator(mode="after")
    def last_message_must_be_user(self) -> "AssistantRequest":
        if self.messages[-1].role != "user":
            raise ValueError("The final conversation message must be from the user")
        return self
