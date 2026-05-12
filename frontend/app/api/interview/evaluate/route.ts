import { createServerClient } from '@/lib/langgraph-server';
import { NextResponse } from 'next/server';

type InterviewQuestion = {
  question: string;
  category: string;
  difficulty: 'easy' | 'medium' | 'hard';
  expectedAnswerPoints: string[];
};

type EvaluateAnswerRequestBody = {
  currentQuestion?: InterviewQuestion;
  userAnswer?: string;
};

export async function POST(req: Request) {
  try {
    const { currentQuestion, userAnswer } =
      (await req.json()) as EvaluateAnswerRequestBody;

    if (!currentQuestion?.question) {
      return NextResponse.json(
        { error: 'Current question is required.' },
        { status: 400 },
      );
    }

    if (!userAnswer || !userAnswer.trim()) {
      return NextResponse.json(
        { error: 'User answer is required.' },
        { status: 400 },
      );
    }

    const assistantId =
      process.env.LANGGRAPH_ANSWER_EVALUATION_ASSISTANT_ID ||
      'answer_evaluation_graph';
    const serverClient = createServerClient();
    const thread = await serverClient.createThread({
      feature: 'mock-interview-evaluation',
    });

    await serverClient.client.runs.wait(thread.thread_id, assistantId, {
      input: {
        currentQuestion,
        userAnswer: userAnswer.trim(),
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
      throw new Error('Answer evaluation was not generated.');
    }

    return NextResponse.json(result);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to evaluate answer.';
    const status = message.includes('required') ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}

