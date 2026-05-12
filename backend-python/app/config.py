from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv


load_dotenv()


BASE_DIR = Path(__file__).resolve().parent.parent


def _resolve_path(path_value: str, default_path: Path) -> Path:
    if not path_value:
        return default_path
    path = Path(path_value)
    if path.is_absolute():
        return path
    return (BASE_DIR / path).resolve()


@dataclass(frozen=True)
class Settings:
    GROQ_API_KEY: str = os.getenv("GROQ_API_KEY", "")
    GROQ_MODEL: str = os.getenv("GROQ_MODEL", "llama-3.1-8b-instant")
    EMBEDDING_MODEL: str = os.getenv(
        "EMBEDDING_MODEL", "sentence-transformers/all-MiniLM-L6-v2"
    )
    VECTOR_DB_DIR: Path = _resolve_path(
        os.getenv("VECTOR_DB_DIR", "./data/chroma"),
        BASE_DIR / "data" / "chroma",
    )
    UPLOAD_DIR: Path = _resolve_path(
        os.getenv("UPLOAD_DIR", "./data/uploads"),
        BASE_DIR / "data" / "uploads",
    )
    RETRIEVAL_TOP_K: int = int(os.getenv("RETRIEVAL_TOP_K", "4"))
    FRONTEND_ORIGIN: str = os.getenv("FRONTEND_ORIGIN", "http://localhost:3000")


settings = Settings()


def ensure_data_dirs() -> None:
    settings.VECTOR_DB_DIR.mkdir(parents=True, exist_ok=True)
    settings.UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

