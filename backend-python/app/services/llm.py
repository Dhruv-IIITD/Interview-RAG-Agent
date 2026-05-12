from __future__ import annotations

from langchain_groq import ChatGroq

from app.config import settings


_llm: ChatGroq | None = None


def get_chat_model() -> ChatGroq:
    global _llm
    if not settings.GROQ_API_KEY:
        raise ValueError("GROQ_API_KEY is not set.")

    if _llm is None:
        _llm = ChatGroq(
            model=settings.GROQ_MODEL,
            api_key=settings.GROQ_API_KEY,
            temperature=0.2,
        )
    return _llm

