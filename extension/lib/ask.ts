import { estimateTokens, INPUT_BUDGET, splitByTokens, trimHistory, type Turn } from './budget';
import { scheduler } from './classifier';
import { companion, CompanionError } from './companion';
import { AiError, ollamaFor, toBase64 } from './ollama';
import { answerSystem, DEFAULT_QUESTION, NOTES_SYSTEM, videoHeader } from './prompts';
import { Priority } from './scheduler';
import * as settings from './settings';
import { speakableText, splitForSpeech } from './speech';
import { joinWav, parseWav } from './wav';

export interface AskRequest {
  videoId: string;
  question: string;
  output: 'text' | 'audio';
  /** Earlier questions and answers about this video, oldest first. */
  history: Turn[];
}

export type AskEvent =
  | { type: 'progress'; msg: string }
  | { type: 'source'; source: string; title: string }
  | { type: 'done'; answer: string; source: string; audio?: string /* base64 WAV */ }
  | { type: 'error'; code: string; msg: string };

let activeAsks = 0;

/**
 * Answers a question about a video: transcript from the companion, then the
 * answer (and optionally speech) from Ollama through the shared queue. Card
 * sorting pauses meanwhile so the answer isn't stuck behind it.
 */
export async function ask(req: AskRequest, emit: (e: AskEvent) => void, signal: AbortSignal): Promise<void> {
  if (activeAsks++ === 0) scheduler.pause(Priority.visible);
  const job = `ask:${req.videoId}:${Date.now()}`;
  try {
    const [ollamaUrl, model, voice] = await Promise.all([
      settings.ollamaUrl.getValue(),
      settings.model.getValue(),
      settings.voice.getValue(),
    ]);
    const tr = await companion.transcript(req.videoId, { ollamaUrl, model }, (msg) => emit({ type: 'progress', msg }), signal);
    emit({ type: 'source', source: tr.source, title: tr.title });

    const ollama = await ollamaFor(ollamaUrl);
    const question = req.question.trim() || DEFAULT_QUESTION;
    const history = trimHistory(req.history ?? []);
    // Follow-ups like "tell me more" only make sense with the previous question.
    const focus = history.turns.length ? `${history.turns.at(-1)!.q} → ${question}` : question;
    const header = videoHeader(tr);
    const budget = INPUT_BUDGET - estimateTokens(header + question) - history.tokens;
    let text = tr.text;
    let source = 'transcript';

    // Condense until it fits; long videos may need two rounds.
    for (let round = 0; round < 4 && estimateTokens(text) > budget; round++) {
      const pieces = splitByTokens(text, budget);
      const notes: string[] = [];
      for (const [i, piece] of pieces.entries()) {
        emit({ type: 'progress', msg: `Reading the video, part ${i + 1}/${pieces.length}…` });
        notes.push(
          await scheduler.run(`${job}:notes:${round}:${i}`, Priority.ask, () =>
            ollama.chat({
              model,
              system: NOTES_SYSTEM,
              user: `${header}\nQuestion: ${focus}\n\n${cap(source)} part ${i + 1}/${pieces.length}:\n${piece}`,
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
    // The video's text goes in the system message, so earlier turns can follow
    // as ordinary user/assistant messages.
    const answer = (
      await scheduler.run(`${job}:answer`, Priority.ask, () =>
        ollama.chat({
          model,
          system: `${answerSystem(source, req.output)}\n\n${header}\n\n${cap(source)}:\n${text}`,
          history: history.turns,
          user: question,
          maxTokens: 700,
          temperature: 0.3,
          signal,
        }),
      )
    ).trim();

    let audio: string | undefined;
    if (req.output === 'audio') {
      const pieces = splitForSpeech(speakableText(answer));
      const wavs = [];
      for (const [i, piece] of pieces.entries()) {
        emit({ type: 'progress', msg: pieces.length > 1 ? `Speaking ${i + 1}/${pieces.length}…` : 'Speaking…' });
        const buf = await scheduler.run(`${job}:speak:${i}`, Priority.ask, () => ollama.speech(model, piece, voice, signal));
        wavs.push(parseWav(buf));
      }
      if (wavs.length) audio = toBase64(joinWav(wavs).buffer);
    }
    emit({ type: 'done', answer, source: tr.source, audio });
  } catch (e) {
    if (signal.aborted) return;
    const code = e instanceof CompanionError || e instanceof AiError ? e.code : 'INTERNAL';
    emit({ type: 'error', code, msg: (e as Error).message });
  } finally {
    if (--activeAsks === 0) scheduler.resume();
  }
}

const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
