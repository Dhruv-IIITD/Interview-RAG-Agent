import { createServerClient } from '@/lib/langgraph-server';
import { NextResponse } from 'next/server';

type ResumeMatchReport = {
  matchScore: number;
  matchedSkills: string[];
  missingSkills: string[];
  strongProjects: string[];
  weakAreas: string[];
  suggestedInterviewTopics: string[];
};

type GenerateQuestionRequestBody = {
  jobDescription?: string;
  interviewMode?: string;
  matchReport?: ResumeMatchReport;
  previousQuestions?: string[];
};

export async function POST(req: Request) {
  try {
    const { jobDescription, interviewMode, matchReport, previousQuestions } =
      (await req.json()) as GenerateQuestionRequestBody;

    if (!jobDescription || !jobDescription.trim()) {
      return NextResponse.json(
        { error: 'Job description is required.' },
        { status: 400 },
      );
    }

    if (!matchReport) {
      return NextResponse.json(
        { error: 'Match report is required. Analyze Resume + JD first.' },
        { status: 400 },
      );
    }

    const assistantId =
      process.env.LANGGRAPH_INTERVIEW_QUESTION_ASSISTANT_ID ||
      'interview_question_graph';
    const serverClient = createServerClient();
    const thread = await serverClient.createThread({
      feature: 'mock-interview-question',
    });

    await serverClient.client.runs.wait(thread.thread_id, assistantId, {
      input: {
        jobDescription: jobDescription.trim(),
        interviewMode: interviewMode || 'Mixed',
        matchReport,
        previousQuestions: previousQuestions || [],
      },
      config: {
        configurable: {
          retrieverProvider: 'memory',
        },
      },
    });

    const state = await serverClient.getThreadState<{
      result?: Record<string, unknown>;
    }>(thread.thread_id);

    const result = state.values?.result;
    if (!result) {
      throw new Error('Interview question was not generated.');
    }

    return NextResponse.json(result);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to generate question.';
    const status = message.includes('required') ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}

