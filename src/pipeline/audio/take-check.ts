const NOT_TOKEN_CHAR = /[^\p{L}\p{M}\p{N}']/gu;

export const normToken = (word: string): string =>
  word.normalize("NFC").toLowerCase().replaceAll("’", "'").replace(NOT_TOKEN_CHAR, "");

export const scriptTokens = (text: string): string[] =>
  text.split(/\s+/).filter((token) => token.length > 0);

export interface Take {
  words: string[];
  starts: number[];
  ends: number[];
  durationSec: number;
}

const MIN_WORDS_PER_MINUTE_CEILING = 260;

export function tokenMismatch(tokens: readonly string[], spoken: readonly string[]): string | null {
  const want = tokens.map(normToken);
  const got = spoken.map(normToken);
  if (want.length === got.length && want.every((token, i) => token === got[i])) return null;
  let at = want.findIndex((token, i) => i < got.length && token !== got[i]);
  if (at < 0) at = Math.min(want.length, got.length);
  return `token mismatch at word ${at}: script "${tokens[at] ?? "(end)"}" vs voice "${spoken[at] ?? "(end)"}" (${got.length} vs ${want.length} words)`;
}

export function rejectTake(take: Take, tokens: readonly string[]): string | null {
  if (tokens.length === 0) return "empty script";
  const mismatch = tokenMismatch(tokens, take.words);
  if (mismatch) return mismatch;
  const lastEnd = take.ends.at(-1) ?? 0;
  const shortest = (tokens.length / MIN_WORDS_PER_MINUTE_CEILING) * 60;
  if (take.durationSec < lastEnd - 0.05 || take.durationSec < shortest) {
    return `audio truncated (${take.durationSec.toFixed(1)}s for ${tokens.length} words, last word ends ${lastEnd.toFixed(1)}s)`;
  }
  for (let i = 1; i < take.starts.length; i += 1) {
    if ((take.starts[i] ?? 0) < (take.starts[i - 1] ?? 0) - 1e-6)
      return "word start times go backwards";
  }
  return null;
}

export function spreadOnsets(
  starts: readonly number[],
  ends: readonly number[],
  tokens: readonly string[],
): { starts: number[]; ends: number[] } {
  const st = [...starts];
  const at = (list: readonly number[], i: number): number => list[i] ?? 0;
  let i = 0;
  while (i < st.length) {
    let j = i;
    while (j + 1 < st.length && at(st, j + 1) - at(st, i) < 0.02) j += 1;
    if (j > i) {
      const hi = j + 1 < st.length ? at(st, j + 1) : at(ends, j) + 0.05;
      const lo = at(st, i);
      const span = Math.max(hi - lo, 0.04 * (j - i + 1));
      const chars = tokens.slice(i, j + 1).map((token) => Math.max(normToken(token).length, 1));
      const total = chars.reduce((sum, n) => sum + n, 0);
      let acc = 0;
      for (let k = i; k <= j; k += 1) {
        st[k] = lo + (span * acc) / total;
        acc += chars[k - i] ?? 0;
      }
    }
    i = j + 1;
  }
  const en = st.map((s, k) => Math.max(at(ends, k), s + 0.03));
  for (let k = 0; k < st.length - 1; k += 1) {
    if (at(st, k + 1) > at(st, k)) en[k] = Math.min(at(en, k), at(st, k + 1));
  }
  return { starts: st, ends: en };
}
