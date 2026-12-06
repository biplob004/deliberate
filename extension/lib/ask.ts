import { estimateTokens, INPUT_BUDGET, splitByTokens } from './budget';
import { scheduler } from './classifier';
import { companion, CompanionError } from './companion';
import { AiError, ollamaFor } from './ollama';
import { answerSystem, DEFAULT_QUESTION, NOTES_SYSTEM, videoHeader } from './prompts';
import { Priority } from './scheduler';
import * as settings from './settings';

export interface AskRequest {
  videoId: string;
  question: string;
}

export type AskEvent =
  | { type: 'progress'; msg: string }
  | { type: 'source'; source: string; title: string }
  | { type: 'done'; answer: string; source: string }
  | { type: 'error'; code: string; msg: string };

let activeAsks = 0;

/**
 * Answers a question about a video: transcript from the companion, then the
 * answer from Ollama through the shared queue. Card sorting pauses meanwhile
 * so the answer isn't stuck behind it.
 */
export async function ask(req: AskRequest, emit: (e: AskEvent) => void, signal: AbortSignal): Promise<void> {
  if (activeAsks++ === 0) scheduler.pause(Priority.visible);
  try {
    const [ollamaUrl, model] = await Promise.all([settings.ollamaUrl.getValue(), settings.model.getValue()]);
    const tr = await companion.transcript(req.videoId, { ollamaUrl, model }, (msg) => emit({ type: 'progress', msg }), signal);
    emit({ type: 'source', source: tr.source, title: tr.title });

    const ollama = await ollamaFor(ollamaUrl);
    const question = req.question.trim() || DEFAULT_QUESTION;
    const header = videoHeader(tr);
    const budget = INPUT_BUDGET - estimateTokens(header + question);
    let text = tr.text;
    let source = 'transcript';

    // Condense until it fits; long videos may need two rounds.
    for (let round = 0; round < 4 && estimateTokens(text) > budget; round++) {
      const pieces = splitByTokens(text, budget);
      const notes: string[] = [];
      for (const [i, piece] of pieces.entries()) {
        emit({ type: 'progress', msg: `Reading the video, part ${i + 1}/${pieces.length}…` });
        notes.push(
          await scheduler.run(`ask:${req.videoId}:${Date.now()}:${round}:${i}`, Priority.ask, () =>
            ollama.chat({
              model,
              system: NOTES_SYSTEM,
              user: `${header}\nQuestion: ${question}\n\n${cap(source)} part ${i + 1}/${pieces.length}:\n${piece}`,
              maxTokens: 350,
              signal,
            }),
          ),
        );
      }
      text = notes.join('\n\n');
      source = 'notes taken from the transcript';
    }

    emit({ type: 'progress', msg: 'Thinking…' });
    const answer = await scheduler.run(`ask:${req.videoId}:${Date.now()}:answer`, Priority.ask, () =>
      ollama.chat({
        model,
        system: answerSystem(source),
        user: `${header}\n\n${cap(source)}:\n${text}\n\nQuestion: ${question}`,
        maxTokens: 700,
        temperature: 0.3,
        signal,
      }),
    );
    emit({ type: 'done', answer: answer.trim(), source: tr.source });
  } catch (e) {
    if (signal.aborted) return;
    const code = e instanceof CompanionError || e instanceof AiError ? e.code : 'INTERNAL';
    emit({ type: 'error', code, msg: (e as Error).message });
  } finally {
    if (--activeAsks === 0) scheduler.resume();
  }
}

const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
