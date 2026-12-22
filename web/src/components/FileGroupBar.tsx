import React, { useCallback, useEffect, useRef, useState } from "react";
import type { FileGroup } from "../types";
import type { BlockColor } from "../theme/tokens";
import { IconChevronLeft, IconChevronRight, IconClose } from "./Icons";

interface FileGroupBarProps {
  groups: FileGroup[];
  groupColors: Map<string, BlockColor>;
  selectedGroupIds: string[];
  matchedBlockCount: number;
  totalBlockCount: number;
  onToggleGroup: (groupId: string, multi: boolean) => void;
  onClear: () => void;
}

/**
 * Compact per-file business group filter bar directly below FileTabs.
 * Each group automatically shares one rainbow color with its code blocks and minimap bands;
 * clicking highlights matching blocks (and dims non-matching ones) without scrolling.
 */
export const FileGroupBar: React.FC<FileGroupBarProps> = ({
  groups,
  groupColors,
  selectedGroupIds,
  matchedBlockCount,
  totalBlockCount,
  onToggleGroup,
  onClear,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollState, setScrollState] = useState({ left: false, right: false });

  const syncScrollState = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const left = el.scrollLeft > 2;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setScrollState((cur) => (cur.left === left && cur.right === right ? cur : { left, right }));
  }, []);

  useEffect(() => {
    syncScrollState();
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(syncScrollState);
    ro.observe(el);
    return () => ro.disconnect();
  }, [groups, syncScrollState]);

  if (groups.length === 0) return null;

  const selectedSet = new Set(selectedGroupIds);
  const hasFilter = selectedGroupIds.length > 0;
  const showArrows = scrollState.left || scrollState.right;

  const scrollByDelta = (delta: number) => {
    scrollRef.current?.scrollBy({ left: delta, behavior: "smooth" });
  };

  return (
    <div className="cm-group-bar" role="toolbar" aria-label="当前文件业务分组高亮">
      <span className="cm-group-bar-label">分组</span>

      {showArrows && (
        <button
          type="button"
          className="cm-group-scroll-btn"
          disabled={!scrollState.left}
          onClick={() => scrollByDelta(-220)}
          aria-label="向左滑动分组"
          title="向左滑动"
        >
          <IconChevronLeft size={13} />
        </button>
      )}

      <div
        ref={scrollRef}
        className="cm-group-bar-scroll"
        onScroll={syncScrollState}
        onWheel={(e) => {
          if (scrollRef.current && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            scrollRef.current.scrollLeft += e.deltaY;
          }
        }}
      >
        <button
          type="button"
          className={`cm-group-pill${!hasFilter ? " is-active" : ""}`}
          aria-pressed={!hasFilter}
          onClick={onClear}
          title="显示全部代码块"
        >
          <span>全部</span>
        </button>

        {groups.map((g) => {
          const isActive = selectedSet.has(g.id);
          const col = groupColors.get(g.id);
          return (
            <button
              key={g.id}
              type="button"
              data-group-id={g.id}
              className={`cm-group-pill${isActive ? " is-active" : ""}`}
              style={
                col
                  ? {
                      ["--pill-accent" as string]: col.accent,
                      ["--pill-bg" as string]: col.bgRest,
                    }
                  : undefined
              }
              aria-pressed={isActive}
              onClick={(e) => onToggleGroup(g.id, e.ctrlKey || e.metaKey)}
              title={`${g.label}（${g.block_ids.length} 块）· 点击高亮不滚动 · Ctrl+点击多选`}
            >
              {col && (
                <span
                  className="cm-group-pill-dot"
                  style={{ backgroundColor: col.accent }}
                  aria-hidden="true"
                />
              )}
              <span className="cm-group-pill-text">{g.label}</span>
              <span className="cm-group-pill-count cm-tabular">{g.block_ids.length}</span>
            </button>
          );
        })}
      </div>

      {showArrows && (
        <button
          type="button"
          className="cm-group-scroll-btn"
          disabled={!scrollState.right}
          onClick={() => scrollByDelta(220)}
          aria-label="向右滑动分组"
          title="向右滑动"
        >
          <IconChevronRight size={13} />
        </button>
      )}

      {hasFilter && (
        <div className="cm-group-bar-meta">
          <span className="cm-group-bar-status cm-tabular">
            高亮 {matchedBlockCount}/{totalBlockCount} 块
          </span>
          <button
            type="button"
            className="cm-group-clear-btn"
            onClick={onClear}
            title="清除分组高亮 (Esc)"
            aria-label="清除分组高亮"
          >
            <IconClose size={11} />
          </button>
        </div>
      )}
    </div>
  );
};
