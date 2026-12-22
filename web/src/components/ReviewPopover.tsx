import React, { useEffect, useRef, useState } from "react";
import type { CodeMapManifest, JumpTarget, ReviewComment } from "../types";
import { copyTextToClipboard } from "../storage";
import { basename } from "../utils/fileTree";
import {
  buildAgentPrompt,
  buildCompactReviewJson,
  buildReviewMarkdown,
  defaultExportFilename,
  formatLineRange,
  joinDisplayPath,
  parseImportedReviewComments,
  saveReviewFile,
  sortComments,
  supportsSaveFilePicker,
  type ExportFormat,
} from "../utils/reviewExport";
import {
  IconCheck,
  IconClose,
  IconCopy,
  IconDownload,
  IconFolder,
  IconUpload,
} from "./Icons";

interface ReviewPopoverProps {
  manifest: CodeMapManifest;
  comments: ReviewComment[];
  exportDir: string;
  onChangeExportDir: (dir: string) => void;
  anchorRef: React.RefObject<HTMLButtonElement>;
  onJump: (target: JumpTarget) => void;
  onDeleteComment: (commentId: string) => void;
  onImportComments: (comments: ReviewComment[]) => void;
  onClose: () => void;
}

export const ReviewPopover: React.FC<ReviewPopoverProps> = ({
  manifest,
  comments,
  exportDir,
  onChangeExportDir,
  anchorRef,
  onJump,
  onDeleteComment,
  onImportComments,
  onClose,
}) => {
  const popRef = useRef<HTMLDivElement | null>(null);
  const importRef = useRef<HTMLInputElement | null>(null);
  const [format, setFormat] = useState<ExportFormat>("json");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const items = sortComments(comments);
  const canPickPath = supportsSaveFilePicker();
  const suggestedFile = defaultExportFilename(manifest.map_id, format);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (
        popRef.current &&
        !popRef.current.contains(t) &&
        !(anchorRef.current && anchorRef.current.contains(t))
      ) {
        onClose();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [anchorRef, onClose]);

  const flashFeedback = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback((cur) => (cur === msg ? null : cur)), 2400);
  };

  const getFileContent = () =>
    format === "json"
      ? buildCompactReviewJson(items)
      : buildReviewMarkdown(manifest, items);

  const handleExportAndCopy = async (pickLocation: boolean) => {
    if (busy || items.length === 0) return;
    setBusy(true);
    try {
      if (!pickLocation) {
        // Copy while the click user-gesture is fresh, then trigger browser download
        const displayPath = joinDisplayPath(exportDir, suggestedFile);
        const promptText = buildAgentPrompt(manifest, items, displayPath);
        const copied = await copyTextToClipboard(promptText);
        await saveReviewFile({
          filename: suggestedFile,
          content: getFileContent(),
          format,
          pickLocation: false,
        });
        flashFeedback(copied ? "已下载并复制 Prompt" : "已下载（剪贴板复制失败）");
        return;
      }

      const res = await saveReviewFile({
        filename: suggestedFile,
        content: getFileContent(),
        format,
        pickLocation: true,
      });
      if (res.cancelled) return;

      const displayPath = joinDisplayPath(exportDir, res.fileName);
      const promptText = buildAgentPrompt(manifest, items, displayPath);
      const copied = await copyTextToClipboard(promptText);
      flashFeedback(copied ? "已保存并复制 Prompt" : "已保存（剪贴板复制失败）");
    } finally {
      setBusy(false);
    }
  };

  const handleCopyPromptOnly = async () => {
    if (busy || items.length === 0) return;
    setBusy(true);
    try {
      const displayPath = exportDir.trim()
        ? joinDisplayPath(exportDir, suggestedFile)
        : undefined;
      const promptText = buildAgentPrompt(manifest, items, displayPath);
      const copied = await copyTextToClipboard(promptText);
      flashFeedback(copied ? "已复制 Prompt 到剪贴板" : "复制失败，请检查剪贴板权限");
    } finally {
      setBusy(false);
    }
  };

  const handleImportJson = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text());
      const imported = parseImportedReviewComments(parsed);
      if (imported.length === 0) {
        flashFeedback("文件中未找到有效批注");
        return;
      }
      onImportComments(imported);
      flashFeedback(`已导入 ${imported.length} 条批注`);
    } catch {
      flashFeedback("JSON 解析失败");
    }
  };

  return (
    <div ref={popRef} className="cm-review-popover" role="dialog" aria-label="批注清单">
      <div className="cm-sp-head">
        <span className="cm-sp-title">
          批注 <span className="cm-tabular cm-muted">({items.length})</span>
        </span>
        <div className="cm-sp-head-actions">
          <button
            type="button"
            className="cm-icon-btn is-sm"
            onClick={() => importRef.current?.click()}
            title="导入 codemap-review.json"
            aria-label="导入批注 JSON"
          >
            <IconUpload size={13} />
          </button>
          <button
            type="button"
            className="cm-icon-btn is-sm"
            onClick={onClose}
            aria-label="关闭"
          >
            <IconClose size={13} />
          </button>
        </div>
      </div>

      <div className="cm-sp-list">
        {items.length === 0 ? (
          <div className="cm-sp-empty">
            暂无批注。点击代码块的 💬，或框选代码行后点击「批注」即可添加。
          </div>
        ) : (
          items.map((c) => {
            const loc = formatLineRange(c.start_line, c.end_line);
            return (
              <div key={c.id} className="cm-sp-item">
                <button
                  type="button"
                  className="cm-sp-item-main"
                  onClick={() => {
                    onJump({
                      file_path: c.file_path,
                      block_id: c.block_id,
                      line: c.start_line,
                    });
                    onClose();
                  }}
                >
                  <div className="cm-sp-item-top">
                    <span className="cm-sp-item-loc cm-tabular">
                      {basename(c.file_path)}:{loc}
                    </span>
                    {c.scope === "block" && c.block_id && (
                      <span className="cm-sp-scope">{c.block_id}</span>
                    )}
                  </div>
                  <div className="cm-sp-item-note">{c.body.trim()}</div>
                </button>
                <button
                  type="button"
                  className="cm-sn-btn"
                  onClick={() => onDeleteComment(c.id)}
                  title="删除此批注"
                  aria-label="删除此批注"
                >
                  <IconClose size={12} />
                </button>
              </div>
            );
          })
        )}
      </div>

      <div className="cm-sp-foot">
        <div className="cm-sp-path-row">
          <input
            type="text"
            className="cm-sp-dir-input"
            value={exportDir}
            onChange={(e) => onChangeExportDir(e.target.value)}
            placeholder="默认导出目录（写入 Prompt 路径提示）"
            title="导出目录路径：用于生成带完整路径的 Agent Prompt，会自动记住"
            aria-label="默认导出目录"
          />
          <div className="cm-sp-fmt-switch" role="group" aria-label="导出格式">
            <button
              type="button"
              className={format === "json" ? "is-active" : ""}
              onClick={() => setFormat("json")}
            >
              .json
            </button>
            <button
              type="button"
              className={format === "md" ? "is-active" : ""}
              onClick={() => setFormat("md")}
            >
              .md
            </button>
          </div>
        </div>

        <div className="cm-sp-foot-primary">
          <button
            type="button"
            className="cm-primary-btn is-full"
            disabled={busy || items.length === 0}
            onClick={() => void handleExportAndCopy(false)}
            title={`下载 ${suggestedFile} 并复制带路径的 Prompt 到剪贴板`}
          >
            {feedback ? <IconCheck size={13} /> : <IconDownload size={13} />}
            <span>{feedback ?? `下载 ${format === "json" ? ".json" : ".md"} 并复制 Prompt`}</span>
          </button>
        </div>

        <div className="cm-sp-foot-export">
          {canPickPath && (
            <button
              type="button"
              className="cm-sp-export-btn"
              disabled={busy || items.length === 0}
              onClick={() => void handleExportAndCopy(true)}
              title="弹出系统保存窗口选择保存路径，同时复制 Prompt 到剪贴板"
            >
              <IconFolder size={12} />
              <span>选路径保存 + 复制</span>
            </button>
          )}
          <button
            type="button"
            className="cm-sp-export-btn"
            disabled={busy || items.length === 0}
            onClick={() => void handleCopyPromptOnly()}
            title="不下载文件，直接复制完整 Prompt 到剪贴板"
          >
            <IconCopy size={12} />
            <span>仅复制 Prompt</span>
          </button>
        </div>
      </div>

      <input
        ref={importRef}
        type="file"
        accept=".json,application/json"
        className="cm-hidden-input"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleImportJson(f);
          e.target.value = "";
        }}
      />
    </div>
  );
};
