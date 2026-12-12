// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

function read(path: string) {
  return readFileSync(resolve(process.cwd(), path), 'utf8');
}

describe('context submenu surface', () => {
  it('restores the original refined popover surface for menu and submenu', () => {
    const content = read('src/components/ui/context-menu/context-menu-content.vue');
    const subContent = read('src/components/ui/context-menu/context-menu-sub-content.vue');
    const vars = read('src/styles/vars.css');

    expect(content).toContain('background-color: hsl(var(--popover))');
    expect(content).not.toContain('rgb(32 36 43');
    expect(subContent).toContain('background-color: hsl(var(--popover))');
    expect(subContent).not.toContain('rgb(32 36 43');
    expect(vars).toContain('--menu-surface: 225 10% 16% / 60%;');
    expect(vars).toContain('--menu-surface: 0 0% 100%;');
    expect(content).toContain('backdrop-filter: blur(var(--backdrop-filter-blur))');
    // Above the infusion background overlay (fixed, z-index 100),
    // which otherwise tints menus transparent over the image.
    expect(content).toContain('z-index: 200');
    expect(subContent).toContain('backdrop-filter: blur(var(--backdrop-filter-blur))');
  });

  it('matches parent padding and sits flush beside the trigger', () => {
    const subContent = read('src/components/ui/context-menu/context-menu-sub-content.vue');
    const shellSubmenu = read(
      'src/modules/navigator/components/file-browser/file-browser-more-options-submenu.vue',
    );

    expect(subContent).toContain('padding: 0.25rem');
    expect(subContent).toContain('sideOffset: 5');
    expect(subContent).toContain('alignOffset: -4');
    expect(subContent).toContain('z-index: 201');
    expect(shellSubmenu).not.toContain('padding: 4px 0');
  });
});
