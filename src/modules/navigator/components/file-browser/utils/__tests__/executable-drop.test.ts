// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { describe, expect, it } from 'vitest';
import {
  getExecutableDropExtension,
  isExecutableDropTarget,
} from '../executable-drop';

describe('isExecutableDropTarget', () => {
  it('accepts batch, command, exe and PowerShell scripts', () => {
    expect(isExecutableDropTarget('D:/tools/extract.bat')).toBe(true);
    expect(isExecutableDropTarget('D:\\tools\\run.CMD')).toBe(true);
    expect(isExecutableDropTarget('C:/Program Files/app/tool.exe')).toBe(true);
    expect(isExecutableDropTarget('/home/user/script.ps1')).toBe(true);
  });

  it('rejects folders, documents and extension lookalikes', () => {
    expect(isExecutableDropTarget('D:/tools')).toBe(false);
    expect(isExecutableDropTarget('D:/tools/readme.txt')).toBe(false);
    expect(isExecutableDropTarget('D:/tools/archive.bat.zip')).toBe(false);
    expect(isExecutableDropTarget('D:/tools/.bat')).toBe(false);
    expect(isExecutableDropTarget('D:/tools/run.')).toBe(false);
    expect(isExecutableDropTarget('')).toBe(false);
  });

  it('reports the normalized extension', () => {
    expect(getExecutableDropExtension('D:/a/B.BaT')).toBe('bat');
    expect(getExecutableDropExtension('D:/a/b.png')).toBeNull();
  });
});
