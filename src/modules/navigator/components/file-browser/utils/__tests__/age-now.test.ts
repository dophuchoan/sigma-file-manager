// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import { useAgeNow, AGE_TICK_MS } from '../age-now';
import { getEntryAge } from '../entry-age';

describe('age-now clock', () => {
  it('ticks so minute badges roll over without navigation', async () => {
    vi.useFakeTimers();
    try {
      const start = Date.now();
      const scope = effectScope();
      const now = scope.run(() => useAgeNow())!;
      const modified = start - 59 * 60_000;
      expect(getEntryAge(modified, now.value)?.label).toBe('59 min');

      await vi.advanceTimersByTimeAsync(AGE_TICK_MS * 5);
      expect(now.value).toBeGreaterThan(start);
      expect(getEntryAge(modified, now.value)?.label).toBe('1 h');
      scope.stop();
    }
    finally {
      vi.useRealTimers();
    }
  });
});
