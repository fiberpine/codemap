import React, { useEffect, useMemo, useRef, useState } from "react";
import type { CodeMapManifest, JumpTarget, ReviewComment } from "../types";
import type { BlockColor } from "../theme/tokens";
import { highlightCodeLines } from "../editor/syntaxHighlighter";
import {
  highlightInlineCodeText,
  highlightMatchesInHtml,
  highlightPlainText,
  searchWorkspace,
  type SearchKind,
  type SearchOptions,
} from "../utils/search";
import {
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconClose,
  IconFile,
  IconFilter,
  IconMessage,
} from "./Icons";

interface GlobalSearchViewProps {
  manifest: CodeMapManifest;
  embeddedFiles: Map<string, string>;
  comments: ReviewComment[];
  blockColorsByFile: Map<string, Map<string, BlockColor>>;
  query: string;
  options: SearchOptions;
  includeFilter: string;
  excludeFilter: string;
  kind: SearchKind;
  onQueryChange: (q: string) => void;
  onOptionsChange: (opts: SearchOptions) => void;
  onIncludeChange: (v: string) => void;
  onExcludeChange: (v: string) => void;
  onKindChange: (kind: SearchKind) => void;
  onResetFilters: () => void;
  onJumpResult: (target: JumpTarget, queryToFind?: string, opts?: SearchOptions) => void;
}

const SCOPE_OPTIONS: Array<{ id: SearchKind; label: string; placeholder: string }> = [
  { id: "all", label: "全部内容", placeholder: "在源码、块说明与批注中全文检索…" },
  { id: "code", label: "仅源码", placeholder: "在全部源码正文中检索…" },
  { id: "block", label: "仅块说明", placeholder: "在代码块标题、摘要与要点中检索…" },
  { id: "comment", label: "仅批注", placeholder: "在审阅批注中检索…" },
];

/**
 * Dedicated Full-Text Content Search Tab (Ctrl+Shift+F / ⌘⇧F):
 * Strictly focused on finding text/regex occurrences inside source code, block notes, and comments
 * (completely differentiated from Ctrl+P Quick Open which handles file/block/:line/>command navigation).
 */
export const GlobalSearchView: React.FC<GlobalSearchViewProps> = ({
  manifest,
  embeddedFiles,
  comments,
  blockColorsByFile,
  query,
  options,
  includeFilter,
  excludeFilter,
  kind,
  onQueryChange,
  onOptionsChange,
  onIncludeChange,
  onExcludeChange,
  onKindChange,
  onResetFilters,
  onJumpResult,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const kindMenuRef = useRef<HTMLDivElement | null>(null);

  const [kindMenuOpen, setKindMenuOpen] = useState(false);
  const [showFileFilters, setShowFileFilters] = useState(
    () => Boolean(includeFilter.trim() || excludeFilter.trim())
  );
  const [collapsedFiles, setCollapsedFiles] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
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

  const searchableFiles = useMemo(
    () =>
      manifest.files.map((file) => ({
        file,
        content: embeddedFiles.get(file.path) ?? file.content ?? "",
      })),
    [manifest.files, embeddedFiles]
  );

  const highlightedByFile = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const { file, content } of searchableFiles) {
      map.set(file.path, highlightCodeLines(content, file.language, file.path));
    }
    return map;
  }, [searchableFiles]);

  const searchRes = useMemo(
    () =>
      searchWorkspace({
        files: searchableFiles,
        comments,
        query,
        searchOptions: options,
        includeFilter,
        excludeFilter,
        kind,
        contextLines: 1,
      }),
    [searchableFiles, comments, query, options, includeFilter, excludeFilter, kind]
  );

  const activeScope = SCOPE_OPTIONS.find((k) => k.id === kind) ?? SCOPE_OPTIONS[0];
  const hasFileFilters = Boolean(includeFilter.trim() || excludeFilter.trim());
  const totalBlockCount = useMemo(
    () => manifest.files.reduce((sum, f) => sum + f.blocks.length, 0),
    [manifest.files]
  );

  const toggleCollapseFile = (filePath: string) => {
    setCollapsedFiles((prev) => {
      const next = new Set(prev);
      if (next.has(filePath)) next.delete(filePath);
      else next.add(filePath);
      return next;
    });
  };

  return (
    <div className="cm-gsearch-shell">
      <div className="cm-gsearch-card">
        {/* Top Grep Bar: [Content Scope ▾] [Input...] [Aa ab .*] [File Filter Toggle ≡] */}
        <div className={`cm-search-bar-row${searchRes.error ? " has-error" : ""}`}>
          <div className="cm-search-kind-wrap" ref={kindMenuRef}>
            <button
              type="button"
              className={`cm-search-kind-btn${kindMenuOpen ? " is-open" : ""}`}
              onClick={() => setKindMenuOpen((o) => !o)}
              aria-haspopup="menu"
              aria-expanded={kindMenuOpen}
            >
              <span>{activeScope.label}</span>
              <IconChevronDown size={12} />
            </button>

            {kindMenuOpen && (
              <div className="cm-search-kind-menu" role="menu">
                {SCOPE_OPTIONS.map((opt) => {
                  const active = kind === opt.id;
                  const count = searchRes.kindCounts[opt.id];
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="menuitem"
                      className={`cm-search-kind-item${active ? " is-active" : ""}`}
                      onClick={() => {
                        onKindChange(opt.id);
                        setKindMenuOpen(false);
                        inputRef.current?.focus();
                      }}
                    >
                      <span className="cm-search-kind-label">{opt.label}</span>
                      {query && (
                        <span className="cm-search-kind-count cm-tabular">{count}</span>
                      )}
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
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder={activeScope.placeholder}
            aria-label="全文检索关键字"
          />

          {query && (
            <button
              type="button"
              className="cm-search-clear-btn"
              onClick={() => {
                onQueryChange("");
                inputRef.current?.focus();
              }}
              title="清空关键字"
              aria-label="清空关键字"
            >
              <IconClose size={13} />
            </button>
          )}

          {/* Direct 1-click grep match flags (Aa / ab / .*) */}
          <div className="cm-search-opt-group">
            <button
              type="button"
              className={`cm-search-opt-btn${options.caseSensitive ? " is-active" : ""}`}
              onClick={() =>
                onOptionsChange({ ...options, caseSensitive: !options.caseSensitive })
              }
              title="区分大小写"
              aria-pressed={options.caseSensitive}
            >
              Aa
            </button>
            <button
              type="button"
              className={`cm-search-opt-btn${options.wholeWord ? " is-active" : ""}`}
              onClick={() => onOptionsChange({ ...options, wholeWord: !options.wholeWord })}
              title="全字匹配"
              aria-pressed={options.wholeWord}
            >
              ab
            </button>
            <button
              type="button"
              className={`cm-search-opt-btn${options.regex ? " is-active" : ""}`}
              onClick={() => onOptionsChange({ ...options, regex: !options.regex })}
              title="使用正则表达式"
              aria-pressed={options.regex}
            >
              .*
            </button>
          </div>

          {/* Toggle collapsible Include / Exclude file glob bar (never obscures results!) */}
          <button
            type="button"
            className={`cm-search-filter-btn${showFileFilters || hasFileFilters ? " is-active" : ""}`}
            onClick={() => setShowFileFilters((s) => !s)}
            title="按文件路径包含 / 排除"
            aria-label="文件范围过滤"
            aria-expanded={showFileFilters}
          >
            <IconFilter size={14} />
            {hasFileFilters && <span className="cm-search-filter-dot" />}
          </button>
        </div>

        {/* Collapsible Include / Exclude File Glob Row */}
        {showFileFilters && (
          <div className="cm-gsearch-glob-row">
            <label className="cm-gsearch-glob-field">
              <span>包含的文件</span>
              <input
                type="text"
                value={includeFilter}
                onChange={(e) => onIncludeChange(e.target.value)}
                placeholder="例如 *.go, internal/router"
              />
            </label>
            <label className="cm-gsearch-glob-field">
              <span>排除的文件</span>
              <input
                type="text"
                value={excludeFilter}
                onChange={(e) => onExcludeChange(e.target.value)}
                placeholder="例如 *_test.go"
              />
            </label>
            {hasFileFilters && (
              <button
                type="button"
                className="cm-gsearch-glob-clear"
                onClick={onResetFilters}
              >
                清空
              </button>
            )}
          </div>
        )}

        {/* Result Summary Strip */}
        {(searchRes.error || query) && (
          <div className="cm-gsearch-status-bar">
            {searchRes.error ? (
              <span className="cm-gsearch-error">正则表达式错误：{searchRes.error}</span>
            ) : (
              <span className="cm-gsearch-status-count">
                <strong className="cm-tabular">{searchRes.totalMatches}</strong> 个结果 -{" "}
                <strong className="cm-tabular">{searchRes.groups.length}</strong> 个文件
              </span>
            )}
            {searchRes.groups.length > 1 && (
              <button
                type="button"
                className="cm-gsearch-chip-clear"
                onClick={() =>
                  setCollapsedFiles((prev) =>
                    prev.size === searchRes.groups.length
                      ? new Set()
                      : new Set(searchRes.groups.map((g) => g.filePath))
                  )
                }
              >
                {collapsedFiles.size === searchRes.groups.length ? "全部展开" : "全部折叠"}
              </button>
            )}
          </div>
        )}

        {/* Content Search Results (Grouped Per File) or Calm Empty Prompt */}
        <div className="cm-gsearch-list">
          {!query ? (
            <div className="cm-gsearch-welcome">
              <div className="cm-gsearch-welcome-title">跨文件全文检索</div>
              <div className="cm-gsearch-welcome-sub">
                输入关键字或正则，检索全部{" "}
                <strong className="cm-tabular">{manifest.files.length}</strong> 个文件源码、
                <strong className="cm-tabular">{totalBlockCount}</strong> 个块说明与{" "}
                <strong className="cm-tabular">{comments.length}</strong> 条批注
              </div>
              <div className="cm-gsearch-welcome-tips">
                <span>找文件 / 跳行号 / 切命令请用 <kbd className="cm-kbd-hint">Ctrl+P</kbd></span>
              </div>
            </div>
          ) : !searchRes.error && searchRes.groups.length === 0 ? (
            <div className="cm-gsearch-empty">未找到匹配「{query}」的内容</div>
          ) : (
            searchRes.groups.map((group) => {
              const isCollapsed = collapsedFiles.has(group.filePath);
              const hlLines = highlightedByFile.get(group.filePath) ?? [];
              const fileColors = blockColorsByFile.get(group.filePath);
              return (
                <section key={group.filePath} className="cm-gsearch-code-group">
                  <div className="cm-gsearch-file-row">
                    <button
                      type="button"
                      className="cm-gsearch-file-toggle"
                      onClick={() => toggleCollapseFile(group.filePath)}
                      aria-label={isCollapsed ? "展开文件结果" : "折叠文件结果"}
                    >
                      {isCollapsed ? <IconChevronRight size={13} /> : <IconChevronDown size={13} />}
                    </button>
                    <button
                      type="button"
                      className="cm-gsearch-code-file"
                      onClick={() =>
                        onJumpResult(
                          {
                            file_path: group.filePath,
                            line:
                              group.codeHunks[0]?.firstMatchLine ??
                              group.blockHits[0]?.block.start_line ??
                              group.commentHits[0]?.comment.start_line ??
                              1,
                          },
                          group.codeHunks.length > 0 ? query : undefined,
                          options
                        )
                      }
                    >
                      <IconFile size={13} />
                      <span className="cm-gsearch-code-file-path">{group.filePath}</span>
                      <span className="cm-flat-row-right cm-tabular">{group.totalMatches} 处</span>
                    </button>
                  </div>

                  {!isCollapsed && (
                    <div className="cm-gsearch-file-body">
                      {/* Matching Block Notes in this file */}
                      {group.blockHits.map((bh) => {
                        const col = fileColors?.get(bh.block.id);
                        const titleHit = bh.matchedFields.find((f) => f.field === "title");
                        const snippetField =
                          bh.matchedFields.find((f) => f.field === "summary") ??
                          bh.matchedFields.find((f) => f.field === "detail");
                        return (
                          <button
                            key={`blk-${bh.block.id}`}
                            type="button"
                            className="cm-gsearch-note-hit"
                            style={{ borderLeftColor: col?.accent ?? "var(--cm-accent)" }}
                            onClick={() =>
                              onJumpResult({
                                file_path: bh.filePath,
                                block_id: bh.block.id,
                                line: bh.block.start_line,
                              })
                            }
                          >
                            <div className="cm-flat-row-primary">
                              <span className="cm-gsearch-kind-pill">块说明</span>
                              <span className="cm-flat-row-id cm-tabular">{bh.block.id}</span>
                              <span
                                className="cm-flat-row-title"
                                dangerouslySetInnerHTML={{
                                  __html: highlightPlainText(bh.block.title, titleHit?.spans ?? []),
                                }}
                              />
                              <span className="cm-flat-row-right cm-tabular">
                                L{bh.block.start_line}–L{bh.block.end_line}
                              </span>
                            </div>
                            {snippetField && (
                              <div
                                className="cm-flat-row-snippet"
                                dangerouslySetInnerHTML={{
                                  __html: highlightInlineCodeText(
                                    snippetField.text,
                                    snippetField.spans
                                  ),
                                }}
                              />
                            )}
                          </button>
                        );
                      })}

                      {/* Matching Comments in this file */}
                      {group.commentHits.map((ch) => {
                        const loc =
                          ch.comment.start_line === ch.comment.end_line
                            ? `L${ch.comment.start_line}`
                            : `L${ch.comment.start_line}–L${ch.comment.end_line}`;
                        return (
                          <button
                            key={`cmt-${ch.comment.id}`}
                            type="button"
                            className="cm-gsearch-note-hit is-comment"
                            onClick={() =>
                              onJumpResult({
                                file_path: ch.filePath,
                                block_id: ch.comment.block_id,
                                line: ch.comment.start_line,
                              })
                            }
                          >
                            <div className="cm-flat-row-primary">
                              <span className="cm-gsearch-kind-pill is-comment">
                                <IconMessage size={10} />
                                <span>批注</span>
                              </span>
                              <span
                                className="cm-flat-row-title"
                                dangerouslySetInnerHTML={{
                                  __html: highlightPlainText(ch.comment.body, ch.spans),
                                }}
                              />
                              <span className="cm-flat-row-right cm-tabular">{loc}</span>
                            </div>
                          </button>
                        );
                      })}

                      {/* Matching Source Code Lines with +/-1 context */}
                      {group.codeHunks.map((hunk, hIdx) => (
                        <div key={`${group.filePath}-h-${hIdx}`} className="cm-gsearch-hunk">
                          {hunk.lines.map((ln) => {
                            const baseHtml = hlLines[ln.lineNum - 1] ?? "";
                            const isHit = ln.matches.length > 0;
                            const renderedHtml = isHit
                              ? highlightMatchesInHtml(baseHtml, ln.matches)
                              : baseHtml;
                            const col = ln.blockId ? fileColors?.get(ln.blockId) : undefined;
                            return (
                              <button
                                key={ln.lineNum}
                                type="button"
                                className={`cm-gsearch-line${isHit ? " is-match" : ""}`}
                                style={{ borderLeftColor: col?.accent ?? "transparent" }}
                                onClick={() =>
                                  onJumpResult(
                                    {
                                      file_path: group.filePath,
                                      block_id: ln.blockId,
                                      line: ln.lineNum,
                                    },
                                    query,
                                    options
                                  )
                                }
                              >
                                <span className="cm-gsearch-ln cm-tabular">
                                  {ln.lineNum}
                                  {isHit ? ":" : " "}
                                </span>
                                <code
                                  className="cm-gsearch-code"
                                  dangerouslySetInnerHTML={{ __html: renderedHtml || " " }}
                                />
                                {isHit && ln.blockId && (
                                  <span className="cm-gsearch-line-bid cm-tabular">
                                    {ln.blockId}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
