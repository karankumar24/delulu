// A handoff's name: a few words the saving agent chose for what the session was about, kept in the
// handoff's title so resume can list and load it by name. Handoffs saved before names go by their date.

/** `Checkout: page fix!` -> `checkout page fix`. At most three words; empty when nothing usable is left. */
export function handoffName(raw: string): string {
  return Array.from(nameWords(raw).split(' ').slice(0, 3).join(' ')).slice(0, 40).join('').trim();
}

/** A name's words, lowercase and spaced, whatever joined them: older handoffs used hyphens. */
export function nameWords(raw: string): string {
  return raw.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** The name in a handoff's title, `# checkout page fix · project handoff · saved ...`. Older titles have none. */
export function nameInTitle(text: string): string | undefined {
  return text.match(/^# (.+?) · .* handoff · saved /m)?.[1];
}

/** Letters to add, drop or change to turn one word into the other; two swapped letters count as one. */
function edits(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i && j ? 0 : i + j)));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/** How far typed words are from a name, or undefined when they are not that name mistyped. Every typed word
 * must be one of the name's, give or take a letter, or two in a long word; one word of the name may be missing.
 * A single typed word only counts against a name of one word, since it could start any sentence. */
export function nameDistance(typed: string, name: string): number | undefined {
  const left = name.split(' ');
  const words = typed.split(' ');
  if (words.length > left.length || left.length - words.length > 1 || (words.length === 1 && left.length > 1)) return undefined;
  let off = (left.length - words.length) * 3;
  let exact = 0;
  for (const w of words) {
    const near = left.map((n, at) => ({ at, by: edits(w, n) })).sort((a, b) => a.by - b.by)[0];
    if (near.by > (w.length < 3 ? 0 : w.length < 8 ? 1 : 2)) return undefined;
    if (!near.by) exact++;
    off += near.by;
    left.splice(near.at, 1);
  }
  // `make page` is not `cake pace`: short words are all near each other, so one must be right, or long.
  return exact || words.some((w) => w.length > 5) ? off : undefined;
}
