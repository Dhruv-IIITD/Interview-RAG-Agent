from __future__ import annotations

from typing import List

from langchain_core.documents import Document
from langchain_huggingface import HuggingFaceEmbeddings
from langchain_chroma import Chroma

from app.config import settings


_embeddings: HuggingFaceEmbeddings | None = None
_vector_store: Chroma | None = None


def get_embeddings() -> HuggingFaceEmbeddings:
    global _embeddings
    if _embeddings is None:
        _embeddings = HuggingFaceEmbeddings(
            model_name=settings.EMBEDDING_MODEL,
        )
    return _embeddings


def get_vector_store() -> Chroma:
    global _vector_store
    if _vector_store is None:
        _vector_store = Chroma(
            collection_name="hireprep_resume_chunks",
            embedding_function=get_embeddings(),
            persist_directory=str(settings.VECTOR_DB_DIR),
        )
    return _vector_store


def store_resume_chunks(chunks: List[str], file_name: str) -> int:
    if not chunks:
        return 0

    docs = [
        Document(
            page_content=chunk,
            metadata={
                "documentType": "resume",
                "fileName": file_name,
                "chunkIndex": idx,
            },
        )
        for idx, chunk in enumerate(chunks)
    ]

    vector_store = get_vector_store()
    vector_store.add_documents(docs)

    # Persist where supported.
    if hasattr(vector_store, "persist"):
        vector_store.persist()

    return len(docs)


def retrieve_resume_chunks(query: str, top_k: int) -> List[Document]:
    vector_store = get_vector_store()
    return vector_store.similarity_search(
        query,
        k=top_k,
        filter={"documentType": "resume"},
    )

