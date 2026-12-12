// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { describe, expect, it } from 'vitest';
import { filterVisibleDrives, isWslDrive } from '../drive-visibility';
import type { DriveInfo } from '@/types/drive-info';

const drive = (path: string, drive_type: string): DriveInfo => ({
  path, drive_type, name: path, mount_point: path, device_path: path,
  total_space: 100, available_space: 50, percent_used: 50,
  is_removable: false, is_mounted: true,
} as DriveInfo);

describe('drive visibility', () => {
  const drives = [
    drive('C:/', 'SSD'),
    drive('//wsl.localhost/Ubuntu-22.04/', 'WSL'),
    drive('//wsl.localhost/docker-desktop/', 'Network'),
    drive('D:/', 'SSD'),
  ];
  it('hides WSL by default and keeps local disks', () => {
    expect(filterVisibleDrives(drives, undefined).map(d => d.path)).toEqual(['C:/', 'D:/']);
    expect(isWslDrive(drives[2])).toBe(true);
  });
  it('shows WSL when enabled, still hides individually hidden drives', () => {
    expect(filterVisibleDrives(drives, {
      showWslDrives: true, hiddenDrivePaths: ['d:\\'],
    }).map(d => d.path)).toEqual(['C:/', '//wsl.localhost/Ubuntu-22.04/', '//wsl.localhost/docker-desktop/']);
  });
});
