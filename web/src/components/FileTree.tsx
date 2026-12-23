import React, { useEffect, useMemo, useRef, useState } from "react";
import type { CodeMapManifest } from "../types";
import { copyTextToClipboard } from "../storage";
import { buildFileTree, getAncestorDirs, type FileTreeNode } from "../utils/fileTree";
import { IconCheck, IconChevronDown, IconChevronRight, IconClose, IconCopy, IconFile } from "./Icons";

interface FileTreeProps {
  manifest: CodeMapManifest;
  commentCountByFile: Map<string, number>;
  activeFilePath: string | null;
  isDrawer: boolean;
  width: number;
  onSelectFile: (filePath: string) => void;
  onClose: () => void;
}

export const FileTree: React.FC<FileTreeProps> = ({
  manifest,
  commentCountByFile,
  activeFilePath,
  isDrawer,
  width,
  onSelectFile,
  onClose,
}) => {
  const [query, setQuery] = useState("");
  const [collapsedDirs, setCollapsedDirs] = useState<Set<string>>(new Set());
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopyPath = (e: React.MouseEvent, filePath: string) => {
    e.preventDefault();
    e.stopPropagation();
    void copyTextToClipboard(filePath).then((ok) => {
      if (!ok) return;
      setCopiedPath(filePath);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedPath(null);
      }, 1200);
    });
  };

  useEffect(() => {
    if (!activeFilePath) return;
    const dirs = getAncestorDirs(activeFilePath);
    if (dirs.length === 0) return;
    setCollapsedDirs((prev) => {
      let changed = false;
      const next = new Set(prev);
      for (const d of dirs) {
        if (next.delete(d)) changed = true;
      }
      return changed ? next : prev;
    });
  }, [activeFilePath]);

  const filteredFiles = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return manifest.files;
    return manifest.files.filter(
      (f) =>
        f.path.toLowerCase().includes(q) ||
        (f.summary ?? "").toLowerCase().includes(q)
    );
  }, [manifest.files, query]);

  const treeNodes = useMemo(() => buildFileTree(filteredFiles), [filteredFiles]);

  const toggleDir = (dirPath: string) => {
    setCollapsedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(dirPath)) next.delete(dirPath);
      else next.add(dirPath);
      return next;
    });
  };

  const renderDirNodes = (nodes: FileTreeNode[], depth: number): React.ReactNode => {
    return nodes.map((node) => {
      if (node.kind === "file") {
        const isActive = node.path === activeFilePath;
        const isCopied = copiedPath === node.path;
        const cCount = commentCountByFile.get(node.path) ?? 0;
        return (
          <div
            key={node.path}
            className={`cm-tree-item${isActive ? " is-active" : ""}`}
          >
            <button
              type="button"
              className="cm-tree-row cm-tree-file"
              style={{ paddingLeft: `${10 + depth * 13}px` }}
              onClick={() => {
                onSelectFile(node.path);
                if (isDrawer) onClose();
              }}
              title={node.path}
            >
              <IconFile size={13} className="cm-tree-ico" />
              <span className="cm-tree-name">{node.name}</span>
              {cCount > 0 && (
                <span className="cm-file-tab-badge cm-tabular" title={`${cCount} 条批注`}>
                  {cCount}
                </span>
              )}
            </button>
            <button
              type="button"
              className={`cm-tree-copy-btn${isCopied ? " is-copied" : ""}`}
              onClick={(e) => handleCopyPath(e, node.path)}
              title={isCopied ? "已复制路径" : `复制路径：${node.path}`}
              aria-label={`复制路径 ${node.path}`}
            >
              {isCopied ? <IconCheck size={12} /> : <IconCopy size={12} />}
            </button>
          </div>
        );
      }
      const collapsed = collapsedDirs.has(node.path) && !query.trim();
      return (
        <div key={node.path}>
          <button
            type="button"
            className="cm-tree-row cm-tree-dir"
            style={{ paddingLeft: `${8 + depth * 13}px` }}
            onClick={() => toggleDir(node.path)}
          >
            {collapsed ? (
              <IconChevronRight size={12} className="cm-tree-caret" />
            ) : (
              <IconChevronDown size={12} className="cm-tree-caret" />
            )}
            <span className="cm-tree-dir-name">{node.name}</span>
          </button>
          {!collapsed && node.children && renderDirNodes(node.children, depth + 1)}
        </div>
      );
    });
  };

  const panel = (
    <aside
      className={`cm-filetree${isDrawer ? " is-drawer" : ""}`}
      style={isDrawer ? undefined : { width: `${width}px` }}
      aria-label="文件列表"
    >
      <div className="cm-filetree-head">
        <span className="cm-filetree-title">
          文件 <span className="cm-tabular cm-muted">{manifest.files.length}</span>
        </span>
        {isDrawer && (
          <button
            type="button"
            className="cm-icon-btn is-sm"
            onClick={onClose}
            aria-label="关闭文件抽屉"
          >
            <IconClose size={13} />
          </button>
        )}
      </div>

      {manifest.files.length > 6 && (
        <div className="cm-filetree-search">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="过滤文件…"
            aria-label="过滤文件"
          />
        </div>
      )}

      <div className="cm-filetree-body">{renderDirNodes(treeNodes, 0)}</div>
    </aside>
  );

  if (isDrawer) {
    return (
      <div className="cm-drawer-backdrop" onClick={onClose}>
        <div className="cm-drawer-shell" onClick={(e) => e.stopPropagation()}>
          {panel}
        </div>
      </div>
    );
  }

  return panel;
};
