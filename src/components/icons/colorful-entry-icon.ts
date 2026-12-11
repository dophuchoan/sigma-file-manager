// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { defineComponent, h, type Component, type PropType } from 'vue';

/**
 * OneCommander-style colorful entry icons for the built-in default icon
 * theme: solid amber folders and saturated file-category badges that stay
 * readable at 14-18px on dark background-image themes and light themes
 * alike. System and extension icon themes are untouched; this only
 * replaces the thin monochrome outline fallback.
 */
export type EntryIconCategory
  = | 'folder'
    | 'image'
    | 'video'
    | 'audio'
    | 'archive'
    | 'code'
    | 'document'
    | 'executable'
    | 'text'
    | 'generic';

const CATEGORY_EXTENSIONS: Record<Exclude<EntryIconCategory, 'folder' | 'generic'>, string[]> = {
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'ico', 'tif', 'tiff', 'avif', 'heic', 'psd', 'ai'],
  video: ['mp4', 'mkv', 'avi', 'mov', 'webm', 'wmv', 'flv', 'm4v', 'mpg', 'mpeg', 'ts'],
  audio: ['mp3', 'wav', 'flac', 'ogg', 'aac', 'm4a', 'wma', 'opus'],
  archive: ['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'zst', 'iso', 'dmg'],
  code: [
    'js', 'ts', 'tsx', 'jsx', 'vue', 'py', 'rs', 'go', 'java', 'c', 'cpp', 'h', 'hpp',
    'cs', 'php', 'rb', 'swift', 'kt', 'html', 'css', 'scss', 'json', 'xml', 'yml',
    'yaml', 'toml', 'sh', 'ps1', 'sql',
  ],
  document: ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'rtf', 'epub'],
  executable: ['exe', 'msi', 'dll', 'bat', 'cmd', 'com', 'app', 'deb', 'rpm', 'apk'],
  text: ['txt', 'md', 'log', 'ini', 'cfg', 'conf', 'csv', 'tsv'],
};

export function getEntryIconCategory(
  isDirectory: boolean,
  extension?: string | null,
): EntryIconCategory {
  if (isDirectory) {
    return 'folder';
  }

  const normalized = extension?.toLowerCase().replace(/^\./, '');

  if (!normalized) {
    return 'generic';
  }

  for (const [category, extensions] of Object.entries(CATEGORY_EXTENSIONS)) {
    if (extensions.includes(normalized)) {
      return category as EntryIconCategory;
    }
  }

  return 'generic';
}

const CATEGORY_COLORS: Record<Exclude<EntryIconCategory, 'folder'>, {
  fill: string;
  dark: string;
}> = {
  image: {
    fill: '#22c55e',
    dark: '#15803d',
  },
  video: {
    fill: '#ef4444',
    dark: '#b91c1c',
  },
  audio: {
    fill: '#a855f7',
    dark: '#7e22ce',
  },
  archive: {
    fill: '#f59e0b',
    dark: '#b45309',
  },
  code: {
    fill: '#3b82f6',
    dark: '#1d4ed8',
  },
  document: {
    fill: '#f97316',
    dark: '#c2410c',
  },
  executable: {
    fill: '#06b6d4',
    dark: '#0e7490',
  },
  text: {
    fill: '#64748b',
    dark: '#334155',
  },
  generic: {
    fill: '#94a3b8',
    dark: '#475569',
  },
};

function folderIcon(size: number) {
  return h('svg', {
    'width': size,
    'height': size,
    'viewBox': '0 0 24 24',
    'fill': 'none',
    'aria-hidden': 'true',
  }, [
    // Back panel + tab, darker amber for contrast.
    h('path', {
      'd': 'M2.5 5.5A1.5 1.5 0 0 1 4 4h5l2.2 2.6h8.3A1.5 1.5 0 0 1 21 8.1v1.4H2.5v-4Z',
      'fill': '#d97706',
      'stroke': '#92400e',
      'stroke-width': 0.8,
    }),
    // Front face, bright filled yellow like OneCommander.
    h('path', {
      'd': 'M2.5 9.5h19l-1.6 8.6a2 2 0 0 1-2 1.6H5.6a2 2 0 0 1-2-1.7L2.5 9.5Z',
      'fill': '#fbbf24',
      'stroke': '#b45309',
      'stroke-width': 0.8,
      'stroke-linejoin': 'round',
    }),
    h('path', {
      d: 'M2.5 9.5h19l-.5 2.7H3L2.5 9.5Z',
      fill: '#fde68a',
      opacity: 0.85,
    }),
  ]);
}

function glyphPaths(category: Exclude<EntryIconCategory, 'folder'>) {
  const white = '#ffffff';

  switch (category) {
    case 'image':
      return [
        h('circle', {
          cx: 9.2,
          cy: 10,
          r: 1.5,
          fill: white,
        }),
        h('path', {
          d: 'M6 17.5 10.4 12l2.6 3 1.8-2 3.2 4.5H6Z',
          fill: white,
        }),
      ];
    case 'video':
      return [h('path', {
        d: 'M9.5 8.2v7.6L16.5 12 9.5 8.2Z',
        fill: white,
      })];
    case 'audio':
      return [
        h('path', {
          d: 'M14.5 6v8.1a3 3 0 1 1-1.6-2.7V8.2l4.6-1V5l-3 1Z',
          fill: white,
        }),
      ];
    case 'archive':
      return [
        h('rect', {
          x: 11.1,
          y: 5,
          width: 1.8,
          height: 2,
          fill: white,
        }),
        h('rect', {
          x: 11.1,
          y: 8,
          width: 1.8,
          height: 2,
          fill: white,
        }),
        h('rect', {
          'x': 10.2,
          'y': 11.4,
          'width': 3.6,
          'height': 4.6,
          'rx': 0.8,
          'fill': 'none',
          'stroke': white,
          'stroke-width': 1.4,
        }),
      ];
    case 'code':
      return [
        h('path', {
          'd': 'm9.6 9-3 3 3 3M14.4 9l3 3-3 3',
          'fill': 'none',
          'stroke': white,
          'stroke-width': 1.9,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        }),
      ];
    case 'executable':
      return [
        h('rect', {
          'x': 7,
          'y': 8,
          'width': 10,
          'height': 7.5,
          'rx': 1,
          'fill': 'none',
          'stroke': white,
          'stroke-width': 1.6,
        }),
        h('path', {
          'd': 'M7 10.6h10',
          'stroke': white,
          'stroke-width': 1.6,
        }),
        h('circle', {
          cx: 8.8,
          cy: 9.3,
          r: 0.7,
          fill: white,
        }),
      ];
    case 'document':
    case 'text':
      return [
        h('path', {
          'd': 'M8 9.5h8M8 12h8M8 14.5h5',
          'stroke': white,
          'stroke-width': 1.7,
          'stroke-linecap': 'round',
        }),
      ];
    default:
      return [h('circle', {
        cx: 12,
        cy: 12.5,
        r: 2.2,
        fill: white,
      })];
  }
}

function fileIcon(size: number, category: Exclude<EntryIconCategory, 'folder'>) {
  const { fill, dark } = CATEGORY_COLORS[category];

  return h('svg', {
    'width': size,
    'height': size,
    'viewBox': '0 0 24 24',
    'fill': 'none',
    'aria-hidden': 'true',
  }, [
    h('path', {
      'd': 'M6 3.5A1.5 1.5 0 0 1 7.5 2h6L19 7.5V20a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 6 20V3.5Z',
      fill,
      'stroke': dark,
      'stroke-width': 0.9,
      'stroke-linejoin': 'round',
    }),
    h('path', {
      d: 'M13.5 2 19 7.5h-4a1.5 1.5 0 0 1-1.5-1.5V2Z',
      fill: '#ffffff',
      opacity: 0.55,
    }),
    ...glyphPaths(category),
  ]);
}

export const ColorfulEntryIcon = defineComponent({
  name: 'ColorfulEntryIcon',
  props: {
    size: {
      type: Number,
      default: 16,
    },
    category: {
      type: String as PropType<EntryIconCategory>,
      default: 'generic',
    },
  },
  setup(props) {
    return () => (props.category === 'folder'
      ? folderIcon(props.size)
      : fileIcon(props.size, props.category));
  },
});

const componentCache = new Map<EntryIconCategory, Component>();

export function getColorfulEntryIconComponent(category: EntryIconCategory): Component {
  let component = componentCache.get(category);

  if (!component) {
    component = defineComponent({
      name: `ColorfulEntryIcon-${category}`,
      props: {
        size: {
          type: Number,
          default: 16,
        },
      },
      setup(props) {
        return () => h(ColorfulEntryIcon, {
          size: props.size,
          category,
        });
      },
    });
    componentCache.set(category, component);
  }

  return component;
}
