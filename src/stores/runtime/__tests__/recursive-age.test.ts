// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import {
  beforeEach, describe, expect, it, vi,
} from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import type { DirEntry } from '@/types/dir-entry';

const invokeMock = vi.hoisted(() => vi.fn());

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

import { useRecursiveAgeStore } from '@/stores/runtime/recursive-age';

const HOUR = 3_600_000;
const NOW = Date.now();

function folder(path: string, modifiedTime: number): DirEntry {
  return {
    name: path.split('/').at(-1) ?? path,
    ext: null,
    path,
    size: 0,
    is_dir: true,
    is_file: false,
    is_symlink: false,
    is_hidden: false,
    modified_time: modifiedTime,
    accessed_time: modifiedTime,
    created_time: modifiedTime,
  } as DirEntry;
}

describe('recursive-age store', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    invokeMock.mockReset();
  });

  it('parent age uses newest descendant (RE-Lab 2h, target 15m)', async () => {
    invokeMock.mockResolvedValue([{
      path: 'D:/RE-Lab',
      newest_time: NOW - 15 * 60_000,
      newest_path: 'D:/RE-Lab/target/out.bin',
      complete: true,
      scanned: 42,
    }]);

    const store = useRecursiveAgeStore();
    const entry = folder('D:/RE-Lab', NOW - 2 * HOUR);

    // Before the async result: own mtime.
    expect(store.getEffectiveModifiedTime(entry)).toBe(NOW - 2 * HOUR);

    await store.requestBatch(['D:/RE-Lab']);

    expect(invokeMock).toHaveBeenCalledWith(
      'get_newest_descendants_batch',
      { paths: ['D:/RE-Lab'] },
    );
    expect(store.getEffectiveModifiedTime(entry)).toBe(NOW - 15 * 60_000);
    expect(store.getInfo('D:/RE-Lab')?.newestPath).toContain('target');
  });

  it('caches fresh results and dedupes pending requests', async () => {
    invokeMock.mockResolvedValue([{
      path: 'D:/A',
      newest_time: NOW,
      newest_path: 'D:/A/f.txt',
      complete: false,
      scanned: 20_000,
    }]);

    const store = useRecursiveAgeStore();
    await Promise.all([store.requestBatch(['D:/A']), store.requestBatch(['D:/A'])]);
    await store.requestBatch(['D:/A']);

    expect(invokeMock).toHaveBeenCalledTimes(1);
    expect(store.getInfo('D:/A')?.complete).toBe(false);
  });

  it('invalidate drops the path and its ancestors', async () => {
    invokeMock.mockResolvedValue([
      {
        path: 'D:/RE-Lab',
        newest_time: NOW,
        newest_path: 'D:/RE-Lab/target',
        complete: true,
        scanned: 1,
      },
      {
        path: 'D:/RE-Lab/target',
        newest_time: NOW,
        newest_path: 'D:/RE-Lab/target',
        complete: true,
        scanned: 1,
      },
    ]);

    const store = useRecursiveAgeStore();
    await store.requestBatch(['D:/RE-Lab', 'D:/RE-Lab/target']);
    store.invalidate(['D:/RE-Lab/target/out.bin']);

    expect(store.getInfo('D:/RE-Lab')).toBeUndefined();
    expect(store.getInfo('D:/RE-Lab/target')).toBeUndefined();
  });

  it('refreshes only registered visible folders after TTL', async () => {
    vi.useFakeTimers();
    try {
      invokeMock.mockResolvedValue([{
        path: 'D:/A', newest_time: NOW, newest_path: 'D:/A/f', complete: true, scanned: 1,
      }]);
      const store = useRecursiveAgeStore();
      const unregister = store.registerVisible('D:/A');
      await vi.waitFor(() => expect(invokeMock).toHaveBeenCalledTimes(1));

      // Within TTL: periodic refresh is a no-op.
      await vi.advanceTimersByTimeAsync(30_000);
      expect(invokeMock).toHaveBeenCalledTimes(1);

      // Past 60s TTL: visible folder rescans once.
      await vi.advanceTimersByTimeAsync(61_000);
      expect(invokeMock).toHaveBeenCalledTimes(2);

      unregister();
      await vi.advanceTimersByTimeAsync(120_000);
      expect(invokeMock).toHaveBeenCalledTimes(2);
    }
    finally {
      vi.useRealTimers();
    }
  });

  it('files keep their own modified time', () => {
    const store = useRecursiveAgeStore();
    const file = {
      ...folder('D:/a.txt', NOW - HOUR),
      is_dir: false,
      is_file: true,
    } as DirEntry;
    expect(store.getEffectiveModifiedTime(file)).toBe(NOW - HOUR);
  });
});
