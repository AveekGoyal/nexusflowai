from __future__ import annotations

from functools import lru_cache

from cryptography.fernet import Fernet, InvalidToken

from core.config import get_settings


@lru_cache
def _get_fernet() -> Fernet:
    return Fernet(get_settings().secret_key.encode())


def encrypt_value(value: str | None) -> str | None:
    if value is None or value == "":
        return value

    return _get_fernet().encrypt(value.encode("utf-8")).decode("utf-8")


def decrypt_value(value: str | None) -> str | None:
    if value is None or value == "":
        return value

    try:
        return _get_fernet().decrypt(value.encode("utf-8")).decode("utf-8")
    except InvalidToken as exc:
        raise ValueError("Unable to decrypt value with configured SECRET_KEY") from exc
