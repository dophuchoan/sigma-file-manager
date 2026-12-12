<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { getPathDisplayValue } from '@/utils/normalize-path';

const props = defineProps<{
  open: boolean;
  programPath: string;
  filePaths: string[];
}>();

const emit = defineEmits<{
  'update:open': [boolean];
  'confirm': [];
}>();

const { t } = useI18n();
</script>

<template>
  <Dialog
    :open="props.open"
    @update:open="emit('update:open', $event)"
  >
    <DialogContent class="executable-drop-confirm-dialog">
      <DialogHeader>
        <DialogTitle>{{ t('fileBrowser.executableDropTitle') }}</DialogTitle>
        <DialogDescription class="executable-drop-confirm-dialog__body">
          <span>{{ t('fileBrowser.executableDropDescription') }}</span>
          <code class="executable-drop-confirm-dialog__path">
            {{ getPathDisplayValue(props.programPath) }}
          </code>
          <span>{{ t('fileBrowser.executableDropFiles', { count: props.filePaths.length }) }}</span>
          <ul class="executable-drop-confirm-dialog__files">
            <li
              v-for="filePath in props.filePaths"
              :key="filePath"
            >
              <code class="executable-drop-confirm-dialog__path">
                {{ getPathDisplayValue(filePath) }}
              </code>
            </li>
          </ul>
        </DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button
          variant="outline"
          @click="emit('update:open', false)"
        >
          {{ t('cancel') }}
        </Button>
        <Button @click="emit('confirm')">
          {{ t('fileBrowser.executableDropRun') }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>

<style scoped>
.executable-drop-confirm-dialog__body {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.executable-drop-confirm-dialog__path {
  padding: 0.125rem 0.375rem;
  border-radius: var(--radius-sm);
  background-color: hsl(var(--muted));
  color: hsl(var(--foreground));
  font-family: var(--font-mono);
  font-size: 0.875em;
  overflow-wrap: anywhere;
}

.executable-drop-confirm-dialog__files {
  display: flex;
  max-height: 180px;
  flex-direction: column;
  padding: 0;
  margin: 0;
  gap: 0.25rem;
  list-style: none;
  overflow-y: auto;
}
</style>
