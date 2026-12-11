<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { PencilIcon } from '@lucide/vue';
import QuickAccessItemIcon from './quick-access-item-icon.vue';
import { DirEntryInteractive } from '@/components/dir-entry-interactive';
import { ContextMenuItem } from '@/components/ui/context-menu';
import { getPathDisplayName, getPathDisplayValue } from '@/utils/normalize-path';
import { resolveAliasDisplayName } from '@/utils/alias';

const props = withDefaults(defineProps<{
  path: string;
  isFile: boolean;
  isCurrentDirectoryContext: boolean;
  // OneCommander favorite alias (display only). Only favorites pass
  // aliasEditable; tagged entries keep the folder name.
  alias?: string;
  aliasEditable?: boolean;
}>(), {
  alias: undefined,
  aliasEditable: false,
});

const emit = defineEmits<{
  'open': [];
  'change-alias': [alias: string];
}>();

const { t } = useI18n();

const folderName = computed(() => {
  if (!props.path) {
    return '';
  }

  return getPathDisplayName(props.path, t) || props.path;
});

const itemName = computed(() => resolveAliasDisplayName(props.alias, folderName.value));

const isEditingAlias = ref(false);
const aliasDraft = ref('');
const aliasInputRef = ref<HTMLInputElement | null>(null);

async function startAliasEdit() {
  aliasDraft.value = props.alias ?? folderName.value;
  isEditingAlias.value = true;
  await nextTick();
  aliasInputRef.value?.focus();
  aliasInputRef.value?.select();
}

function commitAliasEdit() {
  if (!isEditingAlias.value) {
    return;
  }

  isEditingAlias.value = false;
  const draft = aliasDraft.value.trim();
  emit('change-alias', draft === folderName.value ? '' : draft);
}

function cancelAliasEdit() {
  isEditingAlias.value = false;
}
</script>

<template>
  <DirEntryInteractive
    :path="props.path"
    :is-file="props.isFile"
    :is-current-directory-context="props.isCurrentDirectoryContext"
  >
    <div
      class="quick-access-panel__item"
      role="button"
      tabindex="0"
      :title="props.alias ? `${folderName} — ${getPathDisplayValue(props.path)}` : undefined"
      @click="emit('open')"
      @keydown.enter.prevent="emit('open')"
      @keydown.space.prevent="emit('open')"
    >
      <QuickAccessItemIcon
        :path="props.path"
        :is-file="props.isFile"
        :size="14"
      />
      <input
        v-if="isEditingAlias"
        ref="aliasInputRef"
        v-model="aliasDraft"
        class="quick-access-panel__alias-input"
        type="text"
        @click.stop
        @mousedown.stop
        @keydown.enter.prevent="commitAliasEdit"
        @keydown.esc.prevent="cancelAliasEdit"
        @keydown.space.stop
        @blur="commitAliasEdit"
      >
      <span
        v-else
        class="quick-access-panel__item-name"
      >{{ itemName }}</span>
    </div>
    <template
      v-if="props.aliasEditable"
      #extra-menu-items
    >
      <ContextMenuItem @select="startAliasEdit">
        <PencilIcon :size="14" />
        {{ t('quickAccess.changeAlias') }}
      </ContextMenuItem>
    </template>
  </DirEntryInteractive>
</template>

<style scoped>
.quick-access-panel__item {
  display: flex;
  width: 100%;
  align-items: center;
  padding: 6px 12px;
  border: none;
  border-radius: var(--radius-sm);
  background: none;
  cursor: pointer;
  gap: 8px;
  text-align: start;
  transition: background-color 0.15s ease;
  user-select: none;
}

.quick-access-panel__item:hover {
  background-color: hsl(var(--foreground) / 5%);
}

.quick-access-panel__alias-input {
  width: 100%;
  min-width: 0;
  flex: 1;
  padding: 1px 4px;
  border: 1px solid hsl(var(--primary) / 60%);
  border-radius: var(--radius-sm);
  background-color: hsl(var(--background));
  color: hsl(var(--foreground));
  font-size: 0.8125rem;
  outline: none;
}

.quick-access-panel__item-name {
  overflow: hidden;
  min-width: 0;
  flex: 1;
  color: hsl(var(--foreground));
  font-size: 0.8125rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>

<style>
.dir-entry-interactive[data-drag-over] > .quick-access-panel__item {
  background-color: var(--drop-target-background);
  outline: var(--drop-target-outline);
  outline-offset: var(--drop-target-outline-offset);
}
</style>
