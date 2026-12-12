// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { describe, expect, it } from 'vitest';
import { classifyColumnHeaderClick } from '../column-header-path-editor';

function element(html: string): Element {
  const host = document.createElement('div');
  host.innerHTML = html;
  return host.firstElementChild as Element;
}

describe('classifyColumnHeaderClick', () => {
  it('opens the path editor from empty ancestor header area', () => {
    const header = element(
      '<button class="file-browser-columns-view__column-header--ancestor">'
      + '<span class="file-browser-columns-view__column-header-name">TMP</span></button>',
    );

    expect(classifyColumnHeaderClick(header)).toBe('path-editor');
  });

  it('keeps ancestor expand on the column name', () => {
    const header = element(
      '<button class="file-browser-columns-view__column-header--ancestor">'
      + '<span class="file-browser-columns-view__column-header-name">TMP</span></button>',
    );

    expect(classifyColumnHeaderClick(header.querySelector('span'))).toBe('ancestor');
  });

  it('keeps sort on destination detail headers', () => {
    const header = element(
      '<header class="file-browser-columns-view__column-header--current">'
      + '<button class="file-browser-columns-view__detail-header">AGE</button></header>',
    );

    expect(classifyColumnHeaderClick(header.querySelector('button'))).toBe('sort');
  });

  it('keeps resize on the resize handle', () => {
    const header = element(
      '<header class="file-browser-columns-view__column-header--current">'
      + '<span class="file-browser-columns-view__detail-cell">'
      + '<span class="file-browser-columns-view__detail-resize-handle"></span>'
      + '</span></header>',
    );

    expect(classifyColumnHeaderClick(
      header.querySelector('.file-browser-columns-view__detail-resize-handle'),
    )).toBe('resize');
  });

  it('opens the path editor from exactly the destination folder-name text', () => {
    const header = element(
      '<header class="file-browser-columns-view__column-header--current">'
      + '<div class="file-browser-columns-view__detail-header '
      + 'file-browser-columns-view__detail-header--name">'
      + '<button class="file-browser-columns-view__column-header-name '
      + 'file-browser-columns-view__destination-name-text">___WebsiteDeploy</button>'
      + '<button class="file-browser-columns-view__detail-header-sort-area"></button>'
      + '</div></header>',
    );

    expect(classifyColumnHeaderClick(
      header.querySelector('.file-browser-columns-view__destination-name-text'),
    )).toBe('path-editor');
  });

  it('sorts by name from the empty area around the destination name', () => {
    const header = element(
      '<header class="file-browser-columns-view__column-header--current">'
      + '<div class="file-browser-columns-view__detail-header '
      + 'file-browser-columns-view__detail-header--name">'
      + '<button class="file-browser-columns-view__destination-name-text">TMP</button>'
      + '<button class="file-browser-columns-view__detail-header-sort-area"></button>'
      + '</div>'
      + '<span class="file-browser-columns-view__detail-cell"></span></header>',
    );

    // Empty sort-area button, name cell padding and header background.
    expect(classifyColumnHeaderClick(
      header.querySelector('.file-browser-columns-view__detail-header-sort-area'),
    )).toBe('sort');
    expect(classifyColumnHeaderClick(
      header.querySelector('.file-browser-columns-view__detail-header--name'),
    )).toBe('sort');
    expect(classifyColumnHeaderClick(header)).toBe('sort');
    expect(classifyColumnHeaderClick(
      header.querySelector('.file-browser-columns-view__detail-cell'),
    )).toBe('sort');
  });

  it('ignores clicks outside the header row', () => {
    expect(classifyColumnHeaderClick(element('<div class="entry">file</div>'))).toBe('other');
    expect(classifyColumnHeaderClick(null)).toBe('other');
  });
});
