// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { defineStore } from 'pinia';
import { ref } from 'vue';
import { invoke } from '@tauri-apps/api/core';
import type { DirEntry } from '@/types/dir-entry';
import normalizePath from '@/utils/normalize-path';

export interface NewestDescendantResult {
  path: string;
  newest_time: number;
  newest_path: string;
  complete: boolean;
  scanned: number;
}

export interface RecursiveAgeInfo {
  newestTime: number;
  newestPath: string;
  complete: boolean;
  calculatedAt: number;
}

const CACHE_TTL_MS = 60_000;
const MAX_BATCH_PATHS = 60;
const VISIBLE_REFRESH_MS = 30_000;

/**
 * Folder Age badges reflect the newest descendant activity, not the
 * folder's own mtime: a child changing does not bump ancestors, so
 * "RE-Lab 2h" hid a "target 15m" inside. Results arrive async; the
 * badge first shows the folder's own age, then updates in place.
 * The Modified column keeps the folder's own timestamp.
 */
export const useRecursiveAgeStore = defineStore('recursive-age', () => {
  const results = ref<Map<string, RecursiveAgeInfo>>(new Map());
  const pendingPaths = new Set<string>();
  // Paths with a mounted Age badge; only these are refreshed periodically,
  // so hidden tabs / unmounted columns never trigger rescans.
  const visiblePaths = new Map<string, number>();
  let refreshTimer: ReturnType<typeof setInterval> | null = null;
  // Bumped when results land so sort/group computeds re-run once,
  // preserving selection/scroll (entries keep identity).
  const revision = ref(0);

  function getInfo(path: string): RecursiveAgeInfo | undefined {
    return results.value.get(normalizePath(path));
  }

  function getEffectiveModifiedTime(entry: DirEntry): number {
    if (!entry.is_dir) {
      return Number(entry.modified_time) || 0;
    }

    const info = getInfo(entry.path);
    return Math.max(Number(entry.modified_time) || 0, info?.newestTime ?? 0);
  }

  async function requestBatch(paths: string[]): Promise<void> {
    const now = Date.now();
    const toFetch = [...new Set(paths.map(path => normalizePath(path)))]
      .filter((path) => {
        if (pendingPaths.has(path)) {
          return false;
        }

        const cached = results.value.get(path);
        return !cached || now - cached.calculatedAt > CACHE_TTL_MS;
      })
      .slice(0, MAX_BATCH_PATHS);

    if (toFetch.length === 0) {
      return;
    }

    for (const path of toFetch) {
      pendingPaths.add(path);
    }

    try {
      const batch = await invoke<NewestDescendantResult[]>(
        'get_newest_descendants_batch',
        { paths: toFetch },
      );

      let changed = false;

      for (const result of batch) {
        const path = normalizePath(result.path);
        const previous = results.value.get(path);
        const next: RecursiveAgeInfo = {
          newestTime: result.newest_time,
          newestPath: result.newest_path,
          complete: result.complete,
          calculatedAt: Date.now(),
        };

        if (!previous
          || previous.newestTime !== next.newestTime
          || previous.newestPath !== next.newestPath) {
          changed = true;
        }

        results.value.set(path, next);
      }

      if (changed) {
        revision.value += 1;
      }
    }
    catch (error) {
      console.error('Failed to get newest descendant times:', error);
    }
    finally {
      for (const path of toFetch) {
        pendingPaths.delete(path);
      }
    }
  }

  function refreshVisible(): void {
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      return;
    }

    if (visiblePaths.size > 0) {
      // requestBatch itself enforces the 60s cache TTL and pending dedupe,
      // so this only rescans folders whose cached age actually expired.
      void requestBatch([...visiblePaths.keys()]);
    }
  }

  function registerVisible(path: string): () => void {
    const normalized = normalizePath(path);
    visiblePaths.set(normalized, (visiblePaths.get(normalized) ?? 0) + 1);
    void requestBatch([normalized]);

    if (refreshTimer === null) {
      refreshTimer = setInterval(refreshVisible, VISIBLE_REFRESH_MS);
    }

    return () => {
      const count = (visiblePaths.get(normalized) ?? 1) - 1;

      if (count <= 0) {
        visiblePaths.delete(normalized);
      }
      else {
        visiblePaths.set(normalized, count);
      }

      if (visiblePaths.size === 0 && refreshTimer !== null) {
        clearInterval(refreshTimer);
        refreshTimer = null;
      }
    };
  }

  function requestForEntries(entries: readonly DirEntry[]): void {
    const folderPaths = entries
      .filter(entry => entry.is_dir)
      .map(entry => entry.path);

    if (folderPaths.length > 0) {
      void requestBatch(folderPaths);
    }
  }

  /** Drop cached ages for paths and every ancestor of them. */
  function invalidate(paths: string[]): void {
    let changed = false;

    for (const rawPath of paths) {
      let current = normalizePath(rawPath);

      while (current) {
        if (results.value.delete(current)) {
          changed = true;
        }

        const slash = current.lastIndexOf('/');

        if (slash <= 0) {
          break;
        }

        current = current.slice(0, slash);
      }
    }

    if (changed) {
      revision.value += 1;
    }
  }

  function clearAll(): void {
    results.value.clear();
    pendingPaths.clear();
    revision.value += 1;
  }

  return {
    results,
    revision,
    getInfo,
    getEffectiveModifiedTime,
    requestBatch,
    requestForEntries,
    registerVisible,
    refreshVisible,
    invalidate,
    clearAll,
  };
});
