import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { JumpTarget } from "../types";
import { IconArrowUpRight, IconClose, IconMaximize, IconMinimize } from "../components/Icons";
import { highlightInlineCodeText } from "../utils/search";

export interface NodePreviewInfo {
  title: string;
  subtitle?: string;
  meta?: string;
}

interface DiagramCanvasProps {
  svgHtml: string;
  nodeLinks?: Record<string, JumpTarget>;
  resolveNodePreview?: (nodeKey: string, target?: JumpTarget) => NodePreviewInfo | null;
  onJump: (target: JumpTarget) => void;
  minHeight?: number;
}

type FsPhase = "idle" | "entering" | "open" | "closing";

interface FsRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

const MIN_SCALE = 0.35;
const MAX_SCALE = 3.0;
const FS_MORPH_MS = 380;
const FS_INSET = 20;

function resolveSvgNodeKey(el: Element, knownKeys: string[]): string | null {
  if (knownKeys.length === 0) return null;
  const keySet = new Set(knownKeys);

  const rawId = el.getAttribute("id") ?? "";
  const dataId = el.getAttribute("data-id") ?? "";

  if (dataId && keySet.has(dataId)) return dataId;
  if (rawId && keySet.has(rawId)) return rawId;

  const stripped = rawId
    .replace(/^(?:flowchart|classId|classid|state|entity|actor|node)-/i, "")
    .replace(/-\d+$/, "");
  if (stripped && keySet.has(stripped)) return stripped;

  const sorted = [...knownKeys].sort((a, b) => b.length - a.length);
  for (const k of sorted) {
    const escaped = k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(?:^|[-_:])${escaped}(?:$|[-_:])`);
    if (re.test(rawId) || re.test(dataId)) return k;
  }

  const text = (el.textContent ?? "").trim();
  if (text) {
    for (const k of sorted) {
      if (text === k || text.startsWith(`${k}\n`) || text.includes(k)) return k;
    }
  }
  return null;
}

function readSvgNaturalSize(svgEl: SVGSVGElement, currentScale: number): { w: number; h: number } | null {
  const vb = svgEl.viewBox?.baseVal;
  if (vb && vb.width > 0 && vb.height > 0) {
    return { w: vb.width, h: vb.height };
  }
  const attrW = parseFloat(svgEl.getAttribute("width") ?? "");
  const attrH = parseFloat(svgEl.getAttribute("height") ?? "");
  if (Number.isFinite(attrW) && Number.isFinite(attrH) && attrW > 0 && attrH > 0) {
    return { w: attrW, h: attrH };
  }
  const rect = svgEl.getBoundingClientRect();
  const s = currentScale || 1;
  const w = rect.width / s;
  const h = rect.height / s;
  if (w > 0 && h > 0) return { w, h };
  return null;
}

/**
 * Interactive Diagram Canvas:
 * - True outward FLIP morph animation for fullscreen expand/collapse (canvas expands from exact card
 *   bounds to viewport edges while diagram glides and scales smoothly to dead center).
 * - Hover on clickable node shows only a lightweight 1-line hint (no giant detail overlay).
 * - Single-click selects the node (clean visual ring + compact corner info bar); double-click jumps to code.
 * - Normal mouse wheel never hijacks page scroll; Ctrl/Cmd+Wheel zooms in card mode, wheel zooms in fullscreen.
 */
export const DiagramCanvas: React.FC<DiagramCanvasProps> = ({
  svgHtml,
  nodeLinks,
  resolveNodePreview,
  onJump,
  minHeight = 320,
}) => {
  const slotRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgWrapRef = useRef<HTMLDivElement | null>(null);
  const natSizeRef = useRef<{ w: number; h: number } | null>(null);
  const savedCardViewRef = useRef<{ scale: number; x: number; y: number } | null>(null);
  const fsTimerRef = useRef<number | null>(null);

  const [scale, setScale] = useState(1);
  const [translate, setTranslate] = useState({ x: 0, y: 0 });
  const [stageReady, setStageReady] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [canvasHeight, setCanvasHeight] = useState<number>(minHeight);

  const [fsPhase, setFsPhase] = useState<FsPhase>("idle");
  const [fsGliding, setFsGliding] = useState(false);
  const [fsRect, setFsRect] = useState<FsRect | null>(null);
  const [selectedNodeKey, setSelectedNodeKey] = useState<string | null>(null);
  const [hoverHint, setHoverHint] = useState<{ key: string; x: number; y: number } | null>(null);

  const isFsActive = fsPhase !== "idle";
  const isFsExpanded = fsPhase === "open";
  const isFsMorphing = fsGliding;

  const dragStartRef = useRef<{
    x: number;
    y: number;
    tx: number;
    ty: number;
    moved: boolean;
    captured: boolean;
    pointerId: number;
    downNodeKey: string | null;
  } | null>(null);

  const computeFitForBox = useCallback(
    (cw: number, ch: number, isFs: boolean, forceFullFit: boolean) => {
      const nat = natSizeRef.current;
      if (!nat || nat.w <= 0 || nat.h <= 0 || cw <= 0) return null;

      const pad = isFs ? 88 : 44;

      if (isFs || forceFullFit) {
        const effH = Math.max(160, ch);
        const fit = Math.min(
          1.25,
          Math.max(MIN_SCALE, Math.min((cw - pad) / nat.w, (effH - pad) / nat.h))
        );
        const s = Number(fit.toFixed(3));
        return {
          scale: s,
          x: Math.round((cw - nat.w * s) / 2),
          y: Math.max(20, Math.round((effH - nat.h * s) / 2)),
          targetHeight: undefined as number | undefined,
        };
      }

      const isWideHorizontal = nat.w / nat.h > 2.2;
      const rawWidthFit = (cw - pad) / nat.w;

      if (isWideHorizontal && rawWidthFit < 0.72) {
        const s = Number(Math.min(1.0, Math.max(0.72, rawWidthFit)).toFixed(3));
        const targetH = Math.min(460, Math.max(260, Math.round(nat.h * s + 72)));
        return {
          scale: s,
          x: 24,
          y: Math.max(18, Math.round((targetH - nat.h * s) / 2)),
          targetHeight: targetH,
        };
      }

      const widthFit = Math.min(1.0, rawWidthFit);
      const targetH = Math.min(680, Math.max(minHeight, Math.round(nat.h * widthFit + 64)));
      const fit = Math.min(
        1.05,
        Math.max(MIN_SCALE, Math.min((cw - pad) / nat.w, (targetH - pad) / nat.h))
      );
      const s = Number(fit.toFixed(3));
      return {
        scale: s,
        x: Math.round((cw - nat.w * s) / 2),
        y: Math.max(18, Math.round((targetH - nat.h * s) / 2)),
        targetHeight: targetH,
      };
    },
    [minHeight]
  );

  const measureAndFit = useCallback(
    (forceFullFit: boolean, isFs: boolean) => {
      const container = containerRef.current;
      const svgEl = svgWrapRef.current?.querySelector("svg") as SVGSVGElement | null;
      if (!container || !svgEl) return;

      if (!natSizeRef.current) {
        const measured = readSvgNaturalSize(svgEl, scale);
        if (measured) natSizeRef.current = measured;
      }

      const fit = computeFitForBox(
        container.clientWidth,
        container.clientHeight,
        isFs,
        forceFullFit
      );
      if (!fit) return;
      if (fit.targetHeight !== undefined) setCanvasHeight(fit.targetHeight);
      setScale(fit.scale);
      setTranslate({ x: fit.x, y: fit.y });
    },
    [computeFitForBox, scale]
  );

  const openFullscreen = useCallback(() => {
    if (fsPhase !== "idle") return;
    const slot = slotRef.current ?? containerRef.current;
    if (!slot) return;
    if (fsTimerRef.current !== null) {
      window.clearTimeout(fsTimerRef.current);
      fsTimerRef.current = null;
    }

    const svgEl = svgWrapRef.current?.querySelector("svg") as SVGSVGElement | null;
    if (svgEl && !natSizeRef.current) {
      const measured = readSvgNaturalSize(svgEl, scale);
      if (measured) natSizeRef.current = measured;
    }

    const r = slot.getBoundingClientRect();
    savedCardViewRef.current = { scale, x: translate.x, y: translate.y };
    setHoverHint(null);

    // Frame 0: Lift into fixed positioning at the exact inline card coordinates (zero jump)
    setFsRect({ top: r.top, left: r.left, width: r.width, height: r.height });
    setFsPhase("entering");

    // Frame 2: Simultaneously expand canvas outward to all 4 edges AND glide/scale SVG to center
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const targetW = Math.max(320, window.innerWidth - FS_INSET * 2);
        const targetH = Math.max(240, window.innerHeight - FS_INSET * 2);
        const fit = computeFitForBox(targetW, targetH, true, true);
        setFsGliding(true);
        setFsPhase("open");
        setFsRect({
          top: FS_INSET,
          left: FS_INSET,
          width: targetW,
          height: targetH,
        });
        if (fit) {
          setScale(fit.scale);
          setTranslate({ x: fit.x, y: fit.y });
        }
        fsTimerRef.current = window.setTimeout(() => {
          fsTimerRef.current = null;
          setFsGliding(false);
        }, FS_MORPH_MS);
      });
    });
  }, [fsPhase, scale, translate.x, translate.y, computeFitForBox]);

  const closeFullscreen = useCallback(() => {
    if (fsPhase === "idle" || fsPhase === "closing") return;
    if (fsTimerRef.current !== null) {
      window.clearTimeout(fsTimerRef.current);
      fsTimerRef.current = null;
    }

    const slot = slotRef.current;
    setHoverHint(null);

    if (!slot) {
      setFsPhase("idle");
      setFsRect(null);
      return;
    }

    const r = slot.getBoundingClientRect();
    const restored =
      savedCardViewRef.current ?? computeFitForBox(r.width, r.height, false, false);

    setFsGliding(true);
    setFsPhase("closing");
    setFsRect({ top: r.top, left: r.left, width: r.width, height: r.height });
    if (restored) {
      setScale(restored.scale);
      setTranslate({ x: restored.x, y: restored.y });
    }

    fsTimerRef.current = window.setTimeout(() => {
      fsTimerRef.current = null;
      setFsGliding(false);
      setFsPhase("idle");
      setFsRect(null);
    }, FS_MORPH_MS);
  }, [fsPhase, computeFitForBox]);

  useEffect(() => {
    return () => {
      if (fsTimerRef.current !== null) window.clearTimeout(fsTimerRef.current);
    };
  }, []);

  // Keep fullscreen bounds synced if window resizes while expanded
  useEffect(() => {
    if (fsPhase !== "open") return;
    const onResize = () => {
      const targetW = Math.max(320, window.innerWidth - FS_INSET * 2);
      const targetH = Math.max(240, window.innerHeight - FS_INSET * 2);
      setFsRect({ top: FS_INSET, left: FS_INSET, width: targetW, height: targetH });
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [fsPhase]);

  // Tag clickable SVG nodes & synchronously fit BEFORE first paint (zero distracting entry animation)
  useLayoutEffect(() => {
    const wrap = svgWrapRef.current;
    const container = containerRef.current;
    if (!wrap || !container) return;

    setStageReady(false);
    natSizeRef.current = null;
    setSelectedNodeKey(null);
    const knownKeys = Object.keys(nodeLinks ?? {});

    wrap.querySelectorAll("g.node, g.cluster, g.actor, g.classGroup").forEach((g) => {
      const key = resolveSvgNodeKey(g, knownKeys);
      if (key) {
        g.classList.add("cm-uml-clickable");
        g.setAttribute("data-cm-node-key", key);
      }
    });

    const svgEl = wrap.querySelector("svg") as SVGSVGElement | null;
    if (svgEl) {
      const measured = readSvgNaturalSize(svgEl, 1);
      if (measured) {
        natSizeRef.current = measured;
        const fit = computeFitForBox(container.clientWidth, container.clientHeight, false, false);
        if (fit) {
          if (fit.targetHeight !== undefined) setCanvasHeight(fit.targetHeight);
          setScale(fit.scale);
          setTranslate({ x: fit.x, y: fit.y });
        }
      }
    }

    // Enable smooth zoom/fit transitions only AFTER the initial frame has painted silently
    let raf2: number | null = null;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setStageReady(true));
    });
    return () => {
      cancelAnimationFrame(raf1);
      if (raf2 !== null) cancelAnimationFrame(raf2);
    };
  }, [svgHtml, nodeLinks, computeFitForBox]);

  // Sync visual selection ring class on SVG node
  useEffect(() => {
    const wrap = svgWrapRef.current;
    if (!wrap) return;
    wrap.querySelectorAll(".cm-uml-selected").forEach((el) => el.classList.remove("cm-uml-selected"));
    if (selectedNodeKey) {
      wrap
        .querySelectorAll(`[data-cm-node-key="${CSS.escape(selectedNodeKey)}"]`)
        .forEach((el) => el.classList.add("cm-uml-selected"));
    }
  }, [selectedNodeKey, svgHtml]);

  useEffect(() => {
    if (!isFsActive) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closeFullscreen();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [isFsActive, closeFullscreen]);

  const zoomAtPoint = useCallback((factor: number, clientX: number, clientY: number) => {
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;

    setScale((prev) => {
      const next = Math.max(MIN_SCALE, Math.min(MAX_SCALE, Number((prev * factor).toFixed(3))));
      const ratio = next / prev;
      setTranslate((t) => ({
        x: px - (px - t.x) * ratio,
        y: py - (py - t.y) * ratio,
      }));
      return next;
    });
  }, []);

  // Only intercept wheel for Ctrl/Cmd+wheel zoom (or wheel zoom inside fullscreen).
  // Normal vertical wheel scrolling ALWAYS passes straight through to scroll the page.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || isFsExpanded) {
        e.preventDefault();
        e.stopPropagation();
        const clamped = Math.max(-120, Math.min(120, e.deltaY));
        zoomAtPoint(Math.exp(-clamped * 0.008), e.clientX, e.clientY);
      }
    };

    const preventSafariGesture = (e: Event) => e.preventDefault();

    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("gesturestart", preventSafariGesture, { passive: false });
    el.addEventListener("gesturechange", preventSafariGesture, { passive: false });
    el.addEventListener("gestureend", preventSafariGesture, { passive: false });
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("gesturestart", preventSafariGesture);
      el.removeEventListener("gesturechange", preventSafariGesture);
      el.removeEventListener("gestureend", preventSafariGesture);
    };
  }, [zoomAtPoint, isFsExpanded]);

  const isOverlayChrome = (target: EventTarget | null) =>
    Boolean(
      (target as HTMLElement | null)?.closest(".cm-canvas-controls, .cm-diagram-selected-bar")
    );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || isOverlayChrome(e.target)) return;
    const downNodeKey =
      (e.target as Element | null)
        ?.closest("[data-cm-node-key]")
        ?.getAttribute("data-cm-node-key") ?? null;
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      tx: translate.x,
      ty: translate.y,
      moved: false,
      captured: false,
      pointerId: e.pointerId,
      downNodeKey,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartRef.current) {
      const dx = e.clientX - dragStartRef.current.x;
      const dy = e.clientY - dragStartRef.current.y;
      if (!dragStartRef.current.moved && (Math.abs(dx) > 4 || Math.abs(dy) > 4)) {
        dragStartRef.current.moved = true;
        setDragging(true);
        setHoverHint(null);
        if (!dragStartRef.current.captured) {
          dragStartRef.current.captured = true;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // Ignore
          }
        }
      }
      if (dragStartRef.current.moved) {
        setTranslate({
          x: dragStartRef.current.tx + dx,
          y: dragStartRef.current.ty + dy,
        });
      }
      return;
    }

    if (isOverlayChrome(e.target)) {
      if (hoverHint) setHoverHint(null);
      return;
    }

    const nodeEl = (e.target as Element | null)?.closest("[data-cm-node-key]") ?? null;
    const key = nodeEl?.getAttribute("data-cm-node-key") ?? null;
    if (!key || !nodeLinks?.[key]) {
      if (hoverHint) setHoverHint(null);
      return;
    }

    const containerRect = containerRef.current?.getBoundingClientRect();
    if (!containerRect) return;
    setHoverHint({
      key,
      x: e.clientX - containerRect.left,
      y: e.clientY - containerRect.top,
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = dragStartRef.current;
    const moved = start?.moved ?? false;
    const downNodeKey = start?.downNodeKey ?? null;
    dragStartRef.current = null;
    setDragging(false);
    if (start?.captured && e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (moved || isOverlayChrome(e.target)) return;

    const key =
      downNodeKey ??
      (e.target as Element | null)
        ?.closest("[data-cm-node-key]")
        ?.getAttribute("data-cm-node-key") ??
      null;

    // Single-click selects the node (or clears selection when clicking empty canvas)
    if (key && nodeLinks?.[key]) {
      setSelectedNodeKey(key);
    } else {
      setSelectedNodeKey(null);
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isOverlayChrome(e.target)) return;
    const key =
      (e.target as Element | null)
        ?.closest("[data-cm-node-key]")
        ?.getAttribute("data-cm-node-key") ?? null;

    if (key && nodeLinks?.[key]) {
      e.stopPropagation();
      const target = nodeLinks[key];
      if (isFsActive) {
        if (fsTimerRef.current !== null) window.clearTimeout(fsTimerRef.current);
        setFsPhase("idle");
        setFsRect(null);
      }
      onJump(target);
      return;
    }

    measureAndFit(true, isFsExpanded);
  };

  const stepZoom = (factor: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    zoomAtPoint(factor, rect.left + rect.width / 2, rect.top + rect.height / 2);
  };

  const selectedPreview = useMemo(() => {
    if (!selectedNodeKey || !nodeLinks?.[selectedNodeKey]) return null;
    const target = nodeLinks[selectedNodeKey];
    const info = resolveNodePreview?.(selectedNodeKey, target) ?? {
      title: target.block_id ?? target.file_path,
      meta: target.line ? `${target.file_path}:L${target.line}` : target.file_path,
    };
    return { key: selectedNodeKey, target, info };
  }, [selectedNodeKey, nodeLinks, resolveNodePreview]);

  const canvasInlineStyle: React.CSSProperties =
    isFsActive && fsRect
      ? {
          top: fsRect.top,
          left: fsRect.left,
          width: fsRect.width,
          height: fsRect.height,
        }
      : {
          minHeight: `${canvasHeight}px`,
          height: `${canvasHeight}px`,
        };

  return (
    <div
      ref={slotRef}
      className="cm-diagram-slot"
      style={{ height: `${canvasHeight}px` }}
    >
      {isFsActive && (
        <div
          className={`cm-fs-backdrop${isFsExpanded ? " is-visible" : ""}`}
          onClick={closeFullscreen}
        />
      )}

      <div
        ref={containerRef}
        className={`cm-diagram-canvas${dragging ? " is-dragging" : ""}${
          isFsActive ? " is-fullscreen" : ""
        }${isFsMorphing ? " is-fs-morphing" : ""}${isFsExpanded ? " is-fs-open" : ""}`}
        style={canvasInlineStyle}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => setHoverHint(null)}
        onDoubleClick={handleDoubleClick}
      >
        <div
          ref={svgWrapRef}
          className={`cm-diagram-stage${
            dragging ? "" : isFsMorphing ? " is-fs-glide" : stageReady ? " is-smooth" : ""
          }`}
          style={{
            transform: `translate(${translate.x}px, ${translate.y}px) scale(${scale})`,
          }}
          dangerouslySetInnerHTML={{ __html: svgHtml }}
        />

        {/* Minimal 1-line hover hint (never dumps big detail wall on hover) */}
        {hoverHint && !dragging && (
          <div
            className="cm-diagram-hover-hint"
            style={{
              left: Math.min(
                Math.max(12, hoverHint.x + 12),
                Math.max(12, (containerRef.current?.clientWidth ?? 400) - 180)
              ),
              top: Math.max(10, hoverHint.y - 30),
            }}
          >
            {selectedNodeKey === hoverHint.key
              ? "已选中 · 双击跳转至代码"
              : "单击选中 · 双击跳转"}
          </div>
        )}

        {/* Compact Selected Node Bar (shown ONLY after single-clicking a node) */}
        {selectedPreview && (
          <div className="cm-diagram-selected-bar" role="status">
            <div className="cm-diagram-selected-main">
              <div className="cm-diagram-selected-head">
                <span className="cm-diagram-selected-title">{selectedPreview.info.title}</span>
                {selectedPreview.info.meta && (
                  <span className="cm-diagram-selected-meta cm-tabular">
                    {selectedPreview.info.meta}
                  </span>
                )}
              </div>
              {selectedPreview.info.subtitle && (
                <div
                  className="cm-diagram-selected-sub"
                  dangerouslySetInnerHTML={{
                    __html: highlightInlineCodeText(selectedPreview.info.subtitle, []),
                  }}
                />
              )}
            </div>
            <div className="cm-diagram-selected-actions">
              <button
                type="button"
                className="cm-diagram-jump-btn"
                onClick={() => {
                  if (isFsActive) {
                    if (fsTimerRef.current !== null) window.clearTimeout(fsTimerRef.current);
                    setFsPhase("idle");
                    setFsRect(null);
                  }
                  onJump(selectedPreview.target);
                }}
              >
                <span>跳转源码</span>
                <IconArrowUpRight size={12} />
              </button>
              <button
                type="button"
                className="cm-diagram-sel-close"
                onClick={() => setSelectedNodeKey(null)}
                title="取消选中"
                aria-label="取消选中"
              >
                <IconClose size={12} />
              </button>
            </div>
          </div>
        )}

        <div className="cm-canvas-hint">
          {isFsExpanded
            ? "拖拽平移 · 滚轮缩放 · 双击节点跳转 · Esc 退出"
            : "拖拽平移 · Ctrl+滚轮缩放 · 双击节点跳转"}
        </div>

        <div className="cm-canvas-controls" role="toolbar" aria-label="画布缩放控制">
          <button type="button" onClick={() => stepZoom(0.85)} title="缩小">
            −
          </button>
          <button
            type="button"
            className="cm-canvas-pct"
            onClick={() => {
              setScale(1);
              setTranslate({ x: 24, y: 20 });
            }}
            title="重置 100%"
          >
            {Math.round(scale * 100)}%
          </button>
          <button type="button" onClick={() => stepZoom(1.18)} title="放大">
            +
          </button>
          <span className="cm-canvas-sep" />
          <button
            type="button"
            onClick={() => measureAndFit(true, isFsExpanded)}
            title="适配视口 (双击画布空白处)"
          >
            适配
          </button>
          <button
            type="button"
            onClick={() => (isFsActive ? closeFullscreen() : openFullscreen())}
            title={isFsActive ? "退出全屏 (Esc)" : "全屏查看"}
          >
            {isFsActive ? <IconMinimize size={13} /> : <IconMaximize size={13} />}
          </button>
        </div>
      </div>
    </div>
  );
};
