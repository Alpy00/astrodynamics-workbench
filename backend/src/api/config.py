"""Environment-backed API configuration."""

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime settings loaded from environment variables without global mutation."""

    cors_origins: str = "http://localhost:3000"
    # On for the web version: limits, a queue and remembered answers (``api.public_service``).
    public_service: bool = False
    # Header in which the hosting service reports the address of the visitor.
    visitor_address_header: str = "x-real-ip"
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
