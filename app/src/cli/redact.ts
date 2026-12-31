// Every repeat below has a ceiling: without one, a long run of ordinary characters is searched from each
// of its positions to its end, and one odd message can hold up a save for half a minute.
// Keys and addresses hidden from everything delulu writes. Hide first, then shorten, so a cut can
// never leave part of a key behind.
const SECRETS = new RegExp([
  '\\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}',
  '\\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,}',
  '\\bsk_[A-Za-z0-9]{24,}',
  '\\b(?:sbp|npg|mhk|mhk_live|mhk_test)_[A-Za-z0-9]{16,}',
  '\\bglpat-[A-Za-z0-9_-]{16,}',
  '\\bhf_[A-Za-z0-9]{20,}',
  '\\bSG\\.[A-Za-z0-9_-]{16,}\\.[A-Za-z0-9_-]{16,}',
  '\\bGOCSPX-[A-Za-z0-9_-]{16,}',
  '\\bsb_secret_[A-Za-z0-9_-]{16,}',
  '\\bgh[pousr]_[A-Za-z0-9]{20,}',
  '\\bgithub_pat_[A-Za-z0-9_]{20,}',
  '\\bxox[abprs]-[A-Za-z0-9-]{10,}',
  '\\b(?:AKIA|ASIA)[0-9A-Z]{16}\\b',
  '\\bAIza[A-Za-z0-9_-]{30,}',
  '\\bya29\\.[A-Za-z0-9_-]{20,}',
  'https://(?:hooks\\.slack\\.com/services|discord(?:app)?\\.com/api/webhooks)/[A-Za-z0-9/_-]+',
  // A long name_token mixing case and digits, except id prefixes that are not secrets.
  '\\b(?!(?:req|trig|cse|dpl|env|msg|toolu)_)[A-Za-z][A-Za-z0-9]{2,40}_(?=[A-Za-z0-9]{0,200}?[0-9])(?=[A-Za-z0-9]{0,200}?[a-z])(?=[A-Za-z0-9]{0,200}?[A-Z])[A-Za-z0-9]{24,}\\b',
  '\\beyJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}',
  'Bearer\\s+[A-Za-z0-9._~+/=-]{20,}',
  'Basic\\s+(?=[A-Za-z0-9+/]*[0-9])[A-Za-z0-9+/]{16,}={0,2}',
  '-----BEGIN[A-Z ]*PRIVATE KEY-----(?:[\\s\\S]*?-----END[A-Z ]*PRIVATE KEY-----)?',
  '\\b[a-zA-Z][a-zA-Z0-9+.-]{0,30}://[^\\s:@/]{0,200}:[^\\s/]{4,500}@',
].join('|'), 'g');

/** A value assigned to a secret-sounding name, when the value mixes letters and digits. */
const ASSIGNED = /(?:\b[A-Za-z0-9_]{0,60})?(?:PASSWORD|PASSWD|SECRET|TOKEN|CREDENTIAL|_KEY|API[-_ ]?KEY)[A-Za-z0-9_]{0,60}\s{0,9}[=:]\s{0,9}(?=[^\s,]{0,200}?[A-Za-z])(?=[^\s,]{0,200}?[0-9])[^\s,]{12,}/gi;

/** A password or secret set with `=`: the name says what it is, so the value is hidden even without a digit. */
const ASSIGNED_PASSWORD = /(?:\b[A-Za-z0-9_]{0,60})?(?:PASSWORD|PASSWD|SECRET)[A-Za-z0-9_]{0,60}\s{0,9}=\s{0,9}[^\s,]{8,}/gi;

/** The same names with a quoted value, as in JSON or a shell line: everything inside the quotes, spaces too. */
const QUOTED = /(?:\b[A-Za-z0-9_]{0,60})?(?:PASSWORD|PASSWD|SECRET|TOKEN|CREDENTIAL|_KEY|API[-_ ]?KEY)[A-Za-z0-9_]{0,60}["']?\s{0,9}[=:]\s{0,9}(?:"[^"\n]{8,}"|'[^'\n]{8,}')/gi;

/** `password: hunter2`, as people type it. A digit is what tells it from a sentence about passwords. */
const TOLD = /\b(?:password|passwd|passcode)\s{0,3}(?::|is)\s{0,3}(?=[^\s,]{0,60}?[0-9])[^\s,]{6,60}/gi;

const EMAIL = /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]{1,128}@[A-Za-z0-9.-]{1,255}\.([A-Za-z]{2,24})\b/g;
const FILE_EXT = new Set(['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'json', 'md', 'py', 'css', 'html', 'yml', 'yaml', 'sh']);

/** Keeps the user's own address and the ones they typed themselves; hides every other one. */
export function makeRedactor(o: { ownEmail?: string; typedEmails?: string[] } = {}): (t: string) => string {
  const keep = new Set([o.ownEmail ?? '', ...(o.typedEmails ?? [])].map((e) => e.trim().toLowerCase()).filter(Boolean));
  return (t) => t.replace(SECRETS, '[redacted-secret]').replace(QUOTED, '[redacted-secret]').replace(ASSIGNED, '[redacted-secret]').replace(ASSIGNED_PASSWORD, '[redacted-secret]').replace(TOLD, '[redacted-secret]')
    .replace(EMAIL, (m: string, tld: string, at: number, all: string) =>
      keep.has(m.toLowerCase()) || FILE_EXT.has(tld.toLowerCase()) || all[at - 1] === '/' ? m : '[redacted-email]');
}

/** Redacts, then shortens to `n` characters (never splitting a character in two). */
export function clipText(t: string, n: number, redact: (t: string) => string): string {
  const chars = Array.from(redact(t));
  return chars.length <= n ? chars.join('') : `${chars.slice(0, n - 1).join('')}…`;
}
