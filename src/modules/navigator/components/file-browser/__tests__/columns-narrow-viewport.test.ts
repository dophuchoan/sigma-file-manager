// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveColumnLayout } from '../utils/file-browser-columns';

function read(path: string) {
  return readFileSync(resolve(process.cwd(), path), 'utf8');
}

describe('columns narrow viewport', () => {
  it('keeps destination visible in a 560px pane at depth 5', () => {
    const layout = resolveColumnLayout(5, 560);
    const visible = layout.filter(item => item.state !== 'hidden');

    expect(layout.at(-1)).toEqual({
      state: 'current',
      width: 520,
    });
    expect(visible.reduce((sum, item) => sum + item.width, 0)).toBe(560);
    expect(visible.at(-1)?.state).toBe('current');
  });

  it('constrains every flex ancestor so min-content cannot inflate the strip', () => {
    const navigator = read('src/modules/navigator/pages/navigator.vue');
    const browser = read(
      'src/modules/navigator/components/file-browser/file-browser.vue',
    );
    const content = read(
      'src/modules/navigator/components/file-browser/file-browser-content.vue',
    );
    const columns = read(
      'src/modules/navigator/components/file-browser/file-browser-columns-view.vue',
    );

    for (const source of [navigator, browser, content, columns]) {
      expect(source).toContain('min-width: 0');
      expect(source).toContain('max-width: 100%');
    }

    // Visible viewport drives layout, and resize/KeepAlive re-pin right.
    expect(columns).toContain('container.clientWidth');
    expect(columns).toContain('onActivated(syncContainerWidth)');
    expect(columns).toContain('window.addEventListener(\'resize\', syncContainerWidth)');
  });

  it('sticks the destination to the right edge above ancestors', () => {
    const columns = read(
      'src/modules/navigator/components/file-browser/file-browser-columns-view.vue',
    );

    // Structural guarantee independent of measurement/scrollLeft.
    expect(columns).toContain('position: sticky');
    expect(columns).toContain('right: 0');
    expect(columns).toContain('container-type: inline-size');
    expect(columns).toContain(
      'max-width: min(var(--dual-destination-width, 520px), 100cqw)',
    );
  });
});
