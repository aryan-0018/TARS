"""Accept legacy plain company names and percent-encoded UTF-8 from the web client."""
from typing import Annotated
from urllib.parse import unquote

from fastapi import Header
from pydantic import AfterValidator


def decode_company(value: str | None) -> str | None:
    if value and value.startswith("utf8:"):
        return unquote(value[5:], errors="strict")
    return value


CompanyHeader = Annotated[str | None, Header(alias="x-company-name"), AfterValidator(decode_company)]
