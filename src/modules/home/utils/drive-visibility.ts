// SPDX-License-Identifier: GPL-3.0-or-later
import type { DriveInfo } from '@/types/drive-info';
import type { DriveCardSettings } from '@/types/user-settings';

export function normalizeDrivePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

export function isWslDrive(drive: Pick<DriveInfo, 'drive_type' | 'path'>): boolean {
  const path = normalizeDrivePath(drive.path);
  return drive.drive_type === 'WSL'
    || path.startsWith('//wsl.localhost/')
    || path.startsWith('//wsl$/');
}

export function isDriveVisible(
  drive: DriveInfo,
  settings: Pick<DriveCardSettings, 'showWslDrives' | 'hiddenDrivePaths'> | undefined,
): boolean {
  if (isWslDrive(drive) && settings?.showWslDrives !== true) return false;
  const hidden = new Set((settings?.hiddenDrivePaths ?? []).map(normalizeDrivePath));
  return !hidden.has(normalizeDrivePath(drive.path));
}

export function filterVisibleDrives(
  drives: DriveInfo[],
  settings: Pick<DriveCardSettings, 'showWslDrives' | 'hiddenDrivePaths'> | undefined,
): DriveInfo[] {
  return drives.filter(drive => isDriveVisible(drive, settings));
}
