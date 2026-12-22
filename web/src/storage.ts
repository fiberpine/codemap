import type { CommentScope, ReviewComment, ThemeMode } from "./types";
import { createCommentId, normalizeLogicalPath } from "./types";

const EXPORT_DIR_KEY = "codemap:exportDir";
const THEME_KEY = "codemap:theme";

export function readStoredTheme(): ThemeMode {
  try {
    const v = window.localStorage.getItem(THEME_KEY);
    if (v === "dark" || v === "light") return v;
  } catch {
    // Ignore storage errors
  }
  return "light";
}

export function writeStoredTheme(theme: ThemeMode): void {
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Ignore
  }
}

export function readStoredNumber(key: string, fallback: number, min: number, max: number): number {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const n = Number(raw);
    if (Number.isFinite(n) && n >= min && n <= max) return n;
  } catch {
    // Ignore
  }
  return fallback;
}

export function readStoredExportDir(fallback = ""): string {
  try {
    const v = window.localStorage.getItem(EXPORT_DIR_KEY);
    if (v !== null) return v;
  } catch {
    // Ignore
  }
  return fallback;
}

export function writeStoredExportDir(dir: string): void {
  try {
    window.localStorage.setItem(EXPORT_DIR_KEY, dir);
  } catch {
    // Ignore
  }
}

export function readLocalComments(mapId: string): ReviewComment[] {
  try {
    const raw = window.localStorage.getItem(`codemap:comments:v2:${mapId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === "object" && Array.isArray(parsed.comments)
        ? parsed.comments
        : [];
    const now = new Date().toISOString();
    const out: ReviewComment[] = [];
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      const c = item as Record<string, unknown>;
      const fp = typeof c.file_path === "string" ? normalizeLogicalPath(c.file_path) : "";
      if (!fp) continue;
      const startLine = typeof c.start_line === "number" ? Math.max(1, Math.floor(c.start_line)) : 1;
      const endLine =
        typeof c.end_line === "number" ? Math.max(startLine, Math.floor(c.end_line)) : startLine;
      const scope: CommentScope = c.scope === "block" ? "block" : "lines";
      out.push({
        id: typeof c.id === "string" && c.id ? c.id : createCommentId(),
        file_path: fp,
        block_id: typeof c.block_id === "string" && c.block_id ? c.block_id : undefined,
        scope,
        start_line: startLine,
        end_line: endLine,
        body: typeof c.body === "string" ? c.body : "",
        code_excerpt: typeof c.code_excerpt === "string" ? c.code_excerpt : undefined,
        created_at: typeof c.created_at === "string" ? c.created_at : now,
        updated_at: typeof c.updated_at === "string" ? c.updated_at : now,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export function writeLocalComments(mapId: string, comments: ReviewComment[]): void {
  try {
    window.localStorage.setItem(`codemap:comments:v2:${mapId}`, JSON.stringify(comments));
  } catch {
    // Ignore quota errors
  }
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
  }
  try {
    const sel = window.getSelection();
    const savedRanges: Range[] = [];
    if (sel) {
      for (let i = 0; i < sel.rangeCount; i++) {
        savedRanges.push(sel.getRangeAt(i).cloneRange());
      }
    }
    const prevActive =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "true");
    ta.style.position = "fixed";
    ta.style.top = "0";
    ta.style.left = "-9999px";
    ta.style.opacity = "0";
    ta.style.pointerEvents = "none";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    if (sel && savedRanges.length > 0) {
      sel.removeAllRanges();
      for (const r of savedRanges) sel.addRange(r);
    }
    if (prevActive && prevActive !== document.body) {
      prevActive.focus({ preventScroll: true });
    }
    return ok;
  } catch {
    return false;
  }
}
