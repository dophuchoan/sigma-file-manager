<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script lang="ts">
import { ref } from 'vue';

const drivesOpenState = ref<boolean | null>(null);
</script>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { HardDriveIcon } from '@lucide/vue';
import QuickAccessSection from './quick-access-section.vue';
import QuickAccessDriveRows from './quick-access-drive-rows.vue';
import { useDrives } from '@/modules/home/composables/use-drives';

defineProps<{
  activePath?: string;
}>();

const emit = defineEmits<{
  open: [path: string];
}>();

const { t } = useI18n();
const { visibleDrives: drives } = useDrives();

const drivesOpen = computed({
  get: () => drivesOpenState.value ?? true,
  set: (value: boolean) => {
    drivesOpenState.value = value;
  },
});
</script>

<template>
  <QuickAccessSection
    v-model:open="drivesOpen"
    :icon="HardDriveIcon"
    :title="t('drives')"
    :count="drives.length"
    :empty-text="t('placeholders.noDrivesFound')"
    :is-empty="drives.length === 0"
  >
    <QuickAccessDriveRows
      :active-path="activePath"
      @open="emit('open', $event)"
    />
  </QuickAccessSection>
</template>
