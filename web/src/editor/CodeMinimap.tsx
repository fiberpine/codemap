import React, { useCallback, useEffect, useMemo, useRef } from "react";
import type { Block, SourceFile, ThemeMode } from "../types";
import type { BlockColor } from "../theme/tokens";

interface CodeMinimapProps {
  file: SourceFile;
  rawLines: string[];
  blockColors: Map<string, BlockColor>;
  activeBlockId: string | null;
  highlightedBlockIds: Set<string> | null;
  tourCurrentBlockId: string | null;
  searchHitLines: Set<number>;
  theme: ThemeMode;
  scrollContainerRef: React.RefObject<HTMLDivElement>;
  compact?: boolean;
}

interface LineMeta {
  indent: number;
  length: number;
  isComment: boolean;
  blockId: string | null;
  accentHex: string | null;
  bgTint: string | null;
}

const COMMENT_RE = /^\s*(\/\/|\/\*|\*|#|--|<!--)/;

export const CodeMinimap: React.FC<CodeMinimapProps> = ({
  file,
  rawLines,
  blockColors,
  activeBlockId,
  highlightedBlockIds,
  tourCurrentBlockId,
  searchHitLines,
  theme,
  scrollContainerRef,
  compact = false,
}) => {
  const railRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lensRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ active: boolean; pointerId: number; grabOffset: number }>({
    active: false,
    pointerId: -1,
    grabOffset: 0,
  });

  const lineMetas = useMemo(() => {
    const sorted = [...file.blocks].sort((a, b) => a.start_line - b.start_line);

    const lineToBlock = new Map<number, Block>();
    for (const blk of sorted) {
      for (let ln = blk.start_line; ln <= blk.end_line; ln++) {
        lineToBlock.set(ln, blk);
      }
    }

    return rawLines.map<LineMeta>((text, idx) => {
      const blk = lineToBlock.get(idx + 1) ?? null;
      const col = blk ? blockColors.get(blk.id) : undefined;
      const trimmed = text.trimStart();
      return {
        indent: Math.min(40, text.length - trimmed.length),
        length: Math.min(110, trimmed.length),
        isComment: COMMENT_RE.test(text),
        blockId: blk?.id ?? null,
        accentHex: col?.accent ?? null,
        bgTint: col?.bgRest ?? null,
      };
    });
  }, [file.blocks, rawLines, blockColors]);

  const syncLens = useCallback(() => {
    const scroller = scrollContainerRef.current;
    const rail = railRef.current;
    const lens = lensRef.current;
    if (!scroller || !rail || !lens) return;

    const railH = rail.clientHeight;
    const scrollH = scroller.scrollHeight;
    const clientH = scroller.clientHeight;
    if (railH <= 0 || scrollH <= 0) return;

    const ratio = Math.min(1, clientH / scrollH);
    const lensH = Math.max(28, Math.round(railH * ratio));
    const maxScroll = Math.max(1, scrollH - clientH);
    const maxTop = Math.max(0, railH - lensH);
    const top = Math.round((scroller.scrollTop / maxScroll) * maxTop);

    lens.style.height = `${lensH}px`;
    lens.style.transform = `translateY(${top}px)`;
  }, [scrollContainerRef]);

  const drawCanvas = useCallback(() => {
    const rail = railRef.current;
    const canvas = canvasRef.current;
    if (!rail || !canvas) return;

    const w = rail.clientWidth;
    const h = rail.clientHeight;
    if (w <= 0 || h <= 0) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const total = Math.max(1, lineMetas.length);
    const scaleY = h / total;
    const lineH = Math.max(1, Math.min(2.2, scaleY));
    const isDark = theme === "dark";

    let runStart = 0;
    while (runStart < total) {
      const bId = lineMetas[runStart].blockId;
      let runEnd = runStart;
      while (runEnd + 1 < total && lineMetas[runEnd + 1].blockId === bId) {
        runEnd++;
      }
      const bg = lineMetas[runStart].bgTint;
      const accent = lineMetas[runStart].accentHex;
      if (bId && bg) {
        const y0 = runStart * scaleY;
        const bh = Math.max(1, (runEnd - runStart + 1) * scaleY + 0.5);
        const isGroupMatch = highlightedBlockIds !== null && highlightedBlockIds.has(bId);
        const isDimmed = highlightedBlockIds !== null && !isGroupMatch;

        ctx.globalAlpha = isDimmed ? 0.16 : 1;
        ctx.fillStyle = bg;
        ctx.fillRect(0, y0, w, bh);

        if (accent) {
          ctx.fillStyle = accent;
          const isFocus = bId === activeBlockId || bId === tourCurrentBlockId || isGroupMatch;
          ctx.globalAlpha = isDimmed ? 0.16 : isFocus ? 0.98 : 0.72;
          ctx.fillRect(0, y0, isFocus ? 3 : compact ? 3 : 2, bh);
        }
      }
      runStart = runEnd + 1;
    }
    ctx.globalAlpha = 1;

    if (!compact) {
      const xPad = w < 54 ? 4 : 6;
      const maxW = Math.max(8, w - xPad * 2);
      const stride = total > 2400 ? Math.ceil(total / 1200) : 1;

      for (let i = 0; i < total; i += stride) {
        const m = lineMetas[i];
        if (m.length === 0) continue;
        const y = i * scaleY;
        const x = xPad + (m.indent / 40) * (maxW * 0.32);
        const barW = Math.max(2, Math.min(maxW - (x - xPad), (m.length / 110) * maxW));
        const isGroupMatch = highlightedBlockIds !== null && m.blockId !== null && highlightedBlockIds.has(m.blockId);
        const isDimmed = highlightedBlockIds !== null && !isGroupMatch;

        if (m.isComment) {
          ctx.fillStyle = isDark ? "#2dd4bf" : "#0f766e";
          ctx.globalAlpha = isDimmed ? 0.12 : 0.52;
        } else if (m.accentHex) {
          ctx.fillStyle = m.accentHex;
          ctx.globalAlpha = isDimmed ? 0.14 : isGroupMatch ? 0.85 : m.blockId === activeBlockId ? 0.72 : 0.56;
        } else {
          ctx.fillStyle = isDark ? "#8b949e" : "#64748b";
          ctx.globalAlpha = isDimmed ? 0.12 : 0.35;
        }
        ctx.fillRect(x, y, barW, lineH);
      }
      ctx.globalAlpha = 1;
    }

    if (searchHitLines.size > 0) {
      ctx.fillStyle = "#f59e0b";
      for (const ln of searchHitLines) {
        const y = (ln - 1) * scaleY;
        ctx.fillRect(0, y, w, Math.max(2.5, lineH + 1));
      }
    }
  }, [lineMetas, activeBlockId, highlightedBlockIds, tourCurrentBlockId, searchHitLines, theme, compact]);

  useEffect(() => {
    drawCanvas();
    syncLens();
  }, [drawCanvas, syncLens]);

  useEffect(() => {
    const scroller = scrollContainerRef.current;
    const rail = railRef.current;
    if (!scroller || !rail) return;

    let rafId: number | null = null;
    const onScroll = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        syncLens();
      });
    };

    const ro = new ResizeObserver(() => {
      drawCanvas();
      syncLens();
    });
    ro.observe(rail);
    ro.observe(scroller);
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      ro.disconnect();
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [scrollContainerRef, drawCanvas, syncLens]);

  const scrubToClientY = useCallback(
    (clientY: number, grabOffset: number) => {
      const scroller = scrollContainerRef.current;
      const rail = railRef.current;
      const lens = lensRef.current;
      if (!scroller || !rail || !lens) return;

      const railRect = rail.getBoundingClientRect();
      const lensH = lens.offsetHeight || 32;
      const maxTop = Math.max(1, railRect.height - lensH);
      const targetTop = Math.max(0, Math.min(maxTop, clientY - railRect.top - grabOffset));
      const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      scroller.scrollTop = (targetTop / maxTop) * maxScroll;
      syncLens();
    },
    [scrollContainerRef, syncLens]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const lens = lensRef.current;
    const rail = railRef.current;
    if (!lens || !rail) return;

    e.preventDefault();
    const lensRect = lens.getBoundingClientRect();
    const insideLens = e.clientY >= lensRect.top && e.clientY <= lensRect.bottom;
    const grabOffset = insideLens ? e.clientY - lensRect.top : lensRect.height / 2;

    dragRef.current = { active: true, pointerId: e.pointerId, grabOffset };
    e.currentTarget.setPointerCapture(e.pointerId);
    scrubToClientY(e.clientY, grabOffset);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active || dragRef.current.pointerId !== e.pointerId) return;
    scrubToClientY(e.clientY, dragRef.current.grabOffset);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  return (
    <aside
      ref={railRef}
      className={`cm-minimap-rail${compact ? " is-compact" : ""}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      aria-label="代码缩略图"
      title="点击或拖拽快速定位代码位置"
    >
      <canvas ref={canvasRef} className="cm-minimap-canvas" />
      <div ref={lensRef} className="cm-minimap-lens" />
    </aside>
  );
};
