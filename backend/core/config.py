from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    database_url: str
    chromadb_url: str = "http://chromadb:8000"
    telegram_bot_token: str = ""
    secret_key: str
    tavily_api_key: str = ""
    next_public_api_url: str = "http://localhost:8000"

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )


@lru_cache
def get_settings() -> Settings:
    return Settings()
