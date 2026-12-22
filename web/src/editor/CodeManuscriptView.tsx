import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  Block,
  JumpTarget,
  PendingReveal,
  ReviewComment,
  SourceFile,
  ThemeMode,
} from "../types";
import { createCommentId } from "../types";
import { copyTextToClipboard } from "../storage";
import type { BlockColor } from "../theme/tokens";
import { basename } from "../utils/fileTree";
import { MicroMarkdown } from "../utils/microMarkdown";
import { highlightCodeLines } from "./syntaxHighlighter";
import { CodeMinimap } from "./CodeMinimap";
import { FindBar } from "../components/FindBar";
import {
  buildSearchRegex,
  findAllMatchesInLines,
  highlightMatchesInHtml,
  type SearchOptions,
  type TextSpan,
} from "../utils/search";
import {
  IconArrowUpRight,
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconClose,
  IconCopy,
  IconMessage,
  IconUnfoldVertical,
} from "../components/Icons";

const ALT_L_HINT =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform)
    ? "⌥L"
    : "Alt+L";

export interface TourBlockBadge {
  stepIdx: number;
  stepNum: number;
  total: number;
  isCurrent: boolean;
}

export interface ManuscriptHandle {
  revealLine: (line: number, flashBlockId?: string, instant?: boolean) => void;
  foldAll: () => void;
  unfoldAll: () => void;
  openFind: () => void;
  openFindWithQuery: (query: string, opts?: SearchOptions, focusLine?: number) => void;
  openCommentForBlock: (blockId: string) => void;
}

interface CodeManuscriptViewProps {
  file: SourceFile;
  content: string | null;
  theme: ThemeMode;
  blockColors: Map<string, BlockColor>;
  activeBlockId: string | null;
  highlightedBlockIds: Set<string> | null;
  tourStepByBlockId: Map<string, TourBlockBadge>;
  pendingReveal: PendingReveal | null;
  foldedBlockIds: Set<string>;
  comments: ReviewComment[];
  isNarrow: boolean;
  onActiveBlockChange: (blockId: string | null) => void;
  onJumpTourStep: (stepIdx: number) => void;
  onRevealConsumed: (seq: number) => void;
  onFoldStateChange: (folded: Set<string>) => void;
  onSaveComment: (comment: ReviewComment) => void;
  onDeleteComment: (commentId: string) => void;
  onJumpRef: (target: JumpTarget) => void;
}

type ManuscriptSegment =
  | { kind: "gap"; key: string; startLine: number; endLine: number }
  | { kind: "block"; key: string; block: Block };

interface SelectionInfo {
  startLine: number;
  endLine: number;
  top: number;
  left: number;
}

interface ActiveComposer {
  mode: "new" | "edit";
  commentId?: string;
  scope: "block" | "lines";
  bandKey: string;
  blockId?: string;
  startLine: number;
  endLine: number;
  body: string;
  codeExcerpt?: string;
}

function buildManuscriptSegments(blocks: Block[], totalLines: number): ManuscriptSegment[] {
  if (totalLines <= 0) return [];
  const sorted = [...blocks].sort((a, b) => a.start_line - b.start_line || a.end_line - b.end_line);

  const segments: ManuscriptSegment[] = [];
  let cursor = 1;

  for (const blk of sorted) {
    const start = Math.max(1, Math.min(totalLines, blk.start_line));
    const end = Math.max(start, Math.min(totalLines, blk.end_line));
    if (start < cursor) continue;
    if (start > cursor) {
      segments.push({
        kind: "gap",
        key: `gap-${cursor}-${start - 1}`,
        startLine: cursor,
        endLine: start - 1,
      });
    }
    segments.push({ kind: "block", key: `blk-${blk.id}`, block: blk });
    cursor = Math.max(cursor, end + 1);
  }

  if (cursor <= totalLines) {
    segments.push({
      kind: "gap",
      key: `gap-${cursor}-${totalLines}`,
      startLine: cursor,
      endLine: totalLines,
    });
  }

  return segments;
}

function getLineNumberFromNode(node: Node | null): number | null {
  let cur: Node | null = node;
  while (cur) {
    if (cur instanceof HTMLElement && cur.dataset.line) {
      const n = Number(cur.dataset.line);
      if (Number.isFinite(n) && n >= 1) return n;
    }
    cur = cur.parentNode;
  }
  return null;
}

/**
 * Unified Continuous Code Sheet + Tactile Sticky Margin Notes (便签).
 * - Single vertical & horizontal scrollbars across all rainbow code blocks
 * - Head+Tail preview folding with sticky middle expand bar
 * - Gutter line-select & inline block/line review comments
 */
export const CodeManuscriptView = forwardRef<ManuscriptHandle, CodeManuscriptViewProps>(
  (
    {
      file,
      content,
      theme,
      blockColors,
      activeBlockId,
      highlightedBlockIds,
      tourStepByBlockId,
      pendingReveal,
      foldedBlockIds,
      comments,
      isNarrow,
      onActiveBlockChange,
      onJumpTourStep,
      onRevealConsumed,
      onFoldStateChange,
      onSaveComment,
      onDeleteComment,
      onJumpRef,
    },
    ref
  ) => {
    const shellRef = useRef<HTMLDivElement | null>(null);
    const scrollRef = useRef<HTMLDivElement | null>(null);
    const bandElsRef = useRef<Map<string, HTMLElement>>(new Map());
    const scrollMemoryRef = useRef<Map<string, number>>(new Map());
    const prevFilePathRef = useRef<string | null>(null);
    const scrollAnimRef = useRef<number | null>(null);
    const pinnedRef = useRef<{ blockId: string | null; until: number }>({
      blockId: null,
      until: 0,
    });
    const lastGutterLineRef = useRef<number | null>(null);
    const pendingFindTargetLineRef = useRef<number | null>(null);
    const prevFindQueryKeyRef = useRef<string>("");
    const scrollToLineRef = useRef<
      (line: number, blockId?: string, flash?: boolean, instant?: boolean) => void
    >(() => {});

    const [flashBlockId, setFlashBlockId] = useState<string | null>(null);
    const [flashLines, setFlashLines] = useState<{ start: number; end: number } | null>(null);
    const [hoveredRange, setHoveredRange] = useState<{ start: number; end: number } | null>(null);
    const [selectionInfo, setSelectionInfo] = useState<SelectionInfo | null>(null);
    const [copiedSelLoc, setCopiedSelLoc] = useState(false);
    const [composer, setComposer] = useState<ActiveComposer | null>(null);
    const copyTimerRef = useRef<number | null>(null);

    const [findOpen, setFindOpen] = useState(false);
    const [findQuery, setFindQuery] = useState("");
    const [findOptions, setFindOptions] = useState<SearchOptions>({
      caseSensitive: false,
      wholeWord: false,
      regex: false,
    });
    const [findCursor, setFindCursor] = useState(0);

    const rawLines = useMemo(() => {
      if (content === null) return [];
      return content.replace(/\r\n?/g, "\n").split("\n");
    }, [content]);

    const highlightedLines = useMemo(() => {
      if (content === null) return [];
      return highlightCodeLines(content, file.language, file.path);
    }, [content, file.language, file.path]);

    const totalLines = Math.max(1, rawLines.length || file.line_count || 1);

    const segments = useMemo(
      () => buildManuscriptSegments(file.blocks, rawLines.length),
      [file.blocks, rawLines.length]
    );

    // Map each line to its owning bandKey so line comments always render in the exact right band
    const bandKeyByLine = useMemo(() => {
      const map = new Map<number, { bandKey: string; blockId?: string }>();
      for (const seg of segments) {
        if (seg.kind === "gap") {
          for (let ln = seg.startLine; ln <= seg.endLine; ln++) {
            map.set(ln, { bandKey: seg.key });
          }
        } else {
          for (let ln = seg.block.start_line; ln <= seg.block.end_line; ln++) {
            map.set(ln, { bandKey: seg.key, blockId: seg.block.id });
          }
        }
      }
      return map;
    }, [segments]);

    // Partition comments for current file into block comments vs line-range comments
    const { blockCommentsByBlockId, lineCommentsByBandKey, commentedLineSet } = useMemo(() => {
      const byBlock = new Map<string, ReviewComment[]>();
      const byBand = new Map<string, ReviewComment[]>();
      const lineSet = new Set<number>();

      const fileComments = comments.filter((c) => c.file_path === file.path);
      for (const c of fileComments) {
        if (c.scope === "block" && c.block_id) {
          const list = byBlock.get(c.block_id) ?? [];
          list.push(c);
          byBlock.set(c.block_id, list);
        } else {
          const targetBand =
            (c.block_id ? `blk-${c.block_id}` : undefined) ??
            bandKeyByLine.get(c.start_line)?.bandKey ??
            segments[0]?.key ??
            "gap-1-1";
          const ownerKey = bandKeyByLine.get(c.start_line)?.bandKey ?? targetBand;
          const list = byBand.get(ownerKey) ?? [];
          list.push(c);
          byBand.set(ownerKey, list);
          for (let ln = c.start_line; ln <= c.end_line; ln++) {
            lineSet.add(ln);
          }
        }
      }

      byBand.forEach((list) => list.sort((a, b) => a.start_line - b.start_line));
      return {
        blockCommentsByBlockId: byBlock,
        lineCommentsByBandKey: byBand,
        commentedLineSet: lineSet,
      };
    }, [comments, file.path, bandKeyByLine, segments]);

    // VS Code-style in-file search with Aa / ab / .* and exact inline character match ranges
    const { findMatches, findError, searchHitSet } = useMemo(() => {
      if (!findOpen || !findQuery) {
        return { findMatches: [], findError: undefined, searchHitSet: new Set<number>() };
      }
      const { regex, error } = buildSearchRegex(findQuery, findOptions);
      if (error || !regex) {
        return { findMatches: [], findError: error, searchHitSet: new Set<number>() };
      }
      const matches = findAllMatchesInLines(rawLines, regex);
      const hitLines = new Set<number>();
      for (const m of matches) hitLines.add(m.line);
      return { findMatches: matches, findError: undefined, searchHitSet: hitLines };
    }, [findOpen, findQuery, findOptions, rawLines]);

    const currentFindMatch =
      findMatches.length > 0 ? findMatches[findCursor % findMatches.length] : null;

    const findSpansByLine = useMemo(() => {
      const map = new Map<number, TextSpan[]>();
      if (findMatches.length === 0) return map;
      const activeIdx = findCursor % findMatches.length;
      for (const m of findMatches) {
        const list = map.get(m.line) ?? [];
        list.push({ start: m.start, end: m.end, isCurrent: m.matchIndex === activeIdx });
        map.set(m.line, list);
      }
      return map;
    }, [findMatches, findCursor]);

    // Sync findCursor and scroll position cleanly for both interactive typing and GlobalSearch jump-to-line
    useEffect(() => {
      if (!findOpen || !findQuery) {
        prevFindQueryKeyRef.current = "";
        pendingFindTargetLineRef.current = null;
        return;
      }

      const targetLine = pendingFindTargetLineRef.current;
      const queryKey = `${findQuery}\0${findOptions.caseSensitive}\0${findOptions.wholeWord}\0${findOptions.regex}`;
      const queryChanged = prevFindQueryKeyRef.current !== queryKey;
      prevFindQueryKeyRef.current = queryKey;

      if (targetLine !== null) {
        pendingFindTargetLineRef.current = null;
        if (findMatches.length === 0) {
          setFindCursor(0);
          return;
        }
        let targetIdx = findMatches.findIndex((m) => m.line === targetLine);
        if (targetIdx < 0) {
          targetIdx = 0;
          let bestDist = Infinity;
          findMatches.forEach((m, idx) => {
            const d = Math.abs(m.line - targetLine);
            if (d < bestDist) {
              bestDist = d;
              targetIdx = idx;
            }
          });
        }
        setFindCursor(targetIdx);
        return;
      }

      setFindCursor(0);
      if (queryChanged && findMatches.length > 0) {
        scrollToLineRef.current(findMatches[0].line, undefined, false, false);
      }
    }, [findOpen, findQuery, findOptions, file.path, findMatches]);

    // Clear transient selection/composer when switching files
    useEffect(() => {
      setSelectionInfo(null);
      setCopiedSelLoc(false);
      setComposer(null);
      setHoveredRange(null);
      lastGutterLineRef.current = null;
    }, [file.path]);

    useEffect(() => {
      setCopiedSelLoc(false);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    }, [selectionInfo?.startLine, selectionInfo?.endLine]);

    useEffect(() => {
      return () => {
        if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      };
    }, []);

    const copySelectionLocation = useCallback(
      (startLine: number, endLine: number) => {
        const text =
          startLine === endLine
            ? `${file.path}:${startLine}`
            : `${file.path}:${startLine}~${endLine}`;
        void copyTextToClipboard(text).then((ok) => {
          if (!ok) return;
          setCopiedSelLoc(true);
          if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
          copyTimerRef.current = window.setTimeout(() => {
            copyTimerRef.current = null;
            setCopiedSelLoc(false);
          }, 1200);
        });
      },
      [file.path]
    );

    // Fast snappy scroll (0ms instant for long/cross-file jumps, 120ms cubic ease-out for short jumps)
    const fastScrollTo = useCallback((scroller: HTMLDivElement, rawTargetTop: number, instant: boolean) => {
      if (scrollAnimRef.current !== null) {
        cancelAnimationFrame(scrollAnimRef.current);
        scrollAnimRef.current = null;
      }
      const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      const targetTop = Math.max(0, Math.min(maxScroll, rawTargetTop));
      const startTop = scroller.scrollTop;
      const delta = targetTop - startTop;
      const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

      if (instant || reducedMotion || Math.abs(delta) < 4 || Math.abs(delta) > scroller.clientHeight * 1.4) {
        scroller.scrollTop = targetTop;
        return;
      }

      const duration = 120;
      const startTime = performance.now();
      const tick = (now: number) => {
        const t = Math.min(1, (now - startTime) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        scroller.scrollTop = startTop + delta * eased;
        if (t < 1) {
          scrollAnimRef.current = requestAnimationFrame(tick);
        } else {
          scrollAnimRef.current = null;
        }
      };
      scrollAnimRef.current = requestAnimationFrame(tick);
    }, []);

    // Jump to a specific line or block immediately
    const scrollToLineOrBlock = useCallback(
      (line: number, blockId?: string, flash = true, instant = false) => {
        const scroller = scrollRef.current;
        if (!scroller) return;

        const targetBlock =
          (blockId ? file.blocks.find((b) => b.id === blockId) : undefined) ??
          file.blocks.find((b) => line >= b.start_line && line <= b.end_line);

        if (targetBlock && foldedBlockIds.has(targetBlock.id)) {
          const next = new Set(foldedBlockIds);
          next.delete(targetBlock.id);
          onFoldStateChange(next);
        }

        const resolvedBlockId = targetBlock?.id ?? blockId ?? null;
        if (resolvedBlockId) {
          pinnedRef.current = { blockId: resolvedBlockId, until: Date.now() + 240 };
          onActiveBlockChange(resolvedBlockId);
        }

        const perform = () => {
          const lineEl = scroller.querySelector<HTMLElement>(`[data-line="${line}"]`);
          const bandEl = resolvedBlockId ? bandElsRef.current.get(resolvedBlockId) : undefined;
          const el = lineEl ?? bandEl;
          if (!el) return;

          const scrollerRect = scroller.getBoundingClientRect();
          const elRect = el.getBoundingClientRect();
          const targetTop =
            scroller.scrollTop + (elRect.top - scrollerRect.top) - Math.min(64, scroller.clientHeight * 0.12);
          fastScrollTo(scroller, targetTop, instant);

          if (flash && resolvedBlockId) {
            setFlashBlockId(resolvedBlockId);
            window.setTimeout(() => {
              setFlashBlockId((cur) => (cur === resolvedBlockId ? null : cur));
            }, 380);
          }
        };

        if (targetBlock && foldedBlockIds.has(targetBlock.id)) {
          requestAnimationFrame(perform);
        } else {
          perform();
        }
      },
      [file.blocks, foldedBlockIds, onFoldStateChange, onActiveBlockChange, fastScrollTo]
    );
    scrollToLineRef.current = scrollToLineOrBlock;

    const toggleFoldBlock = useCallback(
      (blockId: string) => {
        const next = new Set(foldedBlockIds);
        if (next.has(blockId)) next.delete(blockId);
        else next.add(blockId);
        onFoldStateChange(next);
      },
      [foldedBlockIds, onFoldStateChange]
    );

    const foldAll = useCallback(() => {
      const next = new Set<string>();
      for (const b of file.blocks) {
        if (b.end_line - b.start_line + 1 >= 4) next.add(b.id);
      }
      onFoldStateChange(next);
    }, [file.blocks, onFoldStateChange]);

    const unfoldAll = useCallback(() => {
      onFoldStateChange(new Set());
    }, [onFoldStateChange]);

    const openFind = useCallback(() => {
      const sel = window.getSelection()?.toString().trim();
      if (sel && !sel.includes("\n") && sel.length <= 80) {
        setFindQuery(sel);
      }
      setFindOpen(true);
    }, []);

    const openFindWithQuery = useCallback(
      (query: string, opts?: SearchOptions, focusLine?: number) => {
        pendingFindTargetLineRef.current = focusLine ?? null;
        setFindQuery(query);
        if (opts) setFindOptions(opts);
        setFindOpen(true);
      },
      []
    );

    const openCommentForBlock = useCallback(
      (blockId: string) => {
        const blk = file.blocks.find((b) => b.id === blockId);
        if (!blk) return;
        const existing = (blockCommentsByBlockId.get(blk.id) ?? [])[0];
        setComposer({
          mode: existing ? "edit" : "new",
          commentId: existing?.id,
          scope: "block",
          bandKey: `blk-${blk.id}`,
          blockId: blk.id,
          startLine: blk.start_line,
          endLine: blk.end_line,
          body: existing?.body ?? "",
          codeExcerpt:
            existing?.code_excerpt ??
            rawLines
              .slice(blk.start_line - 1, Math.min(blk.end_line, blk.start_line + 14))
              .join("\n"),
        });
      },
      [file.blocks, blockCommentsByBlockId, rawLines]
    );

    useImperativeHandle(
      ref,
      () => ({
        revealLine: (line, flashId, instant = false) =>
          scrollToLineOrBlock(line, flashId, true, instant),
        foldAll,
        unfoldAll,
        openFind,
        openFindWithQuery,
        openCommentForBlock,
      }),
      [
        scrollToLineOrBlock,
        foldAll,
        unfoldAll,
        openFind,
        openFindWithQuery,
        openCommentForBlock,
      ]
    );

    // Ctrl/Cmd+F opens in-file FindBar; Alt+L copies selected file:line~line; Alt+C/W/R toggle find flags
    useEffect(() => {
      const onKey = (e: KeyboardEvent) => {
        const mod = e.metaKey || e.ctrlKey;
        if (mod && !e.shiftKey && e.key.toLowerCase() === "f") {
          e.preventDefault();
          openFind();
        } else if (
          e.altKey &&
          !mod &&
          !e.shiftKey &&
          (e.code === "KeyL" || e.key.toLowerCase() === "l")
        ) {
          const target = e.target;
          const isTyping =
            target instanceof HTMLElement &&
            (target.tagName === "INPUT" ||
              target.tagName === "TEXTAREA" ||
              target.isContentEditable);
          if (!isTyping && selectionInfo) {
            e.preventDefault();
            copySelectionLocation(selectionInfo.startLine, selectionInfo.endLine);
          }
        } else if (findOpen && e.altKey && !mod) {
          const k = e.key.toLowerCase();
          if (k === "c") {
            e.preventDefault();
            setFindOptions((o) => ({ ...o, caseSensitive: !o.caseSensitive }));
          } else if (k === "w") {
            e.preventDefault();
            setFindOptions((o) => ({ ...o, wholeWord: !o.wholeWord }));
          } else if (k === "r") {
            e.preventDefault();
            setFindOptions((o) => ({ ...o, regex: !o.regex }));
          }
        } else if (e.key === "Escape") {
          if (findOpen) {
            setFindOpen(false);
            setFindQuery("");
          } else if (composer) {
            setComposer(null);
          } else if (selectionInfo) {
            setSelectionInfo(null);
            setCopiedSelLoc(false);
            window.getSelection()?.removeAllRanges();
          }
        }
      };
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    }, [findOpen, openFind, composer, selectionInfo, copySelectionLocation]);

    // Preserve scroll position across file switches & handle cross-file reveals INSTANTLY
    useEffect(() => {
      const scroller = scrollRef.current;
      if (!scroller || content === null) return;
      const isFileSwitch = prevFilePathRef.current !== file.path;
      if (isFileSwitch && prevFilePathRef.current) {
        scrollMemoryRef.current.set(prevFilePathRef.current, scroller.scrollTop);
      }
      prevFilePathRef.current = file.path;

      if (pendingReveal && pendingReveal.filePath === file.path) {
        requestAnimationFrame(() => {
          scrollToLineOrBlock(pendingReveal.line, pendingReveal.blockId, true, isFileSwitch);
        });
        onRevealConsumed(pendingReveal.seq);
        return;
      }

      if (isFileSwitch) {
        scroller.scrollTop = scrollMemoryRef.current.get(file.path) ?? 0;
      }
    }, [file.path, content, pendingReveal, scrollToLineOrBlock, onRevealConsumed]);

    // Track dominant visible block on scroll & hide floating selection bar while scrolling
    useEffect(() => {
      const scroller = scrollRef.current;
      if (!scroller) return;

      let rafId: number | null = null;
      const updateDominant = () => {
        rafId = null;
        if (pinnedRef.current.blockId && Date.now() < pinnedRef.current.until) return;
        const viewRect = scroller.getBoundingClientRect();
        const focusY = viewRect.top + viewRect.height * 0.24;

        let bestId: string | null = null;
        let bestScore = -1;

        bandElsRef.current.forEach((el, bId) => {
          const r = el.getBoundingClientRect();
          const overlap = Math.min(r.bottom, viewRect.bottom) - Math.max(r.top, viewRect.top);
          if (overlap <= 0) return;
          const containsFocus = focusY >= r.top && focusY <= r.bottom ? 1 : 0;
          const score = overlap + containsFocus * 220;
          if (score > bestScore) {
            bestScore = score;
            bestId = bId;
          }
        });

        if (bestId && bestId !== activeBlockId) {
          onActiveBlockChange(bestId);
        }
      };

      const onScroll = () => {
        setSelectionInfo((prev) => (prev ? null : prev));
        if (rafId !== null) return;
        rafId = requestAnimationFrame(updateDominant);
      };

      scroller.addEventListener("scroll", onScroll, { passive: true });
      return () => {
        scroller.removeEventListener("scroll", onScroll);
        if (rafId !== null) cancelAnimationFrame(rafId);
      };
    }, [activeBlockId, onActiveBlockChange]);

    // Extract clean code excerpt for a line range (max 30 lines)
    const getCodeExcerpt = useCallback(
      (startLine: number, endLine: number) => {
        const s = Math.max(1, startLine);
        const e = Math.min(rawLines.length, Math.min(endLine, s + 29));
        return rawLines.slice(s - 1, e).join("\n");
      },
      [rawLines]
    );

    // Position the floating selection toolbar cleanly above the first selected line
    const computeSelectionPillPosition = useCallback(
      (startLine: number): { top: number; left: number } => {
        const shell = shellRef.current;
        const scroller = scrollRef.current;
        if (!shell || !scroller) return { top: 12, left: 72 };
        const lineEl = scroller.querySelector<HTMLElement>(`[data-line="${startLine}"]`);
        const shellRect = shell.getBoundingClientRect();
        if (!lineEl) return { top: 12, left: 72 };
        const lr = lineEl.getBoundingClientRect();
        const rawTop = lr.top - shellRect.top - 36;
        const top = rawTop < 8 ? Math.min(shellRect.height - 44, lr.bottom - shellRect.top + 6) : rawTop;
        return {
          top: Math.max(8, Math.round(top)),
          left: Math.min(Math.max(64, Math.round(lr.left - shellRect.left + 64)), Math.max(64, shellRect.width - 380)),
        };
      },
      []
    );

    // Inspect native DOM text selection inside code column (supports drag + double-click word + triple-click)
    const syncDomSelection = useCallback(() => {
      const scroller = scrollRef.current;
      if (!scroller) return;
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.toString().trim()) {
        setSelectionInfo(null);
        return;
      }
      if (!scroller.contains(sel.anchorNode) || !scroller.contains(sel.focusNode)) {
        setSelectionInfo(null);
        return;
      }
      const aLine = getLineNumberFromNode(sel.anchorNode);
      const bLine = getLineNumberFromNode(sel.focusNode);
      if (aLine === null || bLine === null) {
        setSelectionInfo(null);
        return;
      }
      const startLine = Math.min(aLine, bLine);
      const endLine = Math.max(aLine, bLine);
      const pos = computeSelectionPillPosition(startLine);
      setSelectionInfo({ startLine, endLine, ...pos });
    }, [computeSelectionPillPosition]);

    // Select full lines cleanly on gutter line-number click / Shift+click
    const selectFullLinesRange = useCallback(
      (startLine: number, endLine: number) => {
        const scroller = scrollRef.current;
        if (!scroller) return;
        const s = Math.min(startLine, endLine);
        const e = Math.max(startLine, endLine);
        const startCode = scroller.querySelector<HTMLElement>(`[data-line="${s}"] .cm-lc`);
        const endCode = scroller.querySelector<HTMLElement>(`[data-line="${e}"] .cm-lc`);
        if (!startCode || !endCode) return;

        const range = document.createRange();
        range.setStart(startCode, 0);
        range.setEnd(endCode, endCode.childNodes.length);
        const sel = window.getSelection();
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(range);
        }
        const pos = computeSelectionPillPosition(s);
        setSelectionInfo({ startLine: s, endLine: e, ...pos });
      },
      [computeSelectionPillPosition]
    );

    // IDE Gutter click / Shift-click selects full lines immediately
    const handleGutterMouseDown = (e: React.MouseEvent, ln: number) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const anchor = e.shiftKey && lastGutterLineRef.current !== null ? lastGutterLineRef.current : ln;
      lastGutterLineRef.current = anchor;
      selectFullLinesRange(anchor, ln);
    };

    const openLineCommentComposer = (startLine: number, endLine: number) => {
      const owner = bandKeyByLine.get(startLine);
      const bandKey = owner?.bandKey ?? segments[0]?.key ?? "gap-1-1";
      setComposer({
        mode: "new",
        scope: "lines",
        bandKey,
        blockId: owner?.blockId,
        startLine,
        endLine,
        body: "",
        codeExcerpt: getCodeExcerpt(startLine, endLine),
      });
      setSelectionInfo(null);
      window.getSelection()?.removeAllRanges();
    };

    const openBlockCommentComposer = (block: Block) => {
      const existing = (blockCommentsByBlockId.get(block.id) ?? [])[0];
      setComposer({
        mode: existing ? "edit" : "new",
        commentId: existing?.id,
        scope: "block",
        bandKey: `blk-${block.id}`,
        blockId: block.id,
        startLine: block.start_line,
        endLine: block.end_line,
        body: existing?.body ?? "",
        codeExcerpt:
          existing?.code_excerpt ??
          getCodeExcerpt(block.start_line, Math.min(block.end_line, block.start_line + 14)),
      });
    };

    const openEditComment = (c: ReviewComment, bandKey: string) => {
      setComposer({
        mode: "edit",
        commentId: c.id,
        scope: c.scope,
        bandKey,
        blockId: c.block_id,
        startLine: c.start_line,
        endLine: c.end_line,
        body: c.body,
        codeExcerpt: c.code_excerpt,
      });
    };

    const submitComposer = () => {
      if (!composer) return;
      const trimmed = composer.body.trim();
      if (!trimmed) {
        setComposer(null);
        return;
      }
      const now = new Date().toISOString();
      const existing = composer.commentId
        ? comments.find((c) => c.id === composer.commentId)
        : undefined;
      const saved: ReviewComment = {
        id: composer.commentId ?? createCommentId(),
        file_path: file.path,
        block_id: composer.blockId,
        scope: composer.scope,
        start_line: composer.startLine,
        end_line: composer.endLine,
        body: trimmed,
        code_excerpt: composer.codeExcerpt,
        created_at: existing?.created_at ?? now,
        updated_at: now,
      };
      onSaveComment(saved);
      setComposer(null);
    };

    const jumpToFindMatch = useCallback(
      (delta: -1 | 1) => {
        if (findMatches.length === 0) return;
        const wrapped =
          ((findCursor + delta) % findMatches.length + findMatches.length) % findMatches.length;
        setFindCursor(wrapped);
        scrollToLineOrBlock(findMatches[wrapped].line, undefined, false, false);
      },
      [findMatches, findCursor, scrollToLineOrBlock]
    );

    const jumpToCommentLines = (c: ReviewComment) => {
      scrollToLineOrBlock(c.start_line, c.block_id, false, false);
      setFlashLines({ start: c.start_line, end: c.end_line });
      window.setTimeout(() => setFlashLines(null), 700);
    };

    // Active highlighted range (composer target, hovered line comment, or flashed comment)
    const activeLineHighlight = useMemo(() => {
      if (composer && composer.scope === "lines") {
        return { start: composer.startLine, end: composer.endLine };
      }
      if (hoveredRange) return hoveredRange;
      if (flashLines) return flashLines;
      return null;
    }, [composer, hoveredRange, flashLines]);

    const renderCodeSlice = (
      startLine: number,
      endLine: number,
      highlightMatchLine: number | null
    ) => {
      const rows: React.ReactNode[] = [];

      for (let ln = startLine; ln <= endLine; ln++) {
        const baseHtml = highlightedLines[ln - 1] ?? "";
        const lineSpans = findSpansByLine.get(ln);
        const html = lineSpans ? highlightMatchesInHtml(baseHtml, lineSpans) : baseHtml;
        const isCurrentHit = highlightMatchLine === ln;
        const isRangeHi =
          activeLineHighlight !== null &&
          ln >= activeLineHighlight.start &&
          ln <= activeLineHighlight.end;
        const hasComment = commentedLineSet.has(ln);

        rows.push(
          <div
            key={ln}
            data-line={ln}
            className={`cm-line${isCurrentHit ? " is-search-current" : ""}${
              isRangeHi ? " is-comment-active" : ""
            }${hasComment ? " has-comment" : ""}`}
          >
            <span
              className="cm-ln cm-tabular"
              onMouseDown={(e) => handleGutterMouseDown(e, ln)}
              title="点击选中整行 (Shift+点击选多行)"
            >
              {ln}
            </span>
            <code
              className="cm-lc"
              dangerouslySetInnerHTML={{ __html: html || " " }}
            />
          </div>
        );
      }
      return rows;
    };

    // Head + Tail preview folding (matches user's diagram: keep top lines + sleek middle strip + bottom lines)
    const renderBlockCode = (block: Block, isFolded: boolean, currentFindLine: number | null) => {
      const span = Math.max(1, block.end_line - block.start_line + 1);
      if (!isFolded || span < 4) {
        return <div className="cm-code-lines">{renderCodeSlice(block.start_line, block.end_line, currentFindLine)}</div>;
      }

      const headCount = span >= 6 ? 2 : 1;
      const tailCount = span >= 6 ? 2 : 1;
      const headEnd = block.start_line + headCount - 1;
      const tailStart = block.end_line - tailCount + 1;
      const hiddenStart = headEnd + 1;
      const hiddenEnd = tailStart - 1;
      const hiddenCount = hiddenEnd - hiddenStart + 1;

      return (
        <div className="cm-code-lines">
          {renderCodeSlice(block.start_line, headEnd, currentFindLine)}
          <button
            type="button"
            className="cm-fold-divider"
            onClick={(e) => {
              e.stopPropagation();
              toggleFoldBlock(block.id);
            }}
            title={`展开中间 ${hiddenCount} 行 (L${hiddenStart}–L${hiddenEnd})`}
          >
            <span className="cm-fold-divider-inner">
              <IconUnfoldVertical size={12} />
              <span className="cm-tabular">
                展开中间 {hiddenCount} 行 · L{hiddenStart}–L{hiddenEnd}
              </span>
            </span>
          </button>
          {renderCodeSlice(tailStart, block.end_line, currentFindLine)}
        </div>
      );
    };

    // Unified Inline Comment Composer (reused for BOTH whole-block & line-range comments)
    const renderCommentComposer = (target: ActiveComposer) => {
      const loc =
        target.startLine === target.endLine
          ? `L${target.startLine}`
          : `L${target.startLine}–L${target.endLine}`;
      const isLine = target.scope === "lines";
      return (
        <div
          className={`cm-composer-card${isLine ? " is-line-scope" : " is-block-scope"}`}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="cm-composer-head">
            <span className="cm-composer-loc cm-tabular">
              {isLine ? `批注 · ${loc}` : `批注 · ${target.blockId ?? ""} (${loc})`}
            </span>
          </div>
          <textarea
            className="cm-composer-textarea"
            rows={2}
            autoFocus
            value={target.body}
            placeholder="写下你的批注… (Enter 保存，Shift+Enter 换行，Esc 取消)"
            onChange={(e) => setComposer((cur) => (cur ? { ...cur, body: e.target.value } : null))}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submitComposer();
              } else if (e.key === "Escape") {
                e.preventDefault();
                setComposer(null);
              }
            }}
          />
          <div className="cm-composer-foot">
            <button
              type="button"
              className="cm-composer-cancel"
              onClick={() => setComposer(null)}
            >
              取消
            </button>
            <div className="cm-composer-submit-group">
              <button
                type="button"
                className="cm-composer-save"
                onClick={() => submitComposer()}
              >
                保存
              </button>
            </div>
          </div>
        </div>
      );
    };

    // Smaller Right-Margin Line-Range Comment Cards (visually distinct from Block Sticky Note)
    const renderLineCommentsForBand = (bandKey: string) => {
      const comments = lineCommentsByBandKey.get(bandKey) ?? [];
      const activeLineComposer =
        composer && composer.scope === "lines" && composer.bandKey === bandKey ? composer : null;

      if (comments.length === 0 && !activeLineComposer) return null;

      return (
        <div className="cm-line-comments-list">
          {comments.map((c) => {
            if (activeLineComposer && activeLineComposer.mode === "edit" && activeLineComposer.commentId === c.id) {
              return <React.Fragment key={c.id}>{renderCommentComposer(activeLineComposer)}</React.Fragment>;
            }
            const loc = c.start_line === c.end_line ? `L${c.start_line}` : `L${c.start_line}–L${c.end_line}`;
            return (
              <div
                key={c.id}
                className="cm-line-comment-card"
                onMouseEnter={() => setHoveredRange({ start: c.start_line, end: c.end_line })}
                onMouseLeave={() => setHoveredRange(null)}
                onClick={(e) => {
                  e.stopPropagation();
                  jumpToCommentLines(c);
                }}
              >
                <div className="cm-lc-head">
                  <span className="cm-lc-range cm-tabular">{loc}</span>
                  <div className="cm-lc-actions" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="cm-sn-btn is-xs"
                      onClick={() => openEditComment(c, bandKey)}
                      title="编辑批注"
                    >
                      <IconMessage size={11} />
                    </button>
                    <button
                      type="button"
                      className="cm-sn-btn is-xs"
                      onClick={() => onDeleteComment(c.id)}
                      title="删除批注"
                    >
                      <IconClose size={11} />
                    </button>
                  </div>
                </div>
                <div
                  className="cm-lc-body"
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    openEditComment(c, bandKey);
                  }}
                >
                  {c.body}
                </div>
              </div>
            );
          })}
          {activeLineComposer && activeLineComposer.mode === "new" && renderCommentComposer(activeLineComposer)}
        </div>
      );
    };

    const renderStickyNote = (block: Block) => {
      const col = blockColors.get(block.id);
      const isActive = block.id === activeBlockId;
      const isFolded = foldedBlockIds.has(block.id);
      const tourBadge = tourStepByBlockId.get(block.id);

      const blkComments = blockCommentsByBlockId.get(block.id) ?? [];
      const activeBlockComposer =
        composer && composer.scope === "block" && composer.blockId === block.id ? composer : null;

      const lineSpan = Math.max(1, block.end_line - block.start_line + 1);
      const pct = Math.max(1, Math.round((lineSpan / totalLines) * 100));
      const canFold = lineSpan >= 4;

      return (
        <aside
          className={`cm-sticky-note${isActive ? " is-active" : ""}${
            tourBadge?.isCurrent ? " is-tour-current" : ""
          }${blkComments.length > 0 ? " has-flag" : ""}`}
          style={{
            ["--note-accent" as string]: col?.accent ?? "var(--cm-accent)",
            ["--note-bg" as string]: col?.noteBg ?? "var(--cm-bg-note)",
            ["--note-badge" as string]: col?.badgeSolid ?? "var(--cm-accent)",
          }}
        >
          {/* Header: solid ID pill + continuous Tour step badge + line range + fold & Comment */}
          <div className="cm-sn-head">
            <div className="cm-sn-meta">
              <span
                className="cm-sn-id cm-tabular"
                style={{ backgroundColor: col?.badgeSolid ?? "var(--cm-accent)" }}
              >
                {block.id}
              </span>
              {tourBadge && (
                <button
                  type="button"
                  className={`cm-sn-tour-badge cm-tabular${tourBadge.isCurrent ? " is-current" : ""}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onJumpTourStep(tourBadge.stepIdx);
                  }}
                  title={
                    tourBadge.isCurrent
                      ? `当前导览第 ${tourBadge.stepNum}/${tourBadge.total} 步`
                      : `跳到导览第 ${tourBadge.stepNum}/${tourBadge.total} 步`
                  }
                >
                  导览 {tourBadge.stepNum}/{tourBadge.total}
                </button>
              )}
              <span className="cm-sn-range cm-tabular">
                L{block.start_line}–L{block.end_line}
                <span className="cm-sn-span"> · {lineSpan} 行 ({pct}%)</span>
              </span>
            </div>

            <div className="cm-sn-actions" onClick={(e) => e.stopPropagation()}>
              {canFold && (
                <button
                  type="button"
                  className="cm-sn-btn"
                  onClick={() => toggleFoldBlock(block.id)}
                  title={isFolded ? "展开代码块" : "折叠代码块"}
                  aria-label={isFolded ? "展开代码块" : "折叠代码块"}
                >
                  {isFolded ? <IconChevronRight size={13} /> : <IconChevronDown size={13} />}
                </button>
              )}
              <button
                type="button"
                className={`cm-sn-btn${blkComments.length > 0 ? " is-flagged" : ""}`}
                onClick={() => {
                  if (activeBlockComposer) {
                    setComposer(null);
                  } else {
                    openBlockCommentComposer(block);
                  }
                }}
                title="给这个代码块添加批注 (c)"
                aria-label="添加批注"
              >
                <IconMessage size={13} />
              </button>
            </div>
          </div>

          {/* Title & Summary */}
          <h4 className="cm-sn-title">{block.title}</h4>
          <div className="cm-sn-summary">
            <MicroMarkdown text={block.summary} />
          </div>

          {/* Underlying Mechanics */}
          {block.details && block.details.length > 0 && (
            <ul className="cm-sn-details">
              {block.details.map((pt, idx) => (
                <li key={idx}>
                  <MicroMarkdown text={pt} />
                </li>
              ))}
            </ul>
          )}

          {/* Cross-File References */}
          {block.refs && block.refs.length > 0 && (
            <div className="cm-sn-refs" onClick={(e) => e.stopPropagation()}>
              {block.refs.map((r, idx) => (
                <button
                  key={`${r.file_path}:${r.line}:${idx}`}
                  type="button"
                  className="cm-sn-ref"
                  onClick={() =>
                    onJumpRef({
                      file_path: r.file_path,
                      block_id: r.block_id,
                      line: r.line,
                    })
                  }
                  title={`跳转至 ${r.file_path}:L${r.line}`}
                >
                  <IconArrowUpRight size={11} />
                  <span>{r.label}</span>
                  <span className="cm-sn-ref-loc">
                    {r.file_path === file.path ? `L${r.line}` : `${basename(r.file_path)}:${r.line}`}
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* Saved Block-Level Comments */}
          {blkComments.length > 0 && (
            <div className="cm-block-comments" onClick={(e) => e.stopPropagation()}>
              {blkComments.map((c) => {
                if (activeBlockComposer && activeBlockComposer.commentId === c.id) return null;
                return (
                  <div
                    key={c.id}
                    className="cm-block-comment-pill"
                    onClick={() => openEditComment(c, `blk-${block.id}`)}
                  >
                    <span className="cm-block-comment-text">{c.body}</span>
                    <div className="cm-lc-actions" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="cm-sn-btn is-xs"
                        onClick={() => onDeleteComment(c.id)}
                        title="删除批注"
                      >
                        <IconClose size={11} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Inline Block Comment Composer */}
          {activeBlockComposer && renderCommentComposer(activeBlockComposer)}
        </aside>
      );
    };

    const currentFindLine = currentFindMatch?.line ?? null;
    const tourCurrentBlockId = useMemo(() => {
      for (const [bid, info] of tourStepByBlockId.entries()) {
        if (info.isCurrent) return bid;
      }
      return null;
    }, [tourStepByBlockId]);

    if (content === null) {
      return <div className="cm-center-state">暂未加载源码正文。</div>;
    }

    return (
      <div ref={shellRef} className={`cm-manuscript-shell${isNarrow ? " is-narrow" : ""}`}>
        {/* Floating Selection Action Bar (Comment + Copy file:start~end via Alt+L) */}
        {selectionInfo && (
          <div
            className="cm-selection-bar"
            style={{ top: selectionInfo.top, left: selectionInfo.left }}
            onMouseDown={(e) => e.preventDefault()}
            role="toolbar"
            aria-label="代码选中操作"
          >
            <span className="cm-sel-range cm-tabular">
              {selectionInfo.startLine === selectionInfo.endLine
                ? `L${selectionInfo.startLine}`
                : `L${selectionInfo.startLine}–L${selectionInfo.endLine}`}
            </span>
            <button
              type="button"
              className="cm-sel-btn is-primary"
              onClick={() =>
                openLineCommentComposer(selectionInfo.startLine, selectionInfo.endLine)
              }
            >
              <IconMessage size={12} />
              <span>批注</span>
            </button>
            <button
              type="button"
              className={`cm-sel-btn${copiedSelLoc ? " is-copied" : ""}`}
              onClick={() =>
                copySelectionLocation(selectionInfo.startLine, selectionInfo.endLine)
              }
              title={`复制 ${
                selectionInfo.startLine === selectionInfo.endLine
                  ? `${file.path}:${selectionInfo.startLine}`
                  : `${file.path}:${selectionInfo.startLine}~${selectionInfo.endLine}`
              } (${ALT_L_HINT})`}
            >
              {copiedSelLoc ? <IconCheck size={12} /> : <IconCopy size={12} />}
              <span>{copiedSelLoc ? "已复制" : "复制行号"}</span>
              {!copiedSelLoc && <kbd className="cm-sel-kbd">{ALT_L_HINT}</kbd>}
            </button>
          </div>
        )}

        {/* VS Code-style Floating In-File Find Bar (Ctrl+F / ⌘F), docked inside code column */}
        {findOpen && (
          <FindBar
            query={findQuery}
            options={findOptions}
            matchCount={findMatches.length}
            currentIndex={findMatches.length > 0 ? findCursor % findMatches.length : 0}
            error={findError}
            onQueryChange={setFindQuery}
            onOptionsChange={setFindOptions}
            onStep={jumpToFindMatch}
            onClose={() => {
              setFindOpen(false);
              setFindQuery("");
            }}
          />
        )}

        {/* SOLE UNIFIED SCROLL CONTAINER — Code + Block Sticky Notes + Line Comments scroll together */}
        <div
          ref={scrollRef}
          className="cm-manuscript-scroll"
          onMouseUp={() => requestAnimationFrame(syncDomSelection)}
          onKeyUp={(e) => {
            if (e.shiftKey) syncDomSelection();
          }}
        >
          <div className="cm-manuscript-sheet">
            {segments.map((seg) => {
              if (seg.kind === "gap") {
                const gapComments = renderLineCommentsForBand(seg.key);
                return (
                  <div
                    key={seg.key}
                    data-band-start={seg.startLine}
                    data-band-end={seg.endLine}
                    className={`cm-band cm-band-gap${
                      highlightedBlockIds !== null ? " is-group-dimmed" : ""
                    }`}
                  >
                    <div className="cm-code-col">
                      <div className="cm-code-lines">
                        {renderCodeSlice(seg.startLine, seg.endLine, currentFindLine)}
                      </div>
                    </div>
                    {(!isNarrow || gapComments) && (
                      <div className={`cm-margin-col${gapComments ? "" : " is-empty"}`}>
                        {gapComments && <div className="cm-margin-stack">{gapComments}</div>}
                      </div>
                    )}
                  </div>
                );
              }

              // Flat continuous block band
              const b = seg.block;
              const bCol = blockColors.get(b.id);
              const isActive = b.id === activeBlockId;
              const isGroupMatch = highlightedBlockIds !== null && highlightedBlockIds.has(b.id);
              const isGroupDimmed = highlightedBlockIds !== null && !isGroupMatch;
              const isTourCurrent = Boolean(tourStepByBlockId.get(b.id)?.isCurrent);
              const isFolded = foldedBlockIds.has(b.id);

              return (
                <div
                  key={seg.key}
                  ref={(el) => {
                    if (el) bandElsRef.current.set(b.id, el);
                    else bandElsRef.current.delete(b.id);
                  }}
                  data-block-id={b.id}
                  data-band-start={b.start_line}
                  data-band-end={b.end_line}
                  className={`cm-band cm-band-block${isActive ? " is-active" : ""}${
                    isGroupMatch ? " is-group-match" : ""
                  }${isGroupDimmed ? " is-group-dimmed" : ""}${
                    isTourCurrent ? " is-tour-current" : ""
                  }${isFolded ? " is-folded" : ""}${flashBlockId === b.id ? " is-flash" : ""}`}
                  style={{
                    ["--band-accent" as string]: bCol?.accent ?? "var(--cm-accent)",
                    ["--band-bg" as string]:
                      isActive || isGroupMatch
                        ? bCol?.bgActive ?? "transparent"
                        : bCol?.bgRest ?? "transparent",
                  }}
                >
                  <div
                    className="cm-code-col"
                    onClick={() => {
                      const sel = window.getSelection();
                      if (sel && !sel.isCollapsed) return;
                      pinnedRef.current = { blockId: b.id, until: Date.now() + 240 };
                      onActiveBlockChange(b.id);
                    }}
                  >
                    {renderBlockCode(b, isFolded, currentFindLine)}
                  </div>
                  <div className="cm-margin-col">
                    <div className="cm-margin-stack">
                      {renderStickyNote(b)}
                      {renderLineCommentsForBand(seg.key)}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Full-File Vivid Vertical Minimap */}
        <CodeMinimap
          file={file}
          rawLines={rawLines}
          blockColors={blockColors}
          activeBlockId={activeBlockId}
          highlightedBlockIds={highlightedBlockIds}
          foldedBlockIds={foldedBlockIds}
          tourCurrentBlockId={tourCurrentBlockId}
          searchHitLines={searchHitSet}
          theme={theme}
          scrollContainerRef={scrollRef}
          compact={isNarrow}
        />
      </div>
    );
  }
);
CodeManuscriptView.displayName = "CodeManuscriptView";
