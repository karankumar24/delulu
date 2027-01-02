// Searches what was saved, for an agent about to ask the user to repeat something.
import { FIND_CHARS, HIT_CHARS } from './limits';

/** A loose search shows at least this many, when that many hold a word that is not common. */
const CLOSEST = 5;

/** The part of an entry that holds the most of the words, by what each is worth, and how much that is. */
function bestPart(low: string, worth: Map<string, number>): { at: number; score: number } {
  let best = { at: 0, score: 0 };
  for (const x of worth.keys()) {
    for (let k = low.indexOf(x), tries = 0; k !== -1 && tries < 50; k = low.indexOf(x, k + x.length), tries++) {
      const at = low.length > HIT_CHARS ? Math.max(0, Math.round(k - HIT_CHARS / 3)) : 0;
      const part = low.slice(at, at + HIT_CHARS);
      const score = [...worth].reduce((sum, [w, v]) => sum + (part.includes(w) ? v : 0), 0);
      if (score > best.score) best = { at, score };
    }
  }
  return best;
}

/** The part of a word its other forms share, so `deleting` finds `deleted`. It only widens a search that found nothing. */
function stem(word: string): string {
  const cut = word.replace(/(?:ings?|ed|es|s|ions?)$/, '');
  // `dropp` is `drop`, and `delet` is already `delete` without its e.
  return cut === word || cut.length < 4 ? word : cut.replace(/([^aeiouls])\1$/, '$1');
}

/** Entries of every source that hold all the words, newest save first, each with its save's date: the
 * same thing can be said twice, and the later one counts. When none holds them all, the ones that come
 * closest, with a word that is rare in the saves counting for more than a common one, and what was said
 * before the list of helpers. */
export function find(said: string, sources: { label: string; text: string }[]): string {
  const words = [...new Set(said.toLowerCase().split(/\s+/).filter(Boolean))];
  if (!words.length) return 'delulu find: give the words to look for.';
  const seen = new Set<string>();
  const entries = sources.flatMap((s) => s.text.split(/\n+(?=- |#)/).filter((text) => !seen.has(text) && seen.add(text))
    .map((text) => ({ from: s.label, text, low: text.toLowerCase() })));
  const asked = words.join(' ').slice(0, 200);
  let worth = new Map(words.map((x) => [x, 1]));
  let hits = entries.filter((e) => words.every((x) => e.low.includes(x)));
  let head = '';
  if (!hits.length) {
    const bare = [...new Set(words.map((x) => stem(x.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))).filter(Boolean))].slice(0, 40);
    worth = new Map(bare.map((x) => [x, entries.filter((e) => e.low.includes(x)).length] as const).filter(([, n]) => n).map(([x, n]) => [x, Math.log(1 + entries.length / n)]));
    const total = (low: string) => [...worth].reduce((sum, [x, v]) => sum + (low.includes(x) ? v : 0), 0);
    const least = [...worth.values()].reduce((sum, v) => sum + v, 0) / 2;
    const helper = (e: { text: string }) => Number(/^- (?:Subagent|Workflow|Background command) "/.test(e.text));
    // A word like `the` is in so many entries that sharing it means nothing.
    const telling = [...worth.keys()].filter((x) => entries.filter((e) => e.low.includes(x)).length <= entries.length / 3);
    // Never only those with half the words' worth: one long entry can hold them by chance and hide the right one.
    hits = entries.filter((e) => total(e.low) > 0).map((e) => ({ ...e, score: bestPart(e.low, worth).score }))
      .sort((a, b) => helper(a) - helper(b) || b.score - a.score).filter((e, k) => total(e.low) >= least || (k < CLOSEST && telling.some((x) => e.low.includes(x))));
    if (hits.length) head = `Nothing saved holds all of: ${asked}. The closest, best first:\n\n`;
  }
  const out: string[] = [];
  let chars = head.length;
  let more = 0;
  for (const { from, text, low } of hits) {
    const { at } = bestPart(low, worth);
    const hit = `[${from}] ${text.length > HIT_CHARS ? `${at ? '…' : ''}${text.slice(at, at + HIT_CHARS)}…` : text}`;
    if (chars + hit.length + 2 > FIND_CHARS - 60) { more++; continue; }
    chars += hit.length + 2;
    out.push(hit);
  }
  return out.length ? `${head}${out.join('\n\n')}${more ? `\n\n(${more} more: use ${head ? 'other' : 'more'} words)` : ''}` : `delulu find: nothing saved for this project holds any of: ${asked}. Try other words.`;
}
