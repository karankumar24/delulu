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
