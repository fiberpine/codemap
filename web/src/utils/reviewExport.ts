import type { CodeMapManifest, ReviewComment } from "../types";
import { createCommentId, normalizeLogicalPath } from "../types";

export type ExportFormat = "json" | "md";

const EXT_TO_FENCE: Record<string, string> = {
  py: "python",
  ts: "typescript",
  tsx: "tsx",
  js: "javascript",
  jsx: "jsx",
  go: "go",
  rs: "rust",
  cpp: "cpp",
  cc: "cpp",
  cxx: "cpp",
  hpp: "cpp",
  h: "cpp",
  c: "c",
  java: "java",
  kt: "kotlin",
  cs: "csharp",
  sh: "bash",
  sql: "sql",
  yaml: "yaml",
  yml: "yaml",
  json: "json",
  css: "css",
  html: "html",
};

function guessFenceLang(filePath: string): string {
  const dot = filePath.lastIndexOf(".");
  if (dot < 0) return "";
  return EXT_TO_FENCE[filePath.slice(dot + 1).toLowerCase()] ?? "";
}

export function formatLineRange(startLine: number, endLine: number): string {
  return startLine === endLine ? `L${startLine}` : `L${startLine}-L${endLine}`;
}

function formatCommentLine(c: ReviewComment): string {
  const loc = formatLineRange(c.start_line, c.end_line);
  return `${c.file_path}:${loc}: ${c.body.trim()}`;
}

export function sortComments(comments: ReviewComment[]): ReviewComment[] {
  return [...comments].sort(
    (a, b) =>
      a.file_path.localeCompare(b.file_path) ||
      a.start_line - b.start_line ||
      a.end_line - b.end_line
  );
}

export function defaultExportFilename(mapId: string, format: ExportFormat): string {
  const safeId = mapId.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "review";
  return `codemap-review-${safeId}.${format}`;
}

export function joinDisplayPath(dir: string, filename: string): string {
  const trimmed = dir.trim().replace(/[\\/]+$/, "");
  if (!trimmed) return filename;
  const sep = trimmed.includes("\\") && !trimmed.includes("/") ? "\\" : "/";
  return `${trimmed}${sep}${filename}`;
}

export function buildCompactReviewJson(comments: ReviewComment[]): string {
  const lines = sortComments(comments).map(formatCommentLine);
  return JSON.stringify(lines, null, 2) + "\n";
}

export function buildReviewMarkdown(manifest: CodeMapManifest, comments: ReviewComment[]): string {
  const sorted = sortComments(comments);
  const lines: string[] = [`# CodeMap Review Comments (${sorted.length} · ${manifest.title})`, ""];

  sorted.forEach((c, idx) => {
    const loc = formatLineRange(c.start_line, c.end_line);
    lines.push(`${idx + 1}. \`${c.file_path}:${loc}\`: ${c.body.trim()}`);
    if (c.code_excerpt?.trim()) {
      lines.push("", `\`\`\`${guessFenceLang(c.file_path)}`, c.code_excerpt.trimEnd(), "```");
    }
    lines.push("");
  });

  return lines.join("\n").trim() + "\n";
}

/**
 * Build a ready-to-paste Agent prompt that includes BOTH:
 * - the exported comment file path (when provided / configured)
 * - every comment inline with exact source file path & line range
 */
export function buildAgentPrompt(
  manifest: CodeMapManifest,
  comments: ReviewComment[],
  exportedFilePath?: string
): string {
  const sorted = sortComments(comments);
  const lines: string[] = [
    `以下是我在 CodeMap 审查「${manifest.title}」时留下的批注记录（共 ${sorted.length} 条）：`,
  ];
  if (exportedFilePath?.trim()) {
    lines.push(`- 批注导出文件：\`${exportedFilePath.trim()}\``);
  }
  lines.push("");

  sorted.forEach((c, idx) => {
    const loc = formatLineRange(c.start_line, c.end_line);
    lines.push(`${idx + 1}. \`${c.file_path}:${loc}\`: ${c.body.trim()}`);
  });

  lines.push(
    "",
    "请先阅读并整理上述批注，等待我的下一步指令（解释问题或按指定条目修改代码），不要直接修改代码。"
  );

  return lines.join("\n");
}

interface SaveFilePickerOptions {
  suggestedName?: string;
  types?: Array<{
    description?: string;
    accept: Record<string, string[]>;
  }>;
}

interface FileSystemWritable {
  write(data: string | Blob): Promise<void>;
  close(): Promise<void>;
}

interface FileSystemHandleLike {
  name: string;
  createWritable(): Promise<FileSystemWritable>;
}

type WindowWithSavePicker = Window & {
  showSaveFilePicker?: (options?: SaveFilePickerOptions) => Promise<FileSystemHandleLike>;
};

export function supportsSaveFilePicker(): boolean {
  return typeof (window as WindowWithSavePicker).showSaveFilePicker === "function";
}

interface SaveReviewResult {
  cancelled: boolean;
  fileName: string;
}

function triggerFileDownload(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function saveReviewFile(opts: {
  filename: string;
  content: string;
  format: ExportFormat;
  pickLocation: boolean;
}): Promise<SaveReviewResult> {
  const mime =
    opts.format === "json" ? "application/json;charset=utf-8" : "text/markdown;charset=utf-8";
  const picker = (window as WindowWithSavePicker).showSaveFilePicker;

  if (opts.pickLocation && typeof picker === "function") {
    try {
      const handle = await picker({
        suggestedName: opts.filename,
        types: [
          opts.format === "json"
            ? { description: "CodeMap Review JSON", accept: { "application/json": [".json"] } }
            : { description: "CodeMap Review Markdown", accept: { "text/markdown": [".md"] } },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(opts.content);
      await writable.close();
      return { cancelled: false, fileName: handle.name || opts.filename };
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return { cancelled: true, fileName: opts.filename };
      }
      // Fall back to standard browser download if File System Access API fails (e.g. file:// restrictions)
    }
  }

  triggerFileDownload(opts.filename, opts.content, mime);
  return { cancelled: false, fileName: opts.filename };
}

const COMPACT_LINE_RE = /^(.+?):L(\d+)(?:-L?(\d+))?:\s*([\s\S]*)$/;

export function parseImportedReviewComments(raw: unknown): ReviewComment[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as Record<string, unknown>).comments)
      ? ((raw as Record<string, unknown>).comments as unknown[])
      : [];
  const out: ReviewComment[] = [];
  const now = new Date().toISOString();

  for (const item of list) {
    if (typeof item === "string") {
      const m = item.match(COMPACT_LINE_RE);
      if (!m) continue;
      const fp = normalizeLogicalPath(m[1].trim());
      if (!fp) continue;
      const startLine = Math.max(1, Number(m[2]));
      const endLine = m[3] ? Math.max(startLine, Number(m[3])) : startLine;
      out.push({
        id: createCommentId(),
        file_path: fp,
        scope: "lines",
        start_line: startLine,
        end_line: endLine,
        body: m[4].trim(),
        created_at: now,
        updated_at: now,
      });
      continue;
    }

    if (!item || typeof item !== "object") continue;
    const c = item as Record<string, unknown>;
    const fp = typeof c.file_path === "string" ? normalizeLogicalPath(c.file_path) : "";
    if (!fp) continue;
    const startLine = typeof c.start_line === "number" ? Math.max(1, Math.floor(c.start_line)) : 1;
    const endLine =
      typeof c.end_line === "number" ? Math.max(startLine, Math.floor(c.end_line)) : startLine;
    out.push({
      id: typeof c.id === "string" && c.id ? c.id : createCommentId(),
      file_path: fp,
      block_id: typeof c.block_id === "string" && c.block_id ? c.block_id : undefined,
      scope: c.scope === "block" ? "block" : "lines",
      start_line: startLine,
      end_line: endLine,
      body: typeof c.body === "string" ? c.body.trim() : "",
      code_excerpt: typeof c.code_excerpt === "string" ? c.code_excerpt : undefined,
      created_at: typeof c.created_at === "string" ? c.created_at : now,
      updated_at: typeof c.updated_at === "string" ? c.updated_at : now,
    });
  }
  return out;
}
