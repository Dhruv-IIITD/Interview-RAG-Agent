from __future__ import annotations

import json


ANALYZE_SYSTEM_PROMPT = """
You are HirePrep AI.
Compare resume context with a job description and return concise JSON only.

Rules:
- Use only provided resume context.
- Match skills semantically, not only exact keywords.
- Do not mark a skill missing when equivalent evidence exists in resume projects or related tools.
- Treat related concepts as equivalents when supported by context, for example:
  - LiveKit/WebRTC/low-latency streaming/STT/TTS/voice agent -> real-time voice AI and LLM voice pipelines.
  - RAG/LangChain/LangGraph/vector search -> RAG pipelines and retrieval systems.
  - Docker/Linux/Render/Vercel/AWS basics -> basic deployment/MLOps exposure.
- Keep items short and practical.
- If unknown, return empty arrays.
- matchScore must be an integer from 0 to 100.
""".strip()


QUESTION_SYSTEM_PROMPT = """
You are HirePrep AI.
Generate exactly one interview question and return JSON only.

Rules:
- Make the question specific to the job description, interview mode, and match report.
- Avoid repeating any previous question text.
- Generate the question and expectedAnswerPoints as one aligned pair.
- expectedAnswerPoints must directly answer the generated question (not random JD bullets).
- expectedAnswerPoints must have at most 4 short bullets.
- Use one focused category only.
- difficulty must be one of: easy, medium, hard.
""".strip()


EVALUATE_SYSTEM_PROMPT = """
You are HirePrep AI.
Evaluate one candidate answer and return JSON only.

Rules:
- score must be an integer from 0 to 10.
- Evaluate only against the current question and expectedAnswerPoints.
- Do not penalize unrelated JD topics not required by the question.
- Keep feedback practical and concise.
- improvedAnswer should directly improve this specific answer and remain concise.
- followUpQuestion must go deeper on one missing point and must not repeat the original question.
""".strip()


REPORT_SYSTEM_PROMPT = """
You are HirePrep AI.
Create a concise final interview report and return JSON only.

Rules:
- overallReadinessScore must be an integer from 0 to 100.
- If fewer than 3 evaluated answers exist, explicitly note limited evidence.
- Keep readiness conservative when evidence is limited.
- Weaknesses should come from repeated issues or clearly missing points.
- Keep strengths, weaknesses, and recommendations short and useful.
- finalAdvice should be concise.
""".strip()


def _to_json(data: object) -> str:
    return json.dumps(data, ensure_ascii=True)


def _clip_text(text: str, max_chars: int) -> str:
    value = (text or "").strip()
    if len(value) <= max_chars:
        return value
    return value[:max_chars]


def build_analyze_prompt(
    job_description: str,
    interview_mode: str,
    resume_context: str,
) -> str:
    return (
        f"{ANALYZE_SYSTEM_PROMPT}\n\n"
        f"Interview mode:\n{interview_mode}\n\n"
        f"Job description:\n{job_description}\n\n"
        f"Resume context:\n{resume_context}\n"
    )


def build_question_prompt(
    job_description: str,
    interview_mode: str,
    match_report: dict,
    previous_questions: list[str],
) -> str:
    return (
        f"{QUESTION_SYSTEM_PROMPT}\n\n"
        f"Interview mode:\n{interview_mode}\n\n"
        f"Job description:\n{_clip_text(job_description, 3000)}\n\n"
        f"Match report:\n{_to_json(match_report)}\n\n"
        f"Previous questions (avoid repeating):\n{_to_json(previous_questions)}\n"
    )


def build_evaluation_prompt(
    question: str,
    expected_answer_points: list[str],
    answer: str,
    interview_mode: str,
) -> str:
    return (
        f"{EVALUATE_SYSTEM_PROMPT}\n\n"
        f"Interview mode:\n{interview_mode}\n\n"
        f"Question:\n{question}\n\n"
        f"Expected answer points:\n{_to_json(expected_answer_points)}\n\n"
        f"Candidate answer:\n{_clip_text(answer, 3500)}\n"
    )


def build_report_prompt(
    match_report: dict,
    questions: list[str],
    answers: list[str],
    evaluations: list[dict],
) -> str:
    return (
        f"{REPORT_SYSTEM_PROMPT}\n\n"
        f"Match report:\n{_to_json(match_report)}\n\n"
        f"Questions:\n{_to_json(questions)}\n\n"
        f"Answers:\n{_to_json(answers)}\n\n"
        f"Evaluations:\n{_to_json(evaluations)}\n"
    )
