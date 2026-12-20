import { z } from 'zod';

const str = z.string().trim().min(1).max(300);
const options = z.array(str).min(2).max(8);

// Схемы payload по типам упражнений (формат совпадает с тем, что ждёт фронт)
export const payloadSchemas = {
  choice: z.object({ options, answer: z.number().int().min(0) })
    .refine((v) => v.answer < v.options.length, 'answer вне списка options'),
  listening: z.object({ text: str, options, answer: z.number().int().min(0) })
    .refine((v) => v.answer < v.options.length, 'answer вне списка options'),
  fill_blank: z.object({ sentence: str.refine((s) => s.includes('___'), 'нужен пропуск ___'), options, answer: str })
    .refine((v) => v.options.includes(v.answer), 'answer должен быть среди options'),
  match_pairs: z.object({ pairs: z.array(z.tuple([str, str])).min(2).max(8) }),
  sentence_builder: z.object({ words: z.array(str).min(2).max(16), answer: z.array(str).min(2).max(16) })
    .refine((v) => v.answer.every((w) => v.words.includes(w)), 'слова ответа должны входить в words'),
  type_word: z.object({ answer: str, accept: z.array(str).max(10).optional() }),
} as const;

export const exerciseTypes = Object.keys(payloadSchemas) as [keyof typeof payloadSchemas, ...(keyof typeof payloadSchemas)[]];

export function parsePayload(type: keyof typeof payloadSchemas, payload: unknown) {
  return payloadSchemas[type].parse(payload) as Record<string, unknown>;
}

export const audioUrlSchema = z.union([z.literal(''), z.string().regex(/^\/audio\/[a-f0-9]{32}\.(mp3|ogg)$/)]).nullable();
