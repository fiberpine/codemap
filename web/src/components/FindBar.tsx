import React, { useEffect, useRef } from "react";
import type { SearchOptions } from "../utils/search";
import { IconClose } from "./Icons";

interface FindBarProps {
  query: string;
  options: SearchOptions;
  matchCount: number;
  currentIndex: number;
  error?: string;
  onQueryChange: (q: string) => void;
  onOptionsChange: (next: SearchOptions) => void;
  onStep: (delta: -1 | 1) => void;
  onClose: () => void;
}

/**
 * Clean VS Code-style in-file Find widget (Ctrl+F / ⌘F).
 * Features Aa (Case), ab (Whole Word), .* (Regex), exact match index, prev/next, and close.
 */
export const FindBar: React.FC<FindBarProps> = ({
  query,
  options,
  matchCount,
  currentIndex,
  error,
  onQueryChange,
  onOptionsChange,
  onStep,
  onClose,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const hasQuery = query.length > 0;
  const noResult = hasQuery && !error && matchCount === 0;

  return (
    <div className={`cm-find-bar${error ? " has-error" : ""}`} role="search" aria-label="文件内查找">
      <div className="cm-find-input-wrap">
        <input
          ref={inputRef}
          type="text"
          className="cm-find-input"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              onStep(e.shiftKey ? -1 : 1);
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              onClose();
            } else if (e.key === "F3") {
              e.preventDefault();
              onStep(e.shiftKey ? -1 : 1);
            }
          }}
          placeholder="查找…"
          aria-label="查找关键字"
        />

        <div className="cm-search-opt-group">
          <button
            type="button"
            className={`cm-search-opt-btn${options.caseSensitive ? " is-active" : ""}`}
            onClick={() => onOptionsChange({ ...options, caseSensitive: !options.caseSensitive })}
            title="区分大小写 (Alt+C)"
            aria-pressed={options.caseSensitive}
          >
            Aa
          </button>
          <button
            type="button"
            className={`cm-search-opt-btn${options.wholeWord ? " is-active" : ""}`}
            onClick={() => onOptionsChange({ ...options, wholeWord: !options.wholeWord })}
            title="全字匹配 (Alt+W)"
            aria-pressed={options.wholeWord}
          >
            ab
          </button>
          <button
            type="button"
            className={`cm-search-opt-btn${options.regex ? " is-active" : ""}`}
            onClick={() => onOptionsChange({ ...options, regex: !options.regex })}
            title="使用正则表达式 (Alt+R)"
            aria-pressed={options.regex}
          >
            .*
          </button>
        </div>
      </div>

      <span className={`cm-find-count cm-tabular${noResult || error ? " is-empty" : ""}`}>
        {error
          ? "正则错"
          : !hasQuery
            ? ""
            : matchCount > 0
              ? `${currentIndex + 1} / ${matchCount}`
              : "无结果"}
      </span>

      <button
        type="button"
        className="cm-sn-btn"
        disabled={matchCount === 0}
        onClick={() => onStep(-1)}
        title="上一个匹配项 (Shift+Enter)"
        aria-label="上一个匹配项"
      >
        ↑
      </button>
      <button
        type="button"
        className="cm-sn-btn"
        disabled={matchCount === 0}
        onClick={() => onStep(1)}
        title="下一个匹配项 (Enter)"
        aria-label="下一个匹配项"
      >
        ↓
      </button>
      <button
        type="button"
        className="cm-sn-btn"
        onClick={onClose}
        title="关闭 (Esc)"
        aria-label="关闭查找"
      >
        <IconClose size={13} />
      </button>
    </div>
  );
};
