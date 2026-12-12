// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

function read(path: string) {
  return readFileSync(resolve(process.cwd(), path), 'utf8');
}

describe('context submenu surface', () => {
  it('shares the fully opaque menu surface with the parent menu', () => {
    const content = read('src/components/ui/context-menu/context-menu-content.vue');
    const subContent = read('src/components/ui/context-menu/context-menu-sub-content.vue');
    const vars = read('src/styles/vars.css');

    expect(content).toContain('background-color: hsl(var(--menu-surface))');
    expect(subContent).toContain('background-color: hsl(var(--menu-surface))');
    expect(vars).toContain('--menu-surface: 225 10% 16%;');
    expect(vars).not.toContain('--menu-surface: 225 10% 16% /');
    expect(content).not.toContain('backdrop-filter');
    expect(subContent).not.toContain('backdrop-filter');
  });

  it('matches parent padding and sits flush beside the trigger', () => {
    const subContent = read('src/components/ui/context-menu/context-menu-sub-content.vue');
    const shellSubmenu = read(
      'src/modules/navigator/components/file-browser/file-browser-more-options-submenu.vue',
    );

    expect(subContent).toContain('padding: 8px');
    expect(subContent).toContain('sideOffset: 9');
    expect(subContent).toContain('alignOffset: -8');
    expect(subContent).toContain('z-index: 51');
    expect(shellSubmenu).not.toContain('padding: 4px 0');
  });
});
