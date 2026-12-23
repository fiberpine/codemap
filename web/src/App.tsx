import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  CodeMapManifest,
  JumpTarget,
  PendingReveal,
  ReviewComment,
  SourceFile,
  ThemeMode,
  ViewMode,
} from "./types";
import { normalizeLogicalPath, parseBootstrapPayload, SEARCH_TAB_ID } from "./types";
import {
  readLocalComments,
  readStoredExportDir,
  readStoredNumber,
  readStoredTheme,
  writeLocalComments,
  writeStoredExportDir,
  writeStoredTheme,
} from "./storage";
import { buildFileBlockColors, buildFileGroupColors, type BlockColor } from "./theme/tokens";
import {
  CodeManuscriptView,
  type ManuscriptHandle,
  type TourBlockBadge,
} from "./editor/CodeManuscriptView";
import { DiagramView } from "./diagram/DiagramView";
import { TopBar } from "./components/TopBar";
import { FileTabs } from "./components/FileTabs";
import { FileGroupBar } from "./components/FileGroupBar";
import { FileTree } from "./components/FileTree";
import { TourPill } from "./components/TourPill";
import { ReviewPopover } from "./components/ReviewPopover";
import { CommandPalette } from "./components/CommandPalette";
import { GlobalSearchView } from "./components/GlobalSearchView";
import type { SearchKind, SearchOptions } from "./utils/search";
import { IconChevronRight, IconUpload } from "./components/Icons";

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return target.isContentEditable;
}

function initialFoldedSet(file: SourceFile | null | undefined): Set<string> {
  const set = new Set<string>();
  if (!file) return set;
  for (const b of file.blocks) {
    if (b.default_collapsed) set.add(b.id);
  }
  return set;
}

export const App: React.FC = () => {
  const manuscriptRef = useRef<ManuscriptHandle | null>(null);
  const reviewAnchorRef = useRef<HTMLButtonElement | null>(null);
  const revealSeqRef = useRef(0);
  const gChordTimerRef = useRef<number | null>(null);
  const gChordActiveRef = useRef(false);
  const pendingFindRef = useRef<{ query: string; opts: SearchOptions; line?: number } | null>(null);

  const initialBoot = useMemo(() => parseBootstrapPayload(window.__CODEMAP_BOOTSTRAP__), []);

  const [manifest, setManifest] = useState<CodeMapManifest | null>(
    () => initialBoot?.manifest ?? null
  );
  const [embeddedFiles, setEmbeddedFiles] = useState<Map<string, string>>(
    () => initialBoot?.files ?? new Map()
  );
  const [comments, setComments] = useState<ReviewComment[]>(() =>
    initialBoot ? readLocalComments(initialBoot.manifest.map_id) : []
  );
  const [exportDir, setExportDir] = useState<string>(() =>
    readStoredExportDir(initialBoot?.meta.default_export_dir ?? "")
  );

  const [view, setView] = useState<ViewMode>(() => {
    const h = window.location.hash.toLowerCase();
    if (h === "#diagrams" && (initialBoot?.manifest.diagrams.length ?? 0) > 0) {
      return "diagrams";
    }
    return "code";
  });
  const [theme, setTheme] = useState<ThemeMode>(readStoredTheme);
  const [showTree, setShowTree] = useState(false);
  const [treeCollapsing, setTreeCollapsing] = useState(false);

  const defaultFilePath = initialBoot?.manifest.files[0]?.path ?? null;
  const [openTabs, setOpenTabs] = useState<string[]>(() =>
    defaultFilePath ? [defaultFilePath] : []
  );
  const [activeTabId, setActiveTabId] = useState<string | null>(defaultFilePath);
  const [lastFilePath, setLastFilePath] = useState<string | null>(defaultFilePath);
  const [activeBlockId, setActiveBlockId] = useState<string | null>(
    () => initialBoot?.manifest.files[0]?.blocks[0]?.id ?? null
  );
  const [foldedBlockIds, setFoldedBlockIds] = useState<Set<string>>(() =>
    initialFoldedSet(initialBoot?.manifest.files[0])
  );
  const [selectedGroupsByFile, setSelectedGroupsByFile] = useState<Record<string, string[]>>({});

  // Persistent VS Code-style global search state
  const [globalSearchQuery, setGlobalSearchQuery] = useState("");
  const [globalSearchOpts, setGlobalSearchOpts] = useState<SearchOptions>({
    caseSensitive: false,
    wholeWord: false,
    regex: false,
  });
  const [globalIncludeFilter, setGlobalIncludeFilter] = useState("");
  const [globalExcludeFilter, setGlobalExcludeFilter] = useState("");
  const [globalSearchKind, setGlobalSearchKind] = useState<SearchKind>("all");

  const [activeTourId, setActiveTourId] = useState<string | null>(null);
  const [activeStepIdx, setActiveStepIdx] = useState(0);
  const [pendingReveal, setPendingReveal] = useState<PendingReveal | null>(null);

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteInitQuery, setPaletteInitQuery] = useState("");
  const [reviewPopoverOpen, setReviewPopoverOpen] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);
  const [treeWidth, setTreeWidth] = useState(() =>
    readStoredNumber("codemap:treeWidth", 224, 160, 380)
  );
  const isNarrowLayout = viewportWidth < 760;
  const maxTreeWidth = Math.min(380, Math.max(160, Math.floor(viewportWidth * 0.35)));
  const effectiveTreeWidth = Math.min(treeWidth, maxTreeWidth);
  const effectiveCodeWidth =
    showTree && !isNarrowLayout ? viewportWidth - effectiveTreeWidth : viewportWidth;
  const isCodePaneNarrow = effectiveCodeWidth < 760;

  const isSearchTabActive = view === "code" && activeTabId === SEARCH_TAB_ID;
  const activeFilePath =
    activeTabId && activeTabId !== SEARCH_TAB_ID ? activeTabId : lastFilePath;

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    document.documentElement.style.colorScheme = theme;
    writeStoredTheme(theme);
  }, [theme]);

  const changeView = useCallback((next: ViewMode) => {
    setView(next);
    if (next === "diagrams") setShowTree(false);
    try {
      const targetHash = next === "diagrams" ? "#diagrams" : "#code";
      if (window.location.hash !== targetHash) {
        window.history.replaceState(null, "", targetHash);
      }
    } catch {
      // Ignore
    }
  }, []);

  const ensureTabOpen = useCallback((tabId: string) => {
    setOpenTabs((prev) => (prev.includes(tabId) ? prev : [...prev, tabId]));
  }, []);

  const activeFile = useMemo<SourceFile | null>(() => {
    if (!manifest || !activeFilePath) return null;
    return manifest.files.find((f) => f.path === activeFilePath) ?? manifest.files[0] ?? null;
  }, [manifest, activeFilePath]);

  const fileContent = useMemo<string | null>(() => {
    if (!activeFile) return null;
    return embeddedFiles.get(activeFile.path) ?? activeFile.content ?? null;
  }, [activeFile, embeddedFiles]);

  useEffect(() => {
    setFoldedBlockIds(initialFoldedSet(activeFile));
    if (activeFile) {
      setActiveBlockId((prev) =>
        prev && activeFile.blocks.some((b) => b.id === prev)
          ? prev
          : activeFile.blocks[0]?.id ?? null
      );
    }
  }, [activeFile?.path]);

  // Apply deferred in-file find highlight after jumping from GlobalSearchView
  useEffect(() => {
    if (!isSearchTabActive && pendingFindRef.current && manuscriptRef.current) {
      const { query, opts, line } = pendingFindRef.current;
      pendingFindRef.current = null;
      manuscriptRef.current.openFindWithQuery(query, opts, line);
    }
  }, [isSearchTabActive, activeFile?.path]);

  const blockColorsByFile = useMemo(() => {
    const map = new Map<string, Map<string, BlockColor>>();
    if (!manifest) return map;
    for (const f of manifest.files) {
      map.set(f.path, buildFileBlockColors(f, theme, selectedGroupsByFile[f.path]));
    }
    return map;
  }, [manifest, theme, selectedGroupsByFile]);

  const activeBlockColors = useMemo(
    () => (activeFile ? (blockColorsByFile.get(activeFile.path) ?? new Map<string, BlockColor>()) : new Map<string, BlockColor>()),
    [activeFile, blockColorsByFile]
  );

  const activeGroupColors = useMemo(
    () => (activeFile ? buildFileGroupColors(activeFile, theme) : new Map<string, BlockColor>()),
    [activeFile, theme]
  );

  const activeTour = useMemo(() => {
    if (!manifest || !activeTourId) return null;
    return manifest.tours.find((t) => t.id === activeTourId) ?? null;
  }, [manifest, activeTourId]);

  // Map each block in the active file to its continuous Tour step info (1..N)
  const tourStepByBlockId = useMemo(() => {
    const map = new Map<string, TourBlockBadge>();
    if (!activeTour || !activeFile) return map;
    const total = activeTour.steps.length;
    activeTour.steps.forEach((step, idx) => {
      if (step.file_path !== activeFile.path) return;
      const bid =
        step.block_id ??
        activeFile.blocks.find((b) => step.line >= b.start_line && step.line <= b.end_line)?.id;
      if (!bid) return;
      const isCurrent = idx === activeStepIdx;
      const existing = map.get(bid);
      if (!existing || isCurrent) {
        map.set(bid, { stepIdx: idx, stepNum: idx + 1, total, isCurrent });
      }
    });
    return map;
  }, [activeTour, activeStepIdx, activeFile]);

  const openGlobalSearch = useCallback(
    (prefillQuery?: string) => {
      if (typeof prefillQuery === "string") {
        setGlobalSearchQuery(prefillQuery);
      } else {
        const sel = window.getSelection()?.toString().trim();
        if (sel && !sel.includes("\n") && sel.length <= 80) {
          setGlobalSearchQuery(sel);
        }
      }
      changeView("code");
      ensureTabOpen(SEARCH_TAB_ID);
      setActiveTabId(SEARCH_TAB_ID);
    },
    [changeView, ensureTabOpen]
  );

  const openPaletteWith = useCallback((initial = "") => {
    setPaletteInitQuery(initial);
    setPaletteOpen(true);
  }, []);

  const jumpToTarget = useCallback(
    (target: JumpTarget) => {
      if (!manifest) return;
      const normPath = normalizeLogicalPath(target.file_path);
      const targetFile = manifest.files.find((f) => f.path === normPath);
      if (!targetFile) return;

      const targetBlock = target.block_id
        ? targetFile.blocks.find((b) => b.id === target.block_id)
        : target.line
          ? targetFile.blocks.find(
              (b) => target.line! >= b.start_line && target.line! <= b.end_line
            )
          : targetFile.blocks[0];
      const line = target.line ?? targetBlock?.start_line ?? 1;

      changeView("code");
      ensureTabOpen(targetFile.path);
      setActiveTabId(targetFile.path);
      setLastFilePath(targetFile.path);
      if (targetBlock) {
        setActiveBlockId(targetBlock.id);
      }
      setPendingReveal({
        filePath: targetFile.path,
        blockId: targetBlock?.id ?? target.block_id,
        line,
        seq: ++revealSeqRef.current,
      });
    },
    [manifest, changeView, ensureTabOpen]
  );

  const handleJumpSearchResult = useCallback(
    (target: JumpTarget, queryToFind?: string, opts?: SearchOptions) => {
      if (queryToFind && opts) {
        pendingFindRef.current = { query: queryToFind, opts, line: target.line };
      } else {
        pendingFindRef.current = null;
      }
      jumpToTarget(target);
    },
    [jumpToTarget]
  );

  const handleResetSearchFilters = useCallback(() => {
    setGlobalSearchOpts({ caseSensitive: false, wholeWord: false, regex: false });
    setGlobalIncludeFilter("");
    setGlobalExcludeFilter("");
  }, []);

  const handleOpenFile = useCallback(
    (filePath: string) => {
      if (!manifest) return;
      const normPath = normalizeLogicalPath(filePath);
      if (!manifest.files.some((f) => f.path === normPath)) return;
      changeView("code");
      ensureTabOpen(normPath);
      setActiveTabId(normPath);
      setLastFilePath(normPath);
    },
    [manifest, changeView, ensureTabOpen]
  );

  const handleSelectTab = useCallback(
    (tabId: string) => {
      changeView("code");
      setActiveTabId(tabId);
      if (tabId !== SEARCH_TAB_ID) {
        setLastFilePath(tabId);
      }
    },
    [changeView]
  );

  const handleCloseTab = useCallback(
    (tabId: string) => {
      setOpenTabs((prev) => {
        if (prev.length <= 1 && tabId !== SEARCH_TAB_ID) return prev;
        const idx = prev.indexOf(tabId);
        const next = prev.filter((p) => p !== tabId);
        if (next.length === 0 && lastFilePath) {
          next.push(lastFilePath);
        }
        if (tabId === activeTabId) {
          const fallback = next[Math.min(idx, next.length - 1)] ?? next[0] ?? null;
          setActiveTabId(fallback);
          if (fallback && fallback !== SEARCH_TAB_ID) setLastFilePath(fallback);
        }
        return next;
      });
    },
    [activeTabId, lastFilePath]
  );

  const handleReorderTab = useCallback(
    (sourceId: string, targetId: string, placeAfter: boolean) => {
      if (sourceId === targetId) return;
      setOpenTabs((prev) => {
        const fromIdx = prev.indexOf(sourceId);
        const toIdx = prev.indexOf(targetId);
        if (fromIdx < 0 || toIdx < 0) return prev;
        const next = [...prev];
        const [moved] = next.splice(fromIdx, 1);
        const newTargetIdx = next.indexOf(targetId);
        if (newTargetIdx < 0) return prev;
        next.splice(placeAfter ? newTargetIdx + 1 : newTargetIdx, 0, moved);
        return next;
      });
    },
    []
  );

  const handleStepBlock = useCallback(
    (delta: -1 | 1) => {
      if (!activeFile || activeFile.blocks.length === 0) return;
      const list = activeFile.blocks;
      const idx = list.findIndex((b) => b.id === activeBlockId);
      const nextIdx = idx < 0 ? 0 : Math.max(0, Math.min(list.length - 1, idx + delta));
      const nextBlock = list[nextIdx];
      if (nextBlock) {
        setActiveBlockId(nextBlock.id);
        manuscriptRef.current?.revealLine(nextBlock.start_line, nextBlock.id);
      }
    },
    [activeFile, activeBlockId]
  );

  const handleSelectTour = useCallback(
    (tourId: string | null) => {
      if (!manifest || !tourId) {
        setActiveTourId(null);
        setActiveStepIdx(0);
        return;
      }
      const tour = manifest.tours.find((t) => t.id === tourId);
      if (!tour || tour.steps.length === 0) return;
      setActiveTourId(tour.id);
      setActiveStepIdx(0);
      const first = tour.steps[0];
      jumpToTarget({ file_path: first.file_path, block_id: first.block_id, line: first.line });
    },
    [manifest, jumpToTarget]
  );

  const handleStepTour = useCallback(
    (nextIdx: number) => {
      if (!activeTour) return;
      const clamped = Math.max(0, Math.min(activeTour.steps.length - 1, nextIdx));
      setActiveStepIdx(clamped);
      const step = activeTour.steps[clamped];
      if (step) {
        jumpToTarget({ file_path: step.file_path, block_id: step.block_id, line: step.line });
      }
    },
    [activeTour, jumpToTarget]
  );

  const handleSaveComment = useCallback(
    (comment: ReviewComment) => {
      if (!manifest) return;
      setComments((prev) => {
        const idx = prev.findIndex((c) => c.id === comment.id);
        const next = idx >= 0 ? prev.map((c, i) => (i === idx ? comment : c)) : [...prev, comment];
        writeLocalComments(manifest.map_id, next);
        return next;
      });
    },
    [manifest]
  );

  const handleDeleteComment = useCallback(
    (commentId: string) => {
      if (!manifest) return;
      setComments((prev) => {
        const next = prev.filter((c) => c.id !== commentId);
        writeLocalComments(manifest.map_id, next);
        return next;
      });
    },
    [manifest]
  );

  const handleImportComments = useCallback(
    (imported: ReviewComment[]) => {
      if (!manifest) return;
      setComments((prev) => {
        const byId = new Map<string, ReviewComment>();
        for (const c of prev) byId.set(c.id, c);
        for (const c of imported) byId.set(c.id, c);
        const merged = Array.from(byId.values());
        writeLocalComments(manifest.map_id, merged);
        return merged;
      });
    },
    [manifest]
  );

  const handleChangeExportDir = useCallback((dir: string) => {
    setExportDir(dir);
    writeStoredExportDir(dir);
  }, []);

  const handleOpenJsonFile = useCallback(async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text());
      const boot = parseBootstrapPayload(parsed);
      if (!boot) throw new Error("空文件或格式错误");
      setManifest(boot.manifest);
      setEmbeddedFiles(boot.files);
      setComments(readLocalComments(boot.manifest.map_id));
      const first = boot.manifest.files[0]?.path ?? null;
      setActiveTabId(first);
      setLastFilePath(first);
      setOpenTabs(first ? [first] : []);
      setActiveBlockId(boot.manifest.files[0]?.blocks[0]?.id ?? null);
      setSelectedGroupsByFile({});
      setActiveTourId(null);
      setView("code");
    } catch (err) {
      window.alert(`无法解析 JSON 文件：${String(err)}`);
    }
  }, []);

  const activeFileSelectedGroupIds = useMemo(
    () => (activeFile ? (selectedGroupsByFile[activeFile.path] ?? []) : []),
    [activeFile, selectedGroupsByFile]
  );

  const highlightedBlockIds = useMemo<Set<string> | null>(() => {
    if (!activeFile?.groups || activeFile.groups.length === 0) return null;
    if (activeFileSelectedGroupIds.length === 0) return null;
    const picked = new Set(activeFileSelectedGroupIds);
    const ids = new Set<string>();
    for (const g of activeFile.groups) {
      if (picked.has(g.id)) {
        for (const bid of g.block_ids) ids.add(bid);
      }
    }
    return ids.size > 0 ? ids : null;
  }, [activeFile, activeFileSelectedGroupIds]);

  const handleToggleFileGroup = useCallback(
    (groupId: string, multi: boolean) => {
      if (!activeFile) return;
      const fp = activeFile.path;
      setSelectedGroupsByFile((prev) => {
        const cur = prev[fp] ?? [];
        let next: string[];
        if (multi) {
          next = cur.includes(groupId) ? cur.filter((id) => id !== groupId) : [...cur, groupId];
        } else {
          next = cur.length === 1 && cur[0] === groupId ? [] : [groupId];
        }
        if (next.length === 0) {
          const copy = { ...prev };
          delete copy[fp];
          return copy;
        }
        return { ...prev, [fp]: next };
      });
    },
    [activeFile]
  );

  const handleClearFileGroups = useCallback(() => {
    if (!activeFile) return;
    const fp = activeFile.path;
    setSelectedGroupsByFile((prev) => {
      if (!(fp in prev)) return prev;
      const copy = { ...prev };
      delete copy[fp];
      return copy;
    });
  }, [activeFile]);

  // VS Code-aligned global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();

      // Ctrl+Shift+F / ⌘⇧F -> Cross-file Global Search
      if (mod && e.shiftKey && k === "f") {
        e.preventDefault();
        openGlobalSearch();
        return;
      }

      // Ctrl+Shift+P / ⌘⇧P -> Command Palette (>)
      if (mod && e.shiftKey && k === "p") {
        e.preventDefault();
        openPaletteWith(">");
        return;
      }

      // Ctrl+G -> Go to Line (:)
      if (mod && !e.shiftKey && k === "g") {
        e.preventDefault();
        openPaletteWith(":");
        return;
      }

      // Ctrl+P / ⌘P (and Ctrl+K / ⌘K alias) -> Quick Open
      if (mod && !e.shiftKey && (k === "p" || k === "k")) {
        e.preventDefault();
        if (paletteOpen) {
          setPaletteOpen(false);
        } else {
          openPaletteWith("");
        }
        return;
      }

      // Ctrl+B / ⌘B -> Toggle FileTree sidebar
      if (mod && !e.shiftKey && k === "b") {
        e.preventDefault();
        setShowTree((s) => !s);
        return;
      }

      if (e.key === "Escape") {
        if (paletteOpen) {
          setPaletteOpen(false);
          return;
        }
        if (reviewPopoverOpen) {
          setReviewPopoverOpen(false);
          return;
        }
        if (showTree && (isNarrowLayout || view === "diagrams")) {
          setShowTree(false);
          return;
        }
        if (activeTourId) {
          setActiveTourId(null);
          return;
        }
        if (highlightedBlockIds !== null) {
          handleClearFileGroups();
          return;
        }
        return;
      }

      if (isTypingTarget(e.target) || mod || e.altKey) return;

      if (gChordActiveRef.current) {
        gChordActiveRef.current = false;
        if (gChordTimerRef.current !== null) {
          window.clearTimeout(gChordTimerRef.current);
          gChordTimerRef.current = null;
        }
        if (k === "d" && (manifest?.diagrams.length ?? 0) > 0) {
          e.preventDefault();
          changeView("diagrams");
          return;
        }
        if (k === "c") {
          e.preventDefault();
          changeView("code");
          return;
        }
      }
      if (k === "g") {
        gChordActiveRef.current = true;
        if (gChordTimerRef.current !== null) window.clearTimeout(gChordTimerRef.current);
        gChordTimerRef.current = window.setTimeout(() => {
          gChordActiveRef.current = false;
        }, 650);
        return;
      }

      if (activeTour && view === "code" && !isSearchTabActive) {
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          handleStepTour(activeStepIdx - 1);
          return;
        }
        if (e.key === "ArrowRight") {
          e.preventDefault();
          handleStepTour(activeStepIdx + 1);
          return;
        }
      }

      if (view === "code" && !isSearchTabActive && activeFile) {
        if (e.key === "[" || k === "k") {
          e.preventDefault();
          handleStepBlock(-1);
          return;
        }
        if (e.key === "]" || k === "j") {
          e.preventDefault();
          handleStepBlock(1);
          return;
        }
        if (k === "c" && activeBlockId) {
          e.preventDefault();
          manuscriptRef.current?.openCommentForBlock(activeBlockId);
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    manifest?.diagrams.length,
    paletteOpen,
    reviewPopoverOpen,
    showTree,
    isNarrowLayout,
    activeTourId,
    activeTour,
    activeStepIdx,
    view,
    isSearchTabActive,
    activeFile,
    activeBlockId,
    openGlobalSearch,
    openPaletteWith,
    handleStepTour,
    handleStepBlock,
    changeView,
    highlightedBlockIds,
    handleClearFileGroups,
  ]);

  // VS Code-style FileTree drag resize + drag-all-the-way-left to collapse
  const startTreeResize = (startEvent: React.PointerEvent<HTMLDivElement>) => {
    startEvent.preventDefault();
    const startX = startEvent.clientX;
    const startW = effectiveTreeWidth;
    let willCollapse = false;
    let lastClamped = startW;

    const onMove = (e: PointerEvent) => {
      const rawWidth = Math.round(startW + (e.clientX - startX));
      if (rawWidth < 110) {
        willCollapse = true;
        setTreeCollapsing(true);
        return;
      }
      willCollapse = false;
      setTreeCollapsing(false);
      lastClamped = Math.max(160, Math.min(maxTreeWidth, rawWidth));
      setTreeWidth(lastClamped);
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setTreeCollapsing(false);
      if (willCollapse) {
        setTreeWidth(startW);
        setShowTree(false);
        return;
      }
      try {
        window.localStorage.setItem("codemap:treeWidth", String(lastClamped));
      } catch {
        // Ignore
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const commentCountByFile = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of comments) {
      map.set(c.file_path, (map.get(c.file_path) ?? 0) + 1);
    }
    return map;
  }, [comments]);

  return (
    <div
      className={`cm-app${dragActive ? " is-drag-over" : ""}`}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragActive(false);
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragActive(false);
        const f = e.dataTransfer.files?.[0];
        if (f && f.name.toLowerCase().endsWith(".json")) {
          void handleOpenJsonFile(f);
        }
      }}
    >
      <TopBar
        manifest={manifest}
        view={view}
        showTree={showTree}
        isSearchActive={isSearchTabActive}
        activeTour={activeTour}
        activeStepIdx={activeStepIdx}
        commentCount={comments.length}
        theme={theme}
        onToggleTree={() => setShowTree((s) => !s)}
        onChangeView={changeView}
        onSelectTour={handleSelectTour}
        onToggleReviewPopover={() => setReviewPopoverOpen((o) => !o)}
        reviewOpen={reviewPopoverOpen}
        onOpenGlobalSearch={() => openGlobalSearch()}
        onOpenPalette={() => openPaletteWith("")}
        onToggleTheme={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
        onFoldAll={() => manuscriptRef.current?.foldAll()}
        onUnfoldAll={() => manuscriptRef.current?.unfoldAll()}
        onOpenFind={() => manuscriptRef.current?.openFind()}
        onOpenJsonFile={(f) => void handleOpenJsonFile(f)}
        reviewAnchorRef={reviewAnchorRef}
      />

      {view === "code" && manifest && openTabs.length > 0 && (
        <FileTabs
          openTabs={openTabs}
          activeTabId={activeTabId}
          searchQuery={globalSearchQuery}
          commentCountByFile={commentCountByFile}
          onSelectTab={handleSelectTab}
          onCloseTab={handleCloseTab}
          onReorderTab={handleReorderTab}
          onAddTab={() => openPaletteWith("")}
        />
      )}

      {view === "code" && !isSearchTabActive && manifest && activeFile && (activeFile.groups?.length ?? 0) > 0 && (
        <FileGroupBar
          groups={activeFile.groups!}
          groupColors={activeGroupColors}
          selectedGroupIds={activeFileSelectedGroupIds}
          matchedBlockCount={highlightedBlockIds?.size ?? activeFile.blocks.length}
          totalBlockCount={activeFile.blocks.length}
          onToggleGroup={handleToggleFileGroup}
          onClear={handleClearFileGroups}
        />
      )}

      {!manifest ? (
        <main className="cm-center-state">
          <div className="cm-empty-box">
            <h2>CodeMap</h2>
            <p>使用 `codemap build map.codemap.json -o map.html` 生成，或直接拖入 JSON 文件。</p>
            <label className="cm-primary-btn cm-upload-label">
              <IconUpload size={14} />
              <span>选择本地 JSON 文件</span>
              <input
                type="file"
                accept=".json,application/json"
                className="cm-hidden-input"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleOpenJsonFile(f);
                }}
              />
            </label>
          </div>
        </main>
      ) : view === "diagrams" ? (
        <main className="cm-main-overview">
          {showTree && (
            <FileTree
              manifest={manifest}
              commentCountByFile={commentCountByFile}
              activeFilePath={activeFile?.path ?? null}
              isDrawer={true}
              width={treeWidth}
              onSelectFile={handleOpenFile}
              onClose={() => setShowTree(false)}
            />
          )}
          <DiagramView
            manifest={manifest}
            theme={theme}
            onJump={(target) => jumpToTarget(target)}
            onStartTour={(tourId) => handleSelectTour(tourId)}
          />
        </main>
      ) : (
        <main className="cm-main-code">
          {showTree ? (
            isNarrowLayout ? (
              <FileTree
                manifest={manifest}
                commentCountByFile={commentCountByFile}
                activeFilePath={isSearchTabActive ? null : (activeFile?.path ?? null)}
                isDrawer={true}
                width={treeWidth}
                onSelectFile={handleOpenFile}
                onClose={() => setShowTree(false)}
              />
            ) : (
              <>
                <div className={`cm-tree-wrap${treeCollapsing ? " is-collapsing" : ""}`}>
                  <FileTree
                    manifest={manifest}
                    commentCountByFile={commentCountByFile}
                    activeFilePath={isSearchTabActive ? null : (activeFile?.path ?? null)}
                    isDrawer={false}
                    width={effectiveTreeWidth}
                    onSelectFile={handleOpenFile}
                    onClose={() => setShowTree(false)}
                  />
                </div>
                <div
                  className={`cm-resize-handle${treeCollapsing ? " is-collapsing" : ""}`}
                  onPointerDown={startTreeResize}
                  title="拖拽调整宽度，拖到最左自动收起"
                />
              </>
            )
          ) : (
            !isNarrowLayout && (
              <button
                type="button"
                className="cm-tree-edge-toggle"
                onClick={() => setShowTree(true)}
                title="展开文件树 (Ctrl+B)"
                aria-label="展开文件树"
              >
                <IconChevronRight size={13} />
              </button>
            )
          )}

          <div className="cm-code-pane">
            {isSearchTabActive ? (
              <GlobalSearchView
                manifest={manifest}
                embeddedFiles={embeddedFiles}
                comments={comments}
                blockColorsByFile={blockColorsByFile}
                query={globalSearchQuery}
                options={globalSearchOpts}
                includeFilter={globalIncludeFilter}
                excludeFilter={globalExcludeFilter}
                kind={globalSearchKind}
                onQueryChange={setGlobalSearchQuery}
                onOptionsChange={setGlobalSearchOpts}
                onIncludeChange={setGlobalIncludeFilter}
                onExcludeChange={setGlobalExcludeFilter}
                onKindChange={setGlobalSearchKind}
                onResetFilters={handleResetSearchFilters}
                onJumpResult={handleJumpSearchResult}
              />
            ) : activeFile ? (
              <CodeManuscriptView
                ref={manuscriptRef}
                file={activeFile}
                content={fileContent}
                theme={theme}
                blockColors={activeBlockColors}
                activeBlockId={activeBlockId}
                highlightedBlockIds={highlightedBlockIds}
                tourStepByBlockId={tourStepByBlockId}
                pendingReveal={pendingReveal}
                foldedBlockIds={foldedBlockIds}
                comments={comments}
                isNarrow={isCodePaneNarrow}
                onActiveBlockChange={setActiveBlockId}
                onJumpTourStep={handleStepTour}
                onRevealConsumed={(seq) => {
                  setPendingReveal((cur) => (cur && cur.seq === seq ? null : cur));
                }}
                onFoldStateChange={setFoldedBlockIds}
                onSaveComment={handleSaveComment}
                onDeleteComment={handleDeleteComment}
                onJumpRef={(target) => jumpToTarget(target)}
              />
            ) : (
              <div className="cm-center-state">此代码地图不包含源码文件。</div>
            )}

            {activeTour && !isSearchTabActive && (
              <TourPill
                tour={activeTour}
                stepIdx={activeStepIdx}
                onStep={handleStepTour}
                onExit={() => setActiveTourId(null)}
              />
            )}
          </div>
        </main>
      )}

      {reviewPopoverOpen && manifest && (
        <ReviewPopover
          manifest={manifest}
          comments={comments}
          exportDir={exportDir}
          onChangeExportDir={handleChangeExportDir}
          anchorRef={reviewAnchorRef}
          onJump={(target) => jumpToTarget(target)}
          onDeleteComment={handleDeleteComment}
          onImportComments={handleImportComments}
          onClose={() => setReviewPopoverOpen(false)}
        />
      )}

      {paletteOpen && manifest && (
        <CommandPalette
          manifest={manifest}
          embeddedFiles={embeddedFiles}
          blockColorsByFile={blockColorsByFile}
          openTabs={openTabs}
          activeFilePath={activeFile?.path ?? null}
          initialQuery={paletteInitQuery}
          view={view}
          theme={theme}
          onJump={(target) => jumpToTarget(target)}
          onSelectTour={handleSelectTour}
          onOpenGlobalSearch={(q) => openGlobalSearch(q)}
          onOpenReviewPopover={() => setReviewPopoverOpen(true)}
          onChangeView={changeView}
          onToggleTheme={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
          onToggleTree={() => setShowTree((s) => !s)}
          onFoldAll={() => manuscriptRef.current?.foldAll()}
          onUnfoldAll={() => manuscriptRef.current?.unfoldAll()}
          onClose={() => setPaletteOpen(false)}
        />
      )}

      {dragActive && (
        <div className="cm-drop-overlay">
          <div className="cm-drop-card">松开以打开本地 .codemap.json 文件</div>
        </div>
      )}
    </div>
  );
};
