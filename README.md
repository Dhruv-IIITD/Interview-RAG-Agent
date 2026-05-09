# HirePrep AI

HirePrep AI is a Resume + Job Description Interview Prep Assistant.

It helps you:
- Upload a resume PDF
- Paste a job description
- Get a resume-job match report
- Generate mock interview questions
- Evaluate answers
- Generate a final interview readiness report

## Features

- Resume upload and ingestion (PDF)
- Resume + JD analysis
- One-question-at-a-time mock interview flow
- Answer evaluation with practical feedback
- Final interview report
- Frontend connected to FastAPI backend APIs

## Architecture

Next.js frontend -> FastAPI backend -> LangChain/LangGraph -> Groq -> SentenceTransformers -> ChromaDB

## Free Local Setup

Prerequisites:
- Node.js 20+
- Yarn
- Python 3.10+

Install dependencies:

```bash
yarn install
cd backend-python
pip install -r requirements.txt
```

## Environment Variables

Frontend (`frontend/.env`):

```bash
NEXT_PUBLIC_FASTAPI_BACKEND_URL=http://localhost:8000
```

Backend (`backend-python/.env`):

```bash
GROQ_API_KEY=your_groq_api_key
GROQ_MODEL=llama-3.1-8b-instant
EMBEDDING_MODEL=sentence-transformers/all-MiniLM-L6-v2
VECTOR_DB_DIR=./data/chroma
UPLOAD_DIR=./data/uploads
RETRIEVAL_TOP_K=4
FRONTEND_ORIGIN=http://localhost:3000
```

## Run Backend

```bash
cd backend-python
python -m uvicorn app.main:app --reload --port 8000
```

## Run Frontend

Open a second terminal:

```bash
cd frontend
yarn dev
```

Frontend URL:
- http://localhost:3000

## Notes

- ChromaDB data is stored locally (default: `backend-python/data/chroma`).
- This project does not require OpenAI.
- This project does not require Supabase.

## Future Improvements

- Voice mock interview mode
- Auth and saved sessions
- PDF report export
- Deployment
- Chroma/Qdrant options
