// Pure helpers for the Don't-pair list (shared by the app and the Worker).
import type { AvoidPair } from './types';

export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export const normalizeAvoidPairs = (value: unknown): AvoidPair[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: AvoidPair[] = [];
  value.forEach(item => {
    const a = typeof item?.a === 'string' ? item.a.trim() : '';
    const b = typeof item?.b === 'string' ? item.b.trim() : '';
    if (!a || !b || a === b) return;
    const key = pairKey(a, b);
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ a, b, addedAt: typeof item?.addedAt === 'string' ? item.addedAt : undefined });
  });
  return out;
};
