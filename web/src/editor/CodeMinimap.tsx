import React, { useCallback, useEffect, useMemo, useRef } from "react";
import type { Block, SourceFile, ThemeMode } from "../types";
import type { BlockColor } from "../theme/tokens";

interface CodeMinimapProps {
  file: SourceFile;
  rawLines: string[];
  blockColors: Map<string, BlockColor>;
  activeBlockId: string | null;
  highlightedBlockIds: Set<string> | null;
  foldedBlockIds: Set<string>;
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
const MIN_LENS_HEIGHT = 14;

/**
 * Full-file DOM-proportional vertical minimap.
 * Maps every rendered `.cm-band` (accounting for folded blocks, sticky note heights,
 * and review comments) into the exact same `offset / scrollHeight` coordinate space
 * as the viewport lens so scroll progress and minimap bands stay 1:1 aligned.
 */
export const CodeMinimap: React.FC<CodeMinimapProps> = ({
  file,
  rawLines,
  blockColors,
  activeBlockId,
  highlightedBlockIds,
  foldedBlockIds,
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

  const computeLensMetrics = useCallback(() => {
    const scroller = scrollContainerRef.current;
    const rail = railRef.current;
    if (!scroller || !rail) return null;

    const railH = rail.clientHeight;
    const scrollH = Math.max(1, scroller.scrollHeight);
    const clientH = scroller.clientHeight;
    if (railH <= 0 || clientH <= 0) return null;

    const actualH = Math.min(railH, (clientH / scrollH) * railH);
    const displayH = Math.min(railH, Math.max(MIN_LENS_HEIGHT, Math.round(actualH)));
    const maxTop = Math.max(0, railH - displayH);
    const maxScroll = Math.max(0, scrollH - clientH);

    let top = 0;
    if (maxScroll > 0) {
      const viewCenterY = ((scroller.scrollTop + clientH / 2) / scrollH) * railH;
      top = Math.max(0, Math.min(maxTop, viewCenterY - displayH / 2));
    }

    return { railH, scrollH, clientH, maxScroll, displayH, maxTop, top };
  }, [scrollContainerRef]);

  const syncLens = useCallback(() => {
    const lens = lensRef.current;
    const m = computeLensMetrics();
    if (!lens || !m) return;

    lens.style.height = `${m.displayH}px`;
    lens.style.transform = `translateY(${Math.round(m.top)}px)`;
  }, [computeLensMetrics]);

  const drawCanvas = useCallback(() => {
    const rail = railRef.current;
    const canvas = canvasRef.current;
    const scroller = scrollContainerRef.current;
    if (!rail || !canvas || !scroller) return;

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

    const sheet = scroller.firstElementChild as HTMLElement | null;
    const scrollH = Math.max(1, scroller.scrollHeight);
    const isDark = theme === "dark";
    const xPad = w < 54 ? 4 : 6;
    const maxW = Math.max(8, w - xPad * 2);

    const drawCodeBar = (m: LineMeta, y: number, barH: number, isDimmed: boolean, isGroupMatch: boolean) => {
      if (m.length === 0) return;
      const x = xPad + (m.indent / 40) * (maxW * 0.32);
      const barW = Math.max(2, Math.min(maxW - (x - xPad), (m.length / 110) * maxW));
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
      ctx.fillRect(x, y, barW, barH);
    };

    const bands = sheet ? Array.from(sheet.querySelectorAll<HTMLElement>(":scope > .cm-band")) : [];

    if (sheet && bands.length > 0) {
      const sheetTop = sheet.getBoundingClientRect().top;
      const bandRanges: Array<{ start: number; end: number; y0: number; bh: number }> = [];

      for (const bandEl of bands) {
        const bRect = bandEl.getBoundingClientRect();
        const domTop = bRect.top - sheetTop;
        const domH = bRect.height;
        if (domH <= 0) continue;

        const y0 = (domTop / scrollH) * h;
        const bh = Math.max(1, (domH / scrollH) * h);
        const bId = bandEl.dataset.blockId || null;
        const startLine = Number(bandEl.dataset.bandStart) || 1;
        const endLine = Number(bandEl.dataset.bandEnd) || startLine;
        bandRanges.push({ start: startLine, end: endLine, y0, bh });

        const isGroupMatch = highlightedBlockIds !== null && bId !== null && highlightedBlockIds.has(bId);
        const isDimmed = highlightedBlockIds !== null && !isGroupMatch;

        if (bId) {
          const col = blockColors.get(bId);
          if (col) {
            ctx.globalAlpha = isDimmed ? 0.16 : 1;
            ctx.fillStyle = col.bgRest;
            ctx.fillRect(0, y0, w, bh + 0.5);

            const isFocus = bId === activeBlockId || bId === tourCurrentBlockId || isGroupMatch;
            ctx.fillStyle = col.accent;
            ctx.globalAlpha = isDimmed ? 0.16 : isFocus ? 0.98 : 0.72;
            ctx.fillRect(0, y0, isFocus ? 3 : compact ? 3 : 2, bh + 0.5);
          }
        }

        if (!compact && lineMetas.length > 0) {
          const codeEl = bandEl.querySelector<HTMLElement>(".cm-code-lines");
          const cRect = codeEl ? codeEl.getBoundingClientRect() : bRect;
          const codeY0 = ((cRect.top - sheetTop) / scrollH) * h;
          const codeH = Math.max(1, (cRect.height / scrollH) * h);
          const span = Math.max(1, endLine - startLine + 1);
          const isFolded = Boolean(bId && foldedBlockIds.has(bId) && span >= 4);

          if (isFolded) {
            const edgeCount = span >= 6 ? 2 : 1;
            const visibleIndices: number[] = [];
            for (let i = 0; i < edgeCount; i++) visibleIndices.push(startLine - 1 + i);
            for (let i = edgeCount; i > 0; i--) visibleIndices.push(endLine - i);
            const step = codeH / Math.max(1, visibleIndices.length + 1);
            const barH = Math.max(1, Math.min(2, step * 0.7));
            visibleIndices.forEach((lineIdx, pos) => {
              const m = lineMetas[lineIdx];
              if (!m) return;
              const slot = pos < edgeCount ? pos : pos + 1;
              drawCodeBar(m, codeY0 + slot * step, barH, isDimmed, isGroupMatch);
            });
          } else {
            const lineScaleY = codeH / span;
            const barH = Math.max(1, Math.min(2.2, lineScaleY));
            const stride = span > 800 ? Math.ceil(span / 400) : 1;
            for (let offset = 0; offset < span; offset += stride) {
              const m = lineMetas[startLine - 1 + offset];
              if (!m) continue;
              drawCodeBar(m, codeY0 + offset * lineScaleY, barH, isDimmed, isGroupMatch);
            }
          }
        }
      }

      ctx.globalAlpha = 1;

      if (searchHitLines.size > 0) {
        ctx.fillStyle = "#f59e0b";
        for (const ln of searchHitLines) {
          const lineEl = sheet.querySelector<HTMLElement>(`[data-line="${ln}"]`);
          let y: number | null = null;
          if (lineEl) {
            y = ((lineEl.getBoundingClientRect().top - sheetTop) / scrollH) * h;
          } else {
            const owner = bandRanges.find((r) => ln >= r.start && ln <= r.end);
            if (owner) y = owner.y0 + owner.bh / 2;
          }
          if (y !== null) {
            ctx.fillRect(0, y, w, 2.5);
          }
        }
      }
      return;
    }

    // Fallback before initial DOM bands mount
    const total = Math.max(1, lineMetas.length);
    const scaleY = h / total;
    for (let i = 0; i < total; i++) {
      const m = lineMetas[i];
      if (m.bgTint) {
        ctx.fillStyle = m.bgTint;
        ctx.fillRect(0, i * scaleY, w, Math.max(1, scaleY));
      }
    }
  }, [
    scrollContainerRef,
    lineMetas,
    blockColors,
    activeBlockId,
    highlightedBlockIds,
    foldedBlockIds,
    tourCurrentBlockId,
    searchHitLines,
    theme,
    compact,
  ]);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      drawCanvas();
      syncLens();
    });
    return () => cancelAnimationFrame(raf);
  }, [drawCanvas, syncLens, file.path]);

  useEffect(() => {
    const scroller = scrollContainerRef.current;
    const rail = railRef.current;
    if (!scroller || !rail) return;

    let scrollRafId: number | null = null;
    const onScroll = () => {
      if (scrollRafId !== null) return;
      scrollRafId = requestAnimationFrame(() => {
        scrollRafId = null;
        syncLens();
      });
    };

    let resizeRafId: number | null = null;
    const onResize = () => {
      if (resizeRafId !== null) return;
      resizeRafId = requestAnimationFrame(() => {
        resizeRafId = null;
        drawCanvas();
        syncLens();
      });
    };

    const ro = new ResizeObserver(onResize);
    ro.observe(rail);
    ro.observe(scroller);
    const sheet = scroller.firstElementChild;
    if (sheet) ro.observe(sheet);

    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      ro.disconnect();
      if (scrollRafId !== null) cancelAnimationFrame(scrollRafId);
      if (resizeRafId !== null) cancelAnimationFrame(resizeRafId);
    };
  }, [scrollContainerRef, drawCanvas, syncLens, file.path]);

  const scrubToClientY = useCallback(
    (clientY: number, grabOffset: number) => {
      const scroller = scrollContainerRef.current;
      const rail = railRef.current;
      const m = computeLensMetrics();
      if (!scroller || !rail || !m || m.maxScroll <= 0) return;

      const railRect = rail.getBoundingClientRect();
      const targetTop = Math.max(0, Math.min(m.maxTop, clientY - railRect.top - grabOffset));

      if (targetTop <= 0.5) {
        scroller.scrollTop = 0;
      } else if (targetTop >= m.maxTop - 0.5) {
        scroller.scrollTop = m.maxScroll;
      } else {
        const targetCenterY = targetTop + m.displayH / 2;
        const rawScroll = (targetCenterY / m.railH) * m.scrollH - m.clientH / 2;
        scroller.scrollTop = Math.max(0, Math.min(m.maxScroll, rawScroll));
      }
      syncLens();
    },
    [scrollContainerRef, computeLensMetrics, syncLens]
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
