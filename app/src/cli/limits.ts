// What delulu may add to a window. It exists to keep the new one clear, so everything it prints has a
// ceiling, and what does not fit stays on disk to be searched.

/** All of a resume: its own lines and the handoff. Well under what the app shows whole. */
export const RESUME_BYTES = 22_000;
/** The longest summary a save takes, in bytes, since other scripts take two or three each. The command asks for less. */
export const NOTE_BYTES = 15_000;
/** An error, with whatever it quotes. */
export const ERROR_CHARS = 600;
/** One search, and one thing it found. */
export const FIND_CHARS = 4_000;
export const HIT_CHARS = 400;
/** Rows in a list of handoffs, or of work still running. */
export const ROWS = 12;
