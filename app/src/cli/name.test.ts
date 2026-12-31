// A handoff's name: cleaned from what the saving agent wrote, found again in the handoff's title.
import { describe, it, expect } from 'vitest';
import { handoffName, nameInTitle } from './name';

describe('handoff names', () => {
  it('turns what the agent wrote into a short name, and nothing usable into nothing', () => {
    expect(handoffName('Checkout: page fix!')).toBe('checkout page fix');
    expect(handoffName('ladder-fix-live-check')).toBe('ladder fix live');
    expect(handoffName('one two three four five six seven')).toBe('one two three');
    expect(handoffName('  --- ')).toBe('');
    expect(handoffName('--list')).toBe('list');
  });

  it('reads the name back from a title, and none from a title saved before names', () => {
    expect(nameInTitle('# checkout page fix · my app handoff · saved Mon Sep 21, 2026\nTranscript: x')).toBe('checkout page fix');
    expect(nameInTitle('# ladder-fix · my app handoff · saved Mon Sep 21, 2026\nTranscript: x')).toBe('ladder-fix');
    expect(nameInTitle('# projectprevious handoff · saved Mon Sep 21, 2026 at 1:16 AM')).toBeUndefined();
    expect(nameInTitle('# my app handoff · saved Mon Sep 21, 2026')).toBeUndefined();
  });
});
