<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { Columns2Icon } from '@lucide/vue';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { SettingsItem } from '@/modules/settings';
import { useUserSettingsStore } from '@/stores/storage/user-settings';
import {
  DEFAULT_DUAL_LAYOUT_SETTINGS,
  DUAL_LAYOUT_SETTING_RANGES,
  resolveDualLayoutSettings,
  type DualLayoutSettings,
} from '@/modules/navigator/utils/dual-layout-settings';

const userSettingsStore = useUserSettingsStore();
const { t } = useI18n();

const settings = computed(() => resolveDualLayoutSettings(
  userSettingsStore.userSettings.navigator.dualLayoutSettings,
));

type NumericKey = keyof typeof DUAL_LAYOUT_SETTING_RANGES;
type BooleanKey = 'animationEnabled' | 'ageBadgesEnabled' | 'recursiveAgeEnabled';

const sliders: {
  key: NumericKey;
  labelKey: string;
  unit: string;
  step: number;
}[] = [
  {
    key: 'iconSize',
    labelKey: 'settings.dualLayout.iconSize',
    unit: 'px',
    step: 1,
  },
  {
    key: 'rowHeight',
    labelKey: 'settings.dualLayout.rowHeight',
    unit: 'px',
    step: 1,
  },
  {
    key: 'fontSize',
    labelKey: 'settings.dualLayout.fontSize',
    unit: 'px',
    step: 1,
  },
  {
    key: 'destinationWidth',
    labelKey: 'settings.dualLayout.destinationWidth',
    unit: 'px',
    step: 10,
  },
  {
    key: 'maxAncestorColumns',
    labelKey: 'settings.dualLayout.maxAncestorColumns',
    unit: '',
    step: 1,
  },
  {
    key: 'stripWidth',
    labelKey: 'settings.dualLayout.stripWidth',
    unit: 'px',
    step: 1,
  },
  {
    key: 'animationDurationMs',
    labelKey: 'settings.dualLayout.animationDuration',
    unit: 'ms',
    step: 10,
  },
];

const switches: {
  key: BooleanKey;
  labelKey: string;
}[] = [
  {
    key: 'animationEnabled',
    labelKey: 'settings.dualLayout.animationEnabled',
  },
  {
    key: 'ageBadgesEnabled',
    labelKey: 'settings.dualLayout.ageBadges',
  },
  {
    key: 'recursiveAgeEnabled',
    labelKey: 'settings.dualLayout.recursiveAge',
  },
];

async function update(patch: Partial<DualLayoutSettings>) {
  await userSettingsStore.set('navigator.dualLayoutSettings', {
    ...settings.value,
    ...patch,
  });
}

function sliderValue(key: NumericKey): number[] {
  return [settings.value[key]];
}

function onSlider(key: NumericKey, value: number[] | undefined) {
  if (value && value.length > 0) {
    void update({ [key]: value[0] });
  }
}

async function reset() {
  await userSettingsStore.set(
    'navigator.dualLayoutSettings',
    { ...DEFAULT_DUAL_LAYOUT_SETTINGS },
  );
}
</script>

<template>
  <SettingsItem
    :title="t('settings.dualLayout.title')"
    :icon="Columns2Icon"
  >
    <template #nested>
      <div class="dual-layout-settings">
        <p class="dual-layout-settings__description">
          {{ t('settings.dualLayout.description') }}
        </p>
        <div
          v-for="slider in sliders"
          :key="slider.key"
          class="dual-layout-settings__row"
        >
          <span class="dual-layout-settings__label">{{ t(slider.labelKey) }}</span>
          <Slider
            :model-value="sliderValue(slider.key)"
            :min="DUAL_LAYOUT_SETTING_RANGES[slider.key].min"
            :max="DUAL_LAYOUT_SETTING_RANGES[slider.key].max"
            :step="slider.step"
            class="dual-layout-settings__slider"
            @update:model-value="onSlider(slider.key, $event)"
          />
          <span class="dual-layout-settings__value">
            {{ settings[slider.key] }}{{ slider.unit }}
          </span>
        </div>
        <div
          v-for="toggle in switches"
          :key="toggle.key"
          class="dual-layout-settings__row"
        >
          <span class="dual-layout-settings__label">{{ t(toggle.labelKey) }}</span>
          <Switch
            :model-value="settings[toggle.key]"
            @update:model-value="update({ [toggle.key]: $event })"
          />
        </div>
        <button
          type="button"
          class="dual-layout-settings__reset"
          @click="reset"
        >
          {{ t('settings.dualLayout.reset') }}
        </button>
      </div>
    </template>
  </SettingsItem>
</template>

<style scoped>
.dual-layout-settings {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.dual-layout-settings__description {
  margin: 0;
  color: hsl(var(--muted-foreground));
  font-size: 12px;
}

.dual-layout-settings__row {
  display: flex;
  align-items: center;
  gap: 12px;
}

.dual-layout-settings__label {
  flex: 1;
  font-size: 13px;
}

.dual-layout-settings__slider {
  width: 180px;
  flex-shrink: 0;
}

.dual-layout-settings__value {
  width: 56px;
  flex-shrink: 0;
  color: hsl(var(--muted-foreground));
  font-size: 12px;
  text-align: end;
}

.dual-layout-settings__reset {
  align-self: flex-start;
  padding: 4px 10px;
  border: 1px solid hsl(var(--border));
  border-radius: var(--radius-sm);
  background: none;
  color: inherit;
  cursor: pointer;
  font-size: 12px;
}

.dual-layout-settings__reset:hover {
  background-color: hsl(var(--primary) / 10%);
}
</style>
