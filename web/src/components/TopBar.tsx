import React, { useEffect, useRef, useState } from "react";
import type { CodeMapManifest, ThemeMode, Tour, ViewMode } from "../types";
import {
  IconChevronDown,
  IconMessage,
  IconMoon,
  IconMore,
  IconRoute,
  IconSearch,
  IconSidebar,
  IconSun,
  IconUpload,
} from "./Icons";

interface TopBarProps {
  manifest: CodeMapManifest | null;
  view: ViewMode;
  showTree: boolean;
  isSearchActive: boolean;
  activeTour: Tour | null;
  activeStepIdx: number;
  commentCount: number;
  theme: ThemeMode;
  onToggleTree: () => void;
  onChangeView: (view: ViewMode) => void;
  onSelectTour: (tourId: string | null) => void;
  onToggleReviewPopover: () => void;
  reviewOpen: boolean;
  onOpenGlobalSearch: () => void;
  onOpenPalette: () => void;
  onToggleTheme: () => void;
  onFoldAll: () => void;
  onUnfoldAll: () => void;
  onOpenFind: () => void;
  onOpenJsonFile: (file: File) => void;
  reviewAnchorRef: React.RefObject<HTMLButtonElement>;
}

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform);
const MOD_LABEL = isMac ? "⌘" : "Ctrl+";
const SHIFT_LABEL = isMac ? "⇧" : "Shift+";

export const TopBar: React.FC<TopBarProps> = ({
  manifest,
  view,
  showTree,
  isSearchActive,
  activeTour,
  activeStepIdx,
  commentCount,
  theme,
  onToggleTree,
  onChangeView,
  onSelectTour,
  onToggleReviewPopover,
  reviewOpen,
  onOpenGlobalSearch,
  onOpenPalette,
  onToggleTheme,
  onFoldAll,
  onUnfoldAll,
  onOpenFind,
  onOpenJsonFile,
  reviewAnchorRef,
}) => {
  const [tourMenuOpen, setTourMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const tourMenuRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      const t = e.target as Node;
      if (tourMenuOpen && tourMenuRef.current && !tourMenuRef.current.contains(t)) {
        setTourMenuOpen(false);
      }
      if (moreMenuOpen && moreMenuRef.current && !moreMenuRef.current.contains(t)) {
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [tourMenuOpen, moreMenuOpen]);

  const tours = manifest?.tours ?? [];
  const hasDiagrams = (manifest?.diagrams.length ?? 0) > 0;

  return (
    <header className="cm-topbar">
      <div className="cm-topbar-left">
        <button
          type="button"
          className={`cm-icon-btn${showTree ? " is-active" : ""}`}
          onClick={onToggleTree}
          title={showTree ? `收起文件树 (${MOD_LABEL}B)` : `展开文件树 (${MOD_LABEL}B)`}
          aria-label="切换文件树"
        >
          <IconSidebar size={15} />
        </button>

        {hasDiagrams && (
          <div className="cm-view-switch" role="tablist" aria-label="视图切换">
            <button
              type="button"
              role="tab"
              aria-selected={view === "code"}
              className={`cm-view-tab${view === "code" ? " is-active" : ""}`}
              onClick={() => onChangeView("code")}
              title="代码块精读视图 (g c)"
            >
              代码
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === "diagrams"}
              className={`cm-view-tab${view === "diagrams" ? " is-active" : ""}`}
              onClick={() => onChangeView("diagrams")}
              title="当前分析范围图解 (g d)"
            >
              图解
            </button>
          </div>
        )}

        {manifest && (
          <span className="cm-topbar-title" title={manifest.subtitle ?? manifest.title}>
            {manifest.title}
          </span>
        )}
      </div>

      <div className="cm-topbar-right">
        {tours.length > 0 && (
          <div className="cm-dropdown-wrap" ref={tourMenuRef}>
            <button
              type="button"
              className={`cm-tb-pill${activeTour ? " is-tour-active" : ""}`}
              onClick={() => setTourMenuOpen((o) => !o)}
              title={
                activeTour
                  ? `${activeTour.label} (${activeStepIdx + 1}/${activeTour.steps.length})`
                  : "跨文件阅读导览"
              }
            >
              {activeTour ? (
                <>
                  <span
                    className="cm-dot"
                    style={{ backgroundColor: activeTour.color ?? "var(--cm-accent)" }}
                  />
                  <span className="cm-tb-pill-label">{activeTour.label}</span>
                  <span className="cm-tb-pill-count cm-tabular">
                    {activeStepIdx + 1}/{activeTour.steps.length}
                  </span>
                </>
              ) : (
                <>
                  <IconRoute size={13} />
                  <span className="cm-tb-pill-text">导览</span>
                  <IconChevronDown size={11} />
                </>
              )}
            </button>

            {tourMenuOpen && (
              <div className="cm-dropdown-menu" role="menu">
                <div className="cm-dropdown-head">跨文件阅读导览</div>
                {tours.map((t) => {
                  const isCurrent = activeTour?.id === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="menuitem"
                      className={`cm-dropdown-item${isCurrent ? " is-selected" : ""}`}
                      onClick={() => {
                        onSelectTour(isCurrent ? null : t.id);
                        setTourMenuOpen(false);
                      }}
                    >
                      <span
                        className="cm-dot"
                        style={{ backgroundColor: t.color ?? "var(--cm-accent)" }}
                      />
                      <span className="cm-dropdown-item-main">
                        <span className="cm-dropdown-item-title">{t.label}</span>
                        {t.title && t.title !== t.label && (
                          <span className="cm-dropdown-item-sub">{t.title}</span>
                        )}
                      </span>
                      <span className="cm-dropdown-item-meta">{t.steps.length}步</span>
                    </button>
                  );
                })}
                {activeTour && (
                  <>
                    <div className="cm-dropdown-divider" />
                    <button
                      type="button"
                      role="menuitem"
                      className="cm-dropdown-item"
                      onClick={() => {
                        onSelectTour(null);
                        setTourMenuOpen(false);
                      }}
                    >
                      <span>退出当前导览 (Esc)</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        <button
          ref={reviewAnchorRef}
          type="button"
          className={`cm-tb-comment${commentCount > 0 ? " has-items" : ""}${
            reviewOpen ? " is-open" : ""
          }`}
          onClick={onToggleReviewPopover}
          title={
            commentCount > 0
              ? `查看 / 导出 ${commentCount} 条批注`
              : "查看 / 导出 / 导入批注"
          }
        >
          <IconMessage size={13} />
          <span>批注</span>
          {commentCount > 0 && <span className="cm-tb-comment-badge cm-tabular">{commentCount}</span>}
        </button>

        <button
          type="button"
          className={`cm-tb-kbd-btn${isSearchActive ? " is-active" : ""}`}
          onClick={onOpenGlobalSearch}
          title={`全局跨文件搜索 (${MOD_LABEL}Shift+F)`}
          aria-label="全局搜索"
        >
          <IconSearch size={13} />
          <span>搜索</span>
          <kbd className="cm-kbd-hint">{MOD_LABEL}{SHIFT_LABEL}F</kbd>
        </button>

        <button
          type="button"
          className="cm-tb-kbd-btn"
          onClick={onOpenPalette}
          title={`快速打开文件 / 代码块 (${MOD_LABEL}P)`}
          aria-label="快速打开"
        >
          <span>跳转</span>
          <kbd className="cm-kbd-hint">{MOD_LABEL}P</kbd>
        </button>

        <div className="cm-dropdown-wrap" ref={moreMenuRef}>
          <button
            type="button"
            className={`cm-icon-btn${moreMenuOpen ? " is-active" : ""}`}
            onClick={() => setMoreMenuOpen((o) => !o)}
            title="更多操作"
            aria-label="更多操作"
          >
            <IconMore size={15} />
          </button>

          {moreMenuOpen && (
            <div className="cm-dropdown-menu is-right" role="menu">
              {view === "code" && !isSearchActive && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    className="cm-dropdown-item"
                    onClick={() => {
                      onOpenFind();
                      setMoreMenuOpen(false);
                    }}
                  >
                    <IconSearch size={13} />
                    <span>当前文件查找</span>
                    <span className="cm-dropdown-item-meta">{MOD_LABEL}F</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="cm-dropdown-item"
                    onClick={() => {
                      onFoldAll();
                      setMoreMenuOpen(false);
                    }}
                  >
                    <span>折叠全部代码块</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="cm-dropdown-item"
                    onClick={() => {
                      onUnfoldAll();
                      setMoreMenuOpen(false);
                    }}
                  >
                    <span>展开全部代码块</span>
                  </button>
                  <div className="cm-dropdown-divider" />
                </>
              )}

              <button
                type="button"
                role="menuitem"
                className="cm-dropdown-item"
                onClick={() => {
                  onToggleTheme();
                  setMoreMenuOpen(false);
                }}
              >
                {theme === "dark" ? <IconSun size={13} /> : <IconMoon size={13} />}
                <span>切换至{theme === "dark" ? "浅色" : "深色"}主题</span>
              </button>

              <div className="cm-dropdown-divider" />
              <button
                type="button"
                role="menuitem"
                className="cm-dropdown-item"
                onClick={() => {
                  onToggleReviewPopover();
                  setMoreMenuOpen(false);
                }}
              >
                <IconMessage size={13} />
                <span>批注导出 / 导入</span>
                {commentCount > 0 && <span className="cm-dropdown-item-meta">{commentCount}</span>}
              </button>
              <button
                type="button"
                role="menuitem"
                className="cm-dropdown-item"
                onClick={() => {
                  fileInputRef.current?.click();
                  setMoreMenuOpen(false);
                }}
              >
                <IconUpload size={13} />
                <span>打开本地 JSON…</span>
              </button>
            </div>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          className="cm-hidden-input"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onOpenJsonFile(file);
            e.target.value = "";
          }}
        />
      </div>
    </header>
  );
};
