from __future__ import annotations

import re
from pathlib import Path
from uuid import uuid4

from fastapi import UploadFile
from langchain_text_splitters import RecursiveCharacterTextSplitter
from pypdf import PdfReader

from app.config import settings
from app.services.vector_store import store_resume_chunks


def _safe_file_name(name: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_.-]", "_", name)
    return cleaned or f"resume_{uuid4().hex}.pdf"


def save_upload_file(upload_file: UploadFile) -> Path:
    file_name = _safe_file_name(upload_file.filename or f"resume_{uuid4().hex}.pdf")
    file_path = settings.UPLOAD_DIR / file_name

    content = upload_file.file.read()
    file_path.write_bytes(content)
    return file_path


def extract_text_from_pdf(file_path: Path) -> str:
    reader = PdfReader(str(file_path))
    pages = [page.extract_text() or "" for page in reader.pages]
    return "\n".join(pages).strip()


def split_resume_text(text: str) -> list[str]:
    splitter = RecursiveCharacterTextSplitter(
        chunk_size=900,
        chunk_overlap=120,
    )
    chunks = splitter.split_text(text)
    return [chunk.strip() for chunk in chunks if chunk.strip()]


def ingest_resume_pdf(upload_file: UploadFile) -> tuple[str, int]:
    file_path = save_upload_file(upload_file)
    text = extract_text_from_pdf(file_path)

    if not text:
        raise ValueError("Could not extract text from the uploaded PDF.")

    chunks = split_resume_text(text)
    if not chunks:
        raise ValueError("No valid text chunks were created from the uploaded PDF.")

    stored_count = store_resume_chunks(chunks=chunks, file_name=file_path.name)
    return file_path.name, stored_count

