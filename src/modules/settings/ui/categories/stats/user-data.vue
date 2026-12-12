<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { invoke } from '@tauri-apps/api/core';
import { getVersion } from '@tauri-apps/api/app';
import { confirm, open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toaster';
import { SettingsItem } from '@/modules/settings';
import { useUserPathsStore } from '@/stores/storage/user-paths';
import { openNavigatorPath } from '@/utils/open-navigator-directory';
import {
  createSettingsBackupBundle,
  parseSettingsBackupBundle,
  settingsBackupFileName,
  summarizeSettingsBackup,
  SETTINGS_BACKUP_FILES,
  type SettingsBackupFileKey,
} from '@/modules/settings/utils/settings-backup';
import { DatabaseIcon, DownloadIcon, FolderOpenIcon, UploadIcon } from '@lucide/vue';

const { t } = useI18n();
const router = useRouter();
const userPathsStore = useUserPathsStore();
const backupBusy = ref(false);

function navigateToUserDataDirectory() {
  const userDataDir = userPathsStore.customPaths.appUserDataDir;

  if (userDataDir) {
    openNavigatorPath(router, userDataDir);
  }
}

function storeFilePaths(): Record<SettingsBackupFileKey, string> {
  const paths = userPathsStore.customPaths;

  // Settings only: tabs/workspaces and favorites are path-based and
  // must not be carried to another machine with different drives.
  return {
    userSettings: paths.appUserDataSettingsPath,
    extensions: paths.appUserDataExtensionsPath,
  };
}

async function readJsonFile(path: string): Promise<unknown | null> {
  try {
    const bytes = await invoke<number[]>('read_file_binary', { path });
    return JSON.parse(new TextDecoder().decode(new Uint8Array(bytes)));
  }
  catch {
    return null;
  }
}

async function writeTextFile(path: string, text: string) {
  await invoke('write_file_binary', {
    path,
    data: Array.from(new TextEncoder().encode(text)),
  });
}

async function readCurrentStores() {
  const paths = storeFilePaths();
  const files: Partial<Record<SettingsBackupFileKey, unknown>> = {};

  for (const key of Object.keys(SETTINGS_BACKUP_FILES) as SettingsBackupFileKey[]) {
    const contents = await readJsonFile(paths[key]);

    if (contents !== null) {
      files[key] = contents;
    }
  }

  return files;
}

async function exportBackup() {
  if (backupBusy.value) {
    return;
  }

  backupBusy.value = true;

  try {
    const targetPath = await saveDialog({
      defaultPath: settingsBackupFileName(),
      filters: [{
        name: 'JSON',
        extensions: ['json'],
      }],
    });

    if (!targetPath) {
      return;
    }

    const bundle = createSettingsBackupBundle(await readCurrentStores(), await getVersion());
    await writeTextFile(targetPath, JSON.stringify(bundle, null, 2));
    toast.success(t('settings.stats.backupExported'));
  }
  catch (error) {
    toast.error(error instanceof Error ? error.message : String(error));
  }
  finally {
    backupBusy.value = false;
  }
}

async function importBackup() {
  if (backupBusy.value) {
    return;
  }

  backupBusy.value = true;

  try {
    const selected = await openDialog({
      multiple: false,
      filters: [{
        name: 'JSON',
        extensions: ['json'],
      }],
    });

    if (!selected || Array.isArray(selected)) {
      return;
    }

    const bytes = await invoke<number[]>('read_file_binary', { path: selected });
    const bundle = parseSettingsBackupBundle(new TextDecoder().decode(new Uint8Array(bytes)));
    const summary = summarizeSettingsBackup(bundle);

    const confirmed = await confirm(
      t('settings.stats.backupImportConfirm', {
        exportedAt: summary.exportedAt,
        sections: summary.settingsSectionCount,
        extensions: summary.hasExtensionSettings ? 'yes' : 'no',
        skippedTabs: summary.skippedTabCount,
        skippedFavorites: summary.skippedFavoriteCount,
      }),
      {
        title: t('settings.stats.backupImportTitle'),
        kind: 'warning',
      },
    );

    if (!confirmed) {
      return;
    }

    // Safety net: snapshot the current settings next to the stores
    // before overwriting, so a bad import can be undone by importing
    // it back. Tabs on this machine are never touched by import.
    const userDataDir = userPathsStore.customPaths.appUserDataDir;
    const snapshot = createSettingsBackupBundle(await readCurrentStores(), await getVersion());
    await writeTextFile(
      `${userDataDir}/pre-import-${settingsBackupFileName()}`,
      JSON.stringify(snapshot, null, 2),
    );

    const paths = storeFilePaths();

    for (const key of Object.keys(bundle.files) as SettingsBackupFileKey[]) {
      await writeTextFile(paths[key], JSON.stringify(bundle.files[key], null, 2));
    }

    toast.success(t('settings.stats.backupImported'));

    // Stores hold in-memory state; reload so every store re-reads the
    // imported files instead of overwriting them on its next save.
    setTimeout(() => window.location.reload(), 600);
  }
  catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    toast.error(
      message.startsWith('invalid-backup') || message.startsWith('unsupported-backup')
        ? t('settings.stats.backupInvalid')
        : message,
    );
  }
  finally {
    backupBusy.value = false;
  }
}
</script>

<template>
  <SettingsItem
    :title="t('settings.stats.title')"
    :description="t('settings.stats.description')"
    :icon="DatabaseIcon"
  >
    <div class="user-data__actions">
      <Button
        variant="outline"
        :disabled="backupBusy"
        @click="exportBackup"
      >
        <DownloadIcon class="user-data__button-icon" />
        {{ t('settings.stats.backupExport') }}
      </Button>
      <Button
        variant="outline"
        :disabled="backupBusy"
        @click="importBackup"
      >
        <UploadIcon class="user-data__button-icon" />
        {{ t('settings.stats.backupImport') }}
      </Button>
      <Button
        variant="outline"
        @click="navigateToUserDataDirectory"
      >
        <FolderOpenIcon class="user-data__button-icon" />
        {{ t('settings.stats.openDataDirectory') }}
      </Button>
    </div>
  </SettingsItem>
</template>

<style scoped>
.user-data__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.user-data__button-icon {
  width: 16px;
  height: 16px;
}
</style>
