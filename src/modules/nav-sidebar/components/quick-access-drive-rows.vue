<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import { ref as vueRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { HardDriveIcon, Loader2Icon, NetworkIcon, UsbIcon } from '@lucide/vue';
import { useDrives } from '@/modules/home/composables/use-drives';
import { mountDevice } from '@/modules/home/utils/mount';
import UbuntuWslIcon from '@/components/icons/ubuntu-wsl-icon.vue';
import toReadableBytes from '@/utils/to-readable-bytes';
import type { DriveInfo } from '@/types/drive-info';

const props = defineProps<{
  activePath?: string;
}>();

const emit = defineEmits<{
  open: [path: string];
}>();

const { t } = useI18n();
// useDrives polls while mounted, so capacity and newly connected
// removable/network drives stay current without a manual refresh.
const { visibleDrives: drives, hideDrive } = useDrives();
const mountingPath = vueRef<string | null>(null);

function driveIcon(drive: DriveInfo) {
  if (drive.drive_type === 'Network') {
    return NetworkIcon;
  }

  return drive.is_removable ? UsbIcon : HardDriveIcon;
}

function driveIconColor(drive: DriveInfo): string {
  if (drive.drive_type === 'Network') {
    return '#34d399';
  }

  return drive.is_removable ? '#a78bfa' : '#38bdf8';
}

function hasSpaceData(drive: DriveInfo): boolean {
  return drive.is_mounted && drive.total_space > 0;
}

function percentUsed(drive: DriveInfo): number {
  return Math.min(100, Math.max(0, drive.percent_used));
}

function capacityBarClass(drive: DriveInfo): string {
  if (percentUsed(drive) >= 90) {
    return 'quick-access-drives__bar-fill--critical';
  }

  if (percentUsed(drive) >= 85) {
    return 'quick-access-drives__bar-fill--warning';
  }

  return '';
}

function spaceText(drive: DriveInfo): string {
  if (!drive.is_mounted) {
    return t('driveNotMounted');
  }

  if (!hasSpaceData(drive)) {
    return drive.mount_point;
  }

  return `${toReadableBytes(drive.available_space, 1)} ${t('freeOf')} ${toReadableBytes(drive.total_space, 1)}`;
}

function isActiveDrive(drive: DriveInfo): boolean {
  const activePath = props.activePath;

  if (!activePath) {
    return false;
  }

  const normalizedActive = activePath.replace(/\\/g, '/').toLowerCase();
  const normalizedDrive = drive.path.replace(/\\/g, '/').toLowerCase().replace(/\/?$/, '/');
  return normalizedActive === normalizedDrive.replace(/\/$/, '')
    || normalizedActive.startsWith(normalizedDrive);
}

async function openDrive(drive: DriveInfo) {
  if (drive.is_mounted) {
    emit('open', drive.path);
    return;
  }

  mountingPath.value = drive.path;

  try {
    const mountPoint = await mountDevice(drive.device_path);

    if (mountPoint) {
      emit('open', mountPoint);
    }
  }
  catch (mountError) {
    console.error('Failed to mount drive:', mountError);
  }
  finally {
    mountingPath.value = null;
  }
}
</script>

<template>
  <div class="quick-access-drive-rows">
    <button
      v-for="drive in drives"
      :key="drive.path"
      type="button"
      class="quick-access-drives__item"
      :class="{ 'quick-access-drives__item--active': isActiveDrive(drive) }"
      :title="drive.path"
      @click="openDrive(drive)"
      @contextmenu.prevent="hideDrive(drive.path)"
    >
      <span
        class="quick-access-drives__icon"
        :style="{ color: driveIconColor(drive) }"
      >
        <Loader2Icon
          v-if="mountingPath === drive.path"
          :size="18"
          class="quick-access-drives__spinner"
        />
        <UbuntuWslIcon
          v-else-if="drive.drive_type === 'WSL'"
          :size="18"
        />
        <component
          v-else
          :is="driveIcon(drive)"
          :size="18"
        />
      </span>
      <span class="quick-access-drives__body">
        <span class="quick-access-drives__row">
          <span class="quick-access-drives__name">{{ drive.name }}</span>
          <span
            v-if="hasSpaceData(drive)"
            class="quick-access-drives__percent"
          >
            {{ Math.round(percentUsed(drive)) }}%
          </span>
        </span>
        <span
          v-if="hasSpaceData(drive)"
          class="quick-access-drives__bar"
          role="progressbar"
          :aria-valuenow="Math.round(percentUsed(drive))"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-label="drive.name"
        >
          <span
            class="quick-access-drives__bar-fill"
            :class="capacityBarClass(drive)"
            :style="{ width: `${percentUsed(drive)}%` }"
          />
        </span>
        <span class="quick-access-drives__space">{{ spaceText(drive) }}</span>
      </span>
    </button>
  </div>
</template>

<style scoped>
.quick-access-drives__item {
  display: flex;
  width: 100%;
  align-items: flex-start;
  padding: 6px 12px 6px 8px;
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: inherit;
  cursor: pointer;
  gap: 8px;
  text-align: left;
}

.quick-access-drives__item:hover {
  background-color: hsl(var(--muted) / 50%);
}

.quick-access-drives__item--active {
  background-color: hsl(var(--primary) / 15%);
}

.quick-access-drives__icon {
  display: inline-flex;
  flex-shrink: 0;
  padding-top: 1px;
}

.quick-access-drives__spinner {
  animation: sigma-ui-spin 0.8s linear infinite;
}

.quick-access-drives__body {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 3px;
}

.quick-access-drives__row {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.quick-access-drives__name {
  overflow: hidden;
  flex: 1;
  font-size: 0.8125rem;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.quick-access-drives__percent {
  flex-shrink: 0;
  color: hsl(var(--muted-foreground));
  font-size: 0.6875rem;
  font-weight: 600;
}

.quick-access-drives__bar {
  display: block;
  overflow: hidden;
  height: 5px;
  border-radius: 999px;
  background-color: hsl(var(--muted-foreground) / 25%);
}

.quick-access-drives__bar-fill {
  display: block;
  height: 100%;
  border-radius: 999px;
  background-color: #38bdf8;
  transition: width 0.3s ease;
}

.quick-access-drives__bar-fill--warning {
  background-color: #fbbf24;
}

.quick-access-drives__bar-fill--critical {
  background-color: #f87171;
}

.quick-access-drives__space {
  color: hsl(var(--muted-foreground));
  font-size: 0.6875rem;
  white-space: nowrap;
}
</style>
