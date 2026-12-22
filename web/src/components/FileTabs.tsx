import React, { useMemo, useRef, useState } from "react";
import { SEARCH_TAB_ID } from "../types";
import { basename } from "../utils/fileTree";
import { IconClose, IconFile, IconPlus, IconSearch } from "./Icons";

interface FileTabsProps {
  openTabs: string[];
  activeTabId: string | null;
  searchQuery?: string;
  commentCountByFile: Map<string, number>;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onReorderTab: (sourceId: string, targetId: string, placeAfter: boolean) => void;
  onAddTab: () => void;
}

const TAB_DRAG_MIME = "application/x-codemap-tab";

export const FileTabs: React.FC<FileTabsProps> = ({
  openTabs,
  activeTabId,
  searchQuery,
  commentCountByFile,
  onSelectTab,
  onCloseTab,
  onReorderTab,
  onAddTab,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const draggedRef = useRef<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropIndicator, setDropIndicator] = useState<{
    targetId: string;
    after: boolean;
  } | null>(null);

  const duplicateNames = useMemo(() => {
    const counts = new Map<string, number>();
    for (const id of openTabs) {
      if (id === SEARCH_TAB_ID) continue;
      const name = basename(id);
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    const dups = new Set<string>();
    counts.forEach((n, name) => {
      if (n > 1) dups.add(name);
    });
    return dups;
  }, [openTabs]);

  if (openTabs.length === 0) return null;

  return (
    <div className="cm-file-tabs-bar" role="tablist" aria-label="已打开的标签页">
      <div
        ref={scrollRef}
        className="cm-file-tabs-scroll"
        onWheel={(e) => {
          if (scrollRef.current && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            scrollRef.current.scrollLeft += e.deltaY;
          }
        }}
      >
        {openTabs.map((tabId) => {
          const isSearch = tabId === SEARCH_TAB_ID;
          const isActive = tabId === activeTabId;
          const isDragging = tabId === draggingId;
          const isDropBefore =
            dropIndicator?.targetId === tabId && !dropIndicator.after && tabId !== draggingId;
          const isDropAfter =
            dropIndicator?.targetId === tabId && dropIndicator.after && tabId !== draggingId;

          const name = isSearch
            ? searchQuery?.trim()
              ? `搜索: ${searchQuery.trim().slice(0, 14)}${searchQuery.trim().length > 14 ? "…" : ""}`
              : "搜索"
            : basename(tabId);
          const parts = isSearch ? [] : tabId.split("/");
          const parentHint =
            !isSearch && duplicateNames.has(name) && parts.length > 1 ? parts[parts.length - 2] : "";
          const cCount = isSearch ? 0 : (commentCountByFile.get(tabId) ?? 0);
          const canClose = openTabs.length > 1 || isSearch;

          return (
            <div
              key={tabId}
              role="tab"
              aria-selected={isActive}
              draggable={openTabs.length > 1}
              data-tab-path={tabId}
              className={`cm-file-tab${isActive ? " is-active" : ""}${
                isDragging ? " is-dragging" : ""
              }${isDropBefore ? " is-drop-before" : ""}${
                isDropAfter ? " is-drop-after" : ""
              }`}
              title={isSearch ? "跨文件全局搜索 (Ctrl+Shift+F)" : `${tabId}（可拖拽调整顺序）`}
              onClick={() => onSelectTab(tabId)}
              onMouseDown={(e) => {
                if (e.button === 1 && canClose) {
                  e.preventDefault();
                  onCloseTab(tabId);
                }
              }}
              onDragStart={(e) => {
                if ((e.target as HTMLElement).closest(".cm-file-tab-close")) {
                  e.preventDefault();
                  return;
                }
                draggedRef.current = tabId;
                setDraggingId(tabId);
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData(TAB_DRAG_MIME, tabId);
                e.dataTransfer.setData("text/plain", tabId);
              }}
              onDragOver={(e) => {
                const src = draggedRef.current;
                if (!src || src === tabId) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                const rect = e.currentTarget.getBoundingClientRect();
                const after = e.clientX > rect.left + rect.width / 2;
                setDropIndicator((cur) =>
                  cur && cur.targetId === tabId && cur.after === after
                    ? cur
                    : { targetId: tabId, after }
                );
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  setDropIndicator((cur) => (cur?.targetId === tabId ? null : cur));
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                const src = draggedRef.current || e.dataTransfer.getData(TAB_DRAG_MIME);
                if (src && src !== tabId) {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const after = e.clientX > rect.left + rect.width / 2;
                  onReorderTab(src, tabId, after);
                }
                draggedRef.current = null;
                setDraggingId(null);
                setDropIndicator(null);
              }}
              onDragEnd={() => {
                draggedRef.current = null;
                setDraggingId(null);
                setDropIndicator(null);
              }}
            >
              {isSearch ? (
                <IconSearch size={12} className="cm-file-tab-ico" />
              ) : (
                <IconFile size={12} className="cm-file-tab-ico" />
              )}
              <span className="cm-file-tab-name">{name}</span>
              {parentHint && <span className="cm-file-tab-dir">{parentHint}</span>}
              {cCount > 0 && (
                <span className="cm-file-tab-badge cm-tabular" title={`${cCount} 条批注`}>
                  {cCount}
                </span>
              )}
              {canClose && (
                <button
                  type="button"
                  className="cm-file-tab-close"
                  draggable={false}
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseTab(tabId);
                  }}
                  title={`关闭 ${name}`}
                  aria-label={`关闭 ${name}`}
                >
                  <IconClose size={14} />
                </button>
              )}
            </div>
          );
        })}

        <button
          type="button"
          className="cm-file-tab-add"
          onClick={onAddTab}
          title="快速打开文件 (Ctrl+P)"
          aria-label="快速打开文件"
        >
          <IconPlus size={14} />
        </button>
      </div>
    </div>
  );
};
