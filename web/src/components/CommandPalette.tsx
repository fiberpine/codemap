import React, { useEffect, useMemo, useRef, useState } from "react";
import { SEARCH_TAB_ID, type CodeMapManifest, type JumpTarget, type ThemeMode, type ViewMode } from "../types";
import type { BlockColor } from "../theme/tokens";
import { basename } from "../utils/fileTree";
import {
  IconCheck,
  IconChevronDown,
  IconFile,
  IconLayers,
  IconMessage,
  IconMoon,
  IconRoute,
  IconSearch,
  IconSun,
} from "./Icons";

type PaletteKind = "all" | "文件" | "代码块" | "导览" | "命令";

interface PaletteEntry {
  id: string;
  group: Exclude<PaletteKind, "all"> | "行号" | "检索";
  title: string;
  inlineMeta?: string;
  rightMeta?: string;
  accentColor?: string;
  badge?: string;
  /** Short identifier text eligible for fuzzy subsequence match (e.g. path, id, short label). */
  fuzzyTarget: string;
  /** Broader searchable text matched via exact substring (e.g. summary, description). */
  keywords: string;
  run: () => void;
}

interface CommandPaletteProps {
  manifest: CodeMapManifest;
  embeddedFiles: Map<string, string>;
  blockColorsByFile: Map<string, Map<string, BlockColor>>;
  openTabs: string[];
  activeFilePath: string | null;
  initialQuery?: string;
  view: ViewMode;
  theme: ThemeMode;
  onJump: (target: JumpTarget) => void;
  onSelectTour: (tourId: string | null) => void;
  onOpenGlobalSearch: (prefillQuery?: string) => void;
  onOpenReviewPopover: () => void;
  onChangeView: (view: ViewMode) => void;
  onToggleTheme: () => void;
  onToggleTree: () => void;
  onFoldAll: () => void;
  onUnfoldAll: () => void;
  onClose: () => void;
}

const PALETTE_KINDS: Array<{ id: PaletteKind; label: string }> = [
  { id: "all", label: "全部" },
  { id: "文件", label: "文件" },
  { id: "代码块", label: "代码块" },
  { id: "导览", label: "导览" },
  { id: "命令", label: "命令" },
];

/** Subsequence fuzzy match (e.g. "pg" matches "proxy.go", "rtr" matches "router.go"). */
function fuzzyMatches(haystack: string, needle: string): boolean {
  if (!needle) return true;
  if (haystack.includes(needle)) return true;
  let hi = 0;
  for (let ni = 0; ni < needle.length; ni++) {
    const idx = haystack.indexOf(needle[ni], hi);
    if (idx === -1) return false;
    hi = idx + 1;
  }
  return true;
}

/** Match a token against short primary identifiers (substring or subsequence) or full keywords (substring). */
function entryMatchesToken(entry: PaletteEntry, tok: string): boolean {
  const fz = entry.fuzzyTarget.toLowerCase();
  if (fz.includes(tok)) return true;
  if (entry.keywords.toLowerCase().includes(tok)) return true;
  return fuzzyMatches(fz, tok);
}

/** Rank exact identifier matches above description/subsequence matches. */
function entryMatchScore(entry: PaletteEntry, q: string): number {
  const title = entry.title.toLowerCase();
  const fz = entry.fuzzyTarget.toLowerCase();
  if (title.startsWith(q)) return 4;
  if (title.includes(q)) return 3;
  if (fz.includes(q)) return 2;
  if (entry.keywords.toLowerCase().includes(q)) return 1;
  return 0;
}
/**
 * Antigravity-styled Quick Open & Go-to-Anything Modal (Ctrl+P / Ctrl+Shift+P / Ctrl+G):
 * - Recently opened files first (with "当前" / "已打开" hints)
 * - `:143` or `router:240` -> Go to Line with live source line preview
 * - `@` -> Current file block outline with rainbow dots
 * - `>` -> Command palette actions
 * - 1-click handoff to Ctrl+Shift+F for full-text content search
 */
export const CommandPalette: React.FC<CommandPaletteProps> = ({
  manifest,
  embeddedFiles,
  blockColorsByFile,
  openTabs,
  activeFilePath,
  initialQuery = "",
  view,
  theme,
  onJump,
  onSelectTour,
  onOpenGlobalSearch,
  onOpenReviewPopover,
  onChangeView,
  onToggleTheme,
  onToggleTree,
  onFoldAll,
  onUnfoldAll,
  onClose,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [kind, setKind] = useState<PaletteKind>("all");
  const [kindMenuOpen, setKindMenuOpen] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState(0);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const kindMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  useEffect(() => {
    const onDocDown = (e: MouseEvent) => {
      if (kindMenuOpen && kindMenuRef.current && !kindMenuRef.current.contains(e.target as Node)) {
        setKindMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocDown);
    return () => document.removeEventListener("mousedown", onDocDown);
  }, [kindMenuOpen]);

  const activeFile = useMemo(
    () =>
      (activeFilePath ? manifest.files.find((f) => f.path === activeFilePath) : undefined) ??
      manifest.files[0] ??
      null,
    [manifest.files, activeFilePath]
  );

  const openFileSet = useMemo(
    () => new Set(openTabs.filter((t) => t !== SEARCH_TAB_ID)),
    [openTabs]
  );

  const linePreviewFor = (filePath: string, lineNum: number): string => {
    const content = embeddedFiles.get(filePath);
    if (!content) return "";
    const lines = content.split("\n");
    const clamped = Math.max(1, Math.min(lines.length, lineNum));
    return (lines[clamped - 1] ?? "").trim();
  };

  const lineCountFor = (filePath: string): number => {
    const content = embeddedFiles.get(filePath);
    if (content) return Math.max(1, content.split("\n").length);
    return manifest.files.find((f) => f.path === filePath)?.line_count ?? 1;
  };

  const commandEntries = useMemo<PaletteEntry[]>(() => {
    const cmds: PaletteEntry[] = [
      {
        id: "cmd:global-search",
        group: "命令",
        title: "跨文件全文检索",
        inlineMeta: "在源码、块说明与批注中搜索文本",
        rightMeta: "Ctrl+Shift+F",
        fuzzyTarget: "跨文件全文检索 search grep find",
        keywords: "全局 搜索 检索 在源码、块说明与批注中搜索文本",
        run: () => onOpenGlobalSearch(),
      },
      {
        id: "cmd:comments",
        group: "命令",
        title: "打开批注清单与导出",
        inlineMeta: "查看、导出 .json/.md 或复制 Prompt",
        fuzzyTarget: "打开批注清单与导出 comment review export",
        keywords: "批注 导出 prompt 查看",
        run: onOpenReviewPopover,
      },
    ];

    if (manifest.diagrams.length > 0) {
      cmds.push({
        id: "cmd:view",
        group: "命令",
        title: view === "code" ? "切换到图解视图" : "切换到代码精读视图",
        rightMeta: view === "code" ? "g d" : "g c",
        fuzzyTarget: "切换视图图解代码 diagrams mermaid code",
        keywords: "视图 图解 代码 流程图",
        run: () => onChangeView(view === "code" ? "diagrams" : "code"),
      });
    }
    cmds.push(
      {
        id: "cmd:theme",
        group: "命令",
        title: theme === "dark" ? "切换为浅色主题" : "切换为深色主题",
        fuzzyTarget: "切换主题 theme light dark",
        keywords: "主题 深色 浅色",
        run: onToggleTheme,
      },
      {
        id: "cmd:tree",
        group: "命令",
        title: "展开 / 收起左侧文件树",
        rightMeta: "Ctrl+B",
        fuzzyTarget: "展开收起文件树 tree sidebar files",
        keywords: "文件树 侧栏",
        run: onToggleTree,
      }
    );
    if (view === "code") {
      cmds.push(
        {
          id: "cmd:fold",
          group: "命令",
          title: "折叠当前文件全部代码块",
          fuzzyTarget: "折叠代码块 fold collapse",
          keywords: "折叠 全部",
          run: onFoldAll,
        },
        {
          id: "cmd:unfold",
          group: "命令",
          title: "展开当前文件全部代码块",
          fuzzyTarget: "展开代码块 unfold expand",
          keywords: "展开 全部",
          run: onUnfoldAll,
        }
      );
    }
    return cmds;
  }, [
    manifest.diagrams.length,
    view,
    theme,
    onOpenGlobalSearch,
    onOpenReviewPopover,
    onChangeView,
    onToggleTheme,
    onToggleTree,
    onFoldAll,
    onUnfoldAll,
  ]);

  const fileEntries = useMemo<PaletteEntry[]>(() => {
    const ordered = [...manifest.files].sort((a, b) => {
      const aCur = a.path === activeFilePath ? 2 : openFileSet.has(a.path) ? 1 : 0;
      const bCur = b.path === activeFilePath ? 2 : openFileSet.has(b.path) ? 1 : 0;
      return bCur - aCur;
    });
    return ordered.map((file) => ({
      id: `file:${file.path}`,
      group: "文件",
      title: basename(file.path),
      inlineMeta: file.path !== basename(file.path) ? file.path : file.summary,
      badge:
        file.path === activeFilePath
          ? "当前"
          : openFileSet.has(file.path)
            ? "已打开"
            : undefined,
      rightMeta: `${file.blocks.length} 块`,
      fuzzyTarget: `${basename(file.path)} ${file.path}`,
      keywords: `file ${file.path} ${file.summary ?? ""}`,
      run: () =>
        onJump({
          file_path: file.path,
          block_id: file.blocks[0]?.id,
          line: file.blocks[0]?.start_line ?? 1,
        }),
    }));
  }, [manifest.files, activeFilePath, openFileSet, onJump]);

  const tourEntries = useMemo<PaletteEntry[]>(
    () =>
      manifest.tours.map((tour) => ({
        id: `tour:${tour.id}`,
        group: "导览",
        title: tour.label,
        inlineMeta: tour.title && tour.title !== tour.label ? tour.title : tour.description,
        rightMeta: `${tour.steps.length} 步`,
        fuzzyTarget: `${tour.label} ${tour.title ?? ""}`,
        keywords: `tour 导览 ${tour.label} ${tour.title ?? ""} ${tour.description ?? ""}`,
        run: () => onSelectTour(tour.id),
      })),
    [manifest.tours, onSelectTour]
  );

  const blockEntries = useMemo<PaletteEntry[]>(() => {
    const out: PaletteEntry[] = [];
    for (const file of manifest.files) {
      const fColors = blockColorsByFile.get(file.path);
      for (const b of file.blocks) {
        out.push({
          id: `blk:${file.path}::${b.id}`,
          group: "代码块",
          title: `${b.id} · ${b.title}`,
          inlineMeta: basename(file.path),
          rightMeta: `L${b.start_line}–L${b.end_line}`,
          accentColor: fColors?.get(b.id)?.accent,
          fuzzyTarget: `${b.id} ${basename(file.path)}`,
          keywords: `${b.id} ${b.title} ${b.summary} ${file.path}`,
          run: () =>
            onJump({
              file_path: file.path,
              block_id: b.id,
              line: b.start_line,
            }),
        });
      }
    }
    return out;
  }, [manifest.files, blockColorsByFile, onJump]);

  const results = useMemo<PaletteEntry[]>(() => {
    const raw = query.trim();

    // Mode 1: `>` Command Palette prefix
    if (raw.startsWith(">")) {
      const sub = raw.slice(1).trim().toLowerCase();
      if (!sub) return commandEntries;
      return commandEntries.filter((c) => entryMatchesToken(c, sub));
    }

    // Mode 2: `@` Current File Block Outline prefix
    if (raw.startsWith("@")) {
      if (!activeFile) return [];
      const sub = raw.slice(1).trim().toLowerCase();
      const fColors = blockColorsByFile.get(activeFile.path);
      return activeFile.blocks
        .filter((b) => {
          if (!sub) return true;
          const idLow = b.id.toLowerCase();
          const fullLow = `${b.id} ${b.title} ${b.summary}`.toLowerCase();
          return fullLow.includes(sub) || fuzzyMatches(idLow, sub);
        })
        .map<PaletteEntry>((b) => ({
          id: `curblk:${b.id}`,
          group: "代码块",
          title: `${b.id} · ${b.title}`,
          inlineMeta: basename(activeFile.path),
          rightMeta: `L${b.start_line}–L${b.end_line}`,
          accentColor: fColors?.get(b.id)?.accent,
          fuzzyTarget: b.id,
          keywords: "",
          run: () =>
            onJump({
              file_path: activeFile.path,
              block_id: b.id,
              line: b.start_line,
            }),
        }));
    }

    // Mode 3: `:line` or `file:line` Go to Line with live code line preview
    const lineMatch = raw.match(/^([^:]*):(\d*)$/);
    if (lineMatch) {
      const filePart = lineMatch[1].trim().toLowerCase();
      const lineDigits = lineMatch[2];
      const candidates = filePart
        ? manifest.files.filter((f) => fuzzyMatches(f.path.toLowerCase(), filePart))
        : activeFile
          ? [activeFile]
          : [];

      return candidates.slice(0, 8).map<PaletteEntry>((f) => {
        const total = lineCountFor(f.path);
        const targetLine = lineDigits ? Math.max(1, Math.min(total, Number(lineDigits))) : 1;
        const preview = lineDigits ? linePreviewFor(f.path, targetLine) : `共 ${total} 行，输入行号回车直达`;
        return {
          id: `goto:${f.path}:${targetLine}`,
          group: "行号",
          title: lineDigits
            ? `跳转到 ${basename(f.path)} 第 ${targetLine} 行`
            : `输入 ${basename(f.path)} 的目标行号 (1–${total})`,
          inlineMeta: preview || undefined,
          rightMeta: `L${targetLine} / ${total}`,
          fuzzyTarget: "",
          keywords: "",
          run: () => onJump({ file_path: f.path, line: targetLine }),
        };
      });
    }

    // Mode 4: Empty query -> Recently opened & structured quick navigation
    if (!raw) {
      if (kind === "文件") return fileEntries;
      if (kind === "代码块") return blockEntries.slice(0, 50);
      if (kind === "导览") return tourEntries;
      if (kind === "命令") return commandEntries;
      return [...fileEntries.slice(0, 8), ...tourEntries.slice(0, 4)];
    }

    // Mode 5: Fuzzy search across files, blocks, tours, commands + handoff to Ctrl+Shift+F
    const q = raw.toLowerCase();
    const tokens = q.split(/\s+/).filter(Boolean);
    const pool =
      kind === "文件"
        ? fileEntries
        : kind === "代码块"
          ? blockEntries
          : kind === "导览"
            ? tourEntries
            : kind === "命令"
              ? commandEntries
              : [...fileEntries, ...blockEntries, ...tourEntries, ...commandEntries];

    const matched = pool
      .filter((entry) => tokens.every((tok) => entryMatchesToken(entry, tok)))
      .sort((a, b) => entryMatchScore(b, q) - entryMatchScore(a, q))
      .slice(0, 36);

    // 1-click handoff to full-text content grep (Ctrl+Shift+F)
    matched.push({
      id: `handoff:${raw}`,
      group: "检索",
      title: `在全部源码中全文检索 "${raw}"`,
      inlineMeta: "切换到搜索标签页",
      rightMeta: "Ctrl+Shift+F",
      fuzzyTarget: "",
      keywords: "",
      run: () => onOpenGlobalSearch(raw),
    });

    return matched;
  }, [
    query,
    kind,
    activeFile,
    blockColorsByFile,
    manifest.files,
    fileEntries,
    blockEntries,
    tourEntries,
    commandEntries,
    onJump,
    onOpenGlobalSearch,
  ]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query, kind]);

  const execute = (entry: PaletteEntry | undefined) => {
    if (!entry) return;
    onClose();
    entry.run();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (kindMenuOpen) {
        setKindMenuOpen(false);
        return;
      }
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIdx((i) => Math.min(results.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIdx((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      execute(results[selectedIdx]);
    }
  };

  const setPrefix = (prefix: ":" | "@" | ">") => {
    setKind("all");
    setQuery(prefix);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    });
  };

  const renderGroupIcon = (entry: PaletteEntry) => {
    if (entry.accentColor) {
      return (
        <span className="cm-search-cat-dot" style={{ backgroundColor: entry.accentColor }} />
      );
    }
    switch (entry.group) {
      case "文件":
        return <IconFile size={14} />;
      case "导览":
        return <IconRoute size={14} />;
      case "代码块":
        return <IconLayers size={14} />;
      case "检索":
        return <IconSearch size={14} />;
      case "行号":
        return <span className="cm-palette-prefix-ico">:</span>;
      default:
        if (entry.id === "cmd:comments") return <IconMessage size={14} />;
        return theme === "dark" ? <IconSun size={14} /> : <IconMoon size={14} />;
    }
  };

  const trimmed = query.trim();
  const modePillLabel = trimmed.startsWith(">")
    ? "命令"
    : trimmed.startsWith("@")
      ? "当前块"
      : /^[^:]*:\d*$/.test(trimmed)
        ? "行号"
        : (PALETTE_KINDS.find((k) => k.id === kind)?.label ?? "全部");

  return (
    <div className="cm-palette-backdrop" onClick={onClose}>
      <div
        className="cm-palette"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        role="dialog"
        aria-label="快速跳转"
      >
        <div className="cm-search-bar-row">
          <div className="cm-search-kind-wrap" ref={kindMenuRef}>
            <button
              type="button"
              className={`cm-search-kind-btn${kindMenuOpen ? " is-open" : ""}`}
              onClick={() => setKindMenuOpen((o) => !o)}
              aria-haspopup="menu"
              aria-expanded={kindMenuOpen}
            >
              <span>{modePillLabel}</span>
              <IconChevronDown size={12} />
            </button>

            {kindMenuOpen && (
              <div className="cm-search-kind-menu" role="menu">
                {PALETTE_KINDS.map((k) => {
                  const active = kind === k.id && !/^[>@:]/.test(trimmed);
                  return (
                    <button
                      key={k.id}
                      type="button"
                      role="menuitem"
                      className={`cm-search-kind-item${active ? " is-active" : ""}`}
                      onClick={() => {
                        setKind(k.id);
                        if (/^[>@:]/.test(query.trim())) setQuery("");
                        setKindMenuOpen(false);
                        inputRef.current?.focus();
                      }}
                    >
                      <span className="cm-search-kind-label">{k.label}</span>
                      <span className="cm-search-kind-check">
                        {active && <IconCheck size={12} />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <input
            ref={inputRef}
            type="text"
            className="cm-search-bar-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="输入文件名、代码块、:行号、@当前块 或 >命令…"
          />
        </div>

        <div className="cm-palette-list">
          {results.length === 0 ? (
            <div className="cm-palette-empty">未找到匹配项</div>
          ) : (
            results.map((entry, idx) => (
              <button
                key={entry.id}
                type="button"
                className={`cm-flat-row${idx === selectedIdx ? " is-selected" : ""}${
                  entry.group === "检索" ? " is-handoff" : ""
                }`}
                onMouseEnter={() => setSelectedIdx(idx)}
                onClick={() => execute(entry)}
              >
                <span className="cm-flat-row-ico">{renderGroupIcon(entry)}</span>
                <span className="cm-flat-row-title">{entry.title}</span>
                {entry.badge && <span className="cm-palette-badge">{entry.badge}</span>}
                {entry.inlineMeta && (
                  <span className="cm-flat-row-meta">{entry.inlineMeta}</span>
                )}
                {entry.rightMeta && (
                  <span className="cm-flat-row-right cm-tabular">{entry.rightMeta}</span>
                )}
              </button>
            ))
          )}
        </div>

        {/* Clickable VS Code quick-prefix hint bar */}
        <div className="cm-palette-foot">
          <div className="cm-palette-foot-modes">
            <button type="button" className="cm-palette-mode-btn" onClick={() => setPrefix(":")}>
              <kbd>:</kbd> 跳行号
            </button>
            <button type="button" className="cm-palette-mode-btn" onClick={() => setPrefix("@")}>
              <kbd>@</kbd> 当前文件块
            </button>
            <button type="button" className="cm-palette-mode-btn" onClick={() => setPrefix(">")}>
              <kbd>&gt;</kbd> 命令面板
            </button>
          </div>
          <span className="cm-palette-foot-keys">↑↓ 选择 · Enter 确认 · Esc 关闭</span>
        </div>
      </div>
    </div>
  );
};
