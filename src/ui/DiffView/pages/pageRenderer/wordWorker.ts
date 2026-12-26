import { changedWords } from './changedWords.ts';
import type { ChangedWords } from './changedWords.ts';

export interface Question {
  readonly id: number;
  readonly old: readonly string[];
  readonly next: readonly string[];
}

export interface Answer {
  readonly id: number;
  readonly words: ChangedWords;
}

globalThis.addEventListener('message', ({ data }: MessageEvent<Question>) => {
  const { id, old, next } = data;
  const answer: Answer = { id, words: changedWords(old, next) };

  globalThis.postMessage(answer, {});
});
