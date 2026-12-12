<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import {
  ContextMenuContent,
  type ContextMenuContentEmits,
  type ContextMenuContentProps,
  ContextMenuPortal,
  useForwardPropsEmits,
} from 'reka-ui';

defineOptions({
  inheritAttrs: false,
});

const props = defineProps<ContextMenuContentProps>();
const emits = defineEmits<ContextMenuContentEmits>();

const forwarded = useForwardPropsEmits(props, emits);
</script>

<template>
  <ContextMenuPortal>
    <ContextMenuContent
      v-bind="{ ...forwarded, ...$attrs }"
      class="sigma-ui-context-menu-content"
      :class="$attrs.class"
    >
      <slot />
    </ContextMenuContent>
  </ContextMenuPortal>
</template>

<style>
.sigma-ui-context-menu-content {
  z-index: 200;
  overflow: hidden;
  min-width: 8rem;
  padding: 8px;
  border: 1px solid hsl(var(--border));
  border-radius: var(--radius-md);
  background-color: rgb(255 255 255 / 92%) !important;
  opacity: 1;
  backdrop-filter: none !important;
  box-shadow: var(--shadow-md);
  color: hsl(var(--popover-foreground));
  transform-origin: var(--reka-context-menu-content-transform-origin);
}

.sigma-ui-context-menu-content[data-state="open"] {
  animation: sigma-ui-context-menu-fade-in 150ms ease-out;
}

.sigma-ui-context-menu-content[data-state="closed"] {
  animation: sigma-ui-context-menu-fade-out 100ms ease-in forwards;
}

@keyframes sigma-ui-context-menu-fade-in {
  from {
    opacity: 0;
    transform: scale(0.95);
  }

  to {
    opacity: 1;
    transform: scale(1);
  }
}

@keyframes sigma-ui-context-menu-fade-out {
  from {
    opacity: 1;
    transform: scale(1);
  }

  to {
    opacity: 0;
    transform: scale(0.95);
  }
}

.dark .sigma-ui-context-menu-content {
  background-color: rgb(32 36 43 / 90%) !important;
}
</style>
