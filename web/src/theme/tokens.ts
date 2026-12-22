import type { SourceFile, ThemeMode } from "../types";

interface RainbowSlot {
  accentLight: string;
  accentDark: string;
  bgRestLight: string;
  bgRestDark: string;
  bgActiveLight: string;
  bgActiveDark: string;
  noteBgLight: string;
  noteBgDark: string;
  badgeSolidLight: string;
  badgeSolidDark: string;
}

/**
 * 8 high-contrast pastel rainbow slots ordered to alternate warm/cool so no two
 * adjacent groups or code blocks ever look alike in Light mode, Dark mode, or minimap.
 */
const RAINBOW_SLOTS: RainbowSlot[] = [
  {
    // 0: Rose
    accentLight: "#e11d48",
    accentDark: "#fb7185",
    bgRestLight: "#ffe4e8",
    bgRestDark: "rgba(244, 63, 94, 0.11)",
    bgActiveLight: "#ffd3dc",
    bgActiveDark: "rgba(244, 63, 94, 0.175)",
    noteBgLight: "#fff1f3",
    noteBgDark: "#26141b",
    badgeSolidLight: "#be123c",
    badgeSolidDark: "#e11d48",
  },
  {
    // 1: Blue
    accentLight: "#2563eb",
    accentDark: "#60a5fa",
    bgRestLight: "#e3efff",
    bgRestDark: "rgba(59, 130, 246, 0.11)",
    bgActiveLight: "#d2e5ff",
    bgActiveDark: "rgba(59, 130, 246, 0.175)",
    noteBgLight: "#eff6ff",
    noteBgDark: "#131d2e",
    badgeSolidLight: "#1d4ed8",
    badgeSolidDark: "#2563eb",
  },
  {
    // 2: Amber
    accentLight: "#d97706",
    accentDark: "#fbbf24",
    bgRestLight: "#fef3d1",
    bgRestDark: "rgba(245, 158, 11, 0.11)",
    bgActiveLight: "#fde7ad",
    bgActiveDark: "rgba(245, 158, 11, 0.175)",
    noteBgLight: "#fffbeb",
    noteBgDark: "#241d10",
    badgeSolidLight: "#b45309",
    badgeSolidDark: "#d97706",
  },
  {
    // 3: Emerald
    accentLight: "#16a34a",
    accentDark: "#4ade80",
    bgRestLight: "#dff7e8",
    bgRestDark: "rgba(34, 197, 94, 0.105)",
    bgActiveLight: "#cbf0da",
    bgActiveDark: "rgba(34, 197, 94, 0.17)",
    noteBgLight: "#f0fdf4",
    noteBgDark: "#11221a",
    badgeSolidLight: "#15803d",
    badgeSolidDark: "#16a34a",
  },
  {
    // 4: Violet
    accentLight: "#7c3aed",
    accentDark: "#a78bfa",
    bgRestLight: "#ede7ff",
    bgRestDark: "rgba(139, 92, 246, 0.115)",
    bgActiveLight: "#e0d6ff",
    bgActiveDark: "rgba(139, 92, 246, 0.18)",
    noteBgLight: "#f5f3ff",
    noteBgDark: "#1c1730",
    badgeSolidLight: "#6d28d9",
    badgeSolidDark: "#7c3aed",
  },
  {
    // 5: Cyan
    accentLight: "#0891b2",
    accentDark: "#22d3ee",
    bgRestLight: "#dcf6fa",
    bgRestDark: "rgba(6, 182, 212, 0.105)",
    bgActiveLight: "#c7eff5",
    bgActiveDark: "rgba(6, 182, 212, 0.17)",
    noteBgLight: "#ecfeff",
    noteBgDark: "#102229",
    badgeSolidLight: "#0e7490",
    badgeSolidDark: "#0891b2",
  },
  {
    // 6: Coral / Orange
    accentLight: "#ea580c",
    accentDark: "#fb923c",
    bgRestLight: "#ffedd5",
    bgRestDark: "rgba(249, 115, 22, 0.11)",
    bgActiveLight: "#fed7aa",
    bgActiveDark: "rgba(249, 115, 22, 0.175)",
    noteBgLight: "#fff7ed",
    noteBgDark: "#271811",
    badgeSolidLight: "#c2410c",
    badgeSolidDark: "#ea580c",
  },
  {
    // 7: Teal
    accentLight: "#0f766e",
    accentDark: "#2dd4bf",
    bgRestLight: "#def7f4",
    bgRestDark: "rgba(20, 184, 166, 0.105)",
    bgActiveLight: "#c9f0eb",
    bgActiveDark: "rgba(20, 184, 166, 0.165)",
    noteBgLight: "#f0fdfa",
    noteBgDark: "#112423",
    badgeSolidLight: "#115e59",
    badgeSolidDark: "#0d9488",
  },
];

export interface BlockColor {
  accent: string;
  bgRest: string;
  bgActive: string;
  noteBg: string;
  badgeSolid: string;
}

function getBlockColorByIndex(index: number, mode: ThemeMode): BlockColor {
  const slot = RAINBOW_SLOTS[((index % RAINBOW_SLOTS.length) + RAINBOW_SLOTS.length) % RAINBOW_SLOTS.length];
  const isDark = mode === "dark";
  return {
    accent: isDark ? slot.accentDark : slot.accentLight,
    bgRest: isDark ? slot.bgRestDark : slot.bgRestLight,
    bgActive: isDark ? slot.bgActiveDark : slot.bgActiveLight,
    noteBg: isDark ? slot.noteBgDark : slot.noteBgLight,
    badgeSolid: isDark ? slot.badgeSolidDark : slot.badgeSolidLight,
  };
}

/**
 * Assign each business group in a file its own distinct rainbow color automatically.
 */
export function buildFileGroupColors(file: SourceFile, mode: ThemeMode): Map<string, BlockColor> {
  const map = new Map<string, BlockColor>();
  (file.groups ?? []).forEach((g, idx) => {
    map.set(g.id, getBlockColorByIndex(idx, mode));
  });
  return map;
}

/**
 * Assign block colors within a file:
 * - If the file defines `groups[]`, blocks in the same group automatically share that group's
 *   rainbow color (when groups are selected, shared blocks take the selected group's color).
 *   Any ungrouped blocks cycle through the remaining rainbow slots.
 * - If the file has no `groups[]`, each block gets its own distinct rainbow color top-to-bottom.
 */
export function buildFileBlockColors(
  file: SourceFile,
  mode: ThemeMode,
  selectedGroupIds?: string[]
): Map<string, BlockColor> {
  const map = new Map<string, BlockColor>();
  const sorted = [...file.blocks].sort((a, b) => a.start_line - b.start_line);
  const groups = file.groups ?? [];

  if (groups.length === 0) {
    sorted.forEach((blk, idx) => {
      map.set(blk.id, getBlockColorByIndex(idx, mode));
    });
    return map;
  }

  const groupColors = buildFileGroupColors(file, mode);
  const selectedSet =
    selectedGroupIds && selectedGroupIds.length > 0 ? new Set(selectedGroupIds) : null;

  // Priority 1: blocks belonging to currently selected group(s) take that selected group's color
  if (selectedSet) {
    for (const g of groups) {
      if (!selectedSet.has(g.id)) continue;
      const col = groupColors.get(g.id);
      if (!col) continue;
      for (const bid of g.block_ids) {
        if (!map.has(bid)) map.set(bid, col);
      }
    }
  }

  // Priority 2: remaining grouped blocks take their first declared group's color
  for (const g of groups) {
    const col = groupColors.get(g.id);
    if (!col) continue;
    for (const bid of g.block_ids) {
      if (!map.has(bid)) map.set(bid, col);
    }
  }

  // Priority 3: ungrouped blocks cycle through subsequent rainbow slots
  let ungroupedIdx = groups.length;
  for (const blk of sorted) {
    if (!map.has(blk.id)) {
      map.set(blk.id, getBlockColorByIndex(ungroupedIdx++, mode));
    }
  }
  return map;
}
