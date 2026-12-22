import type { Block, ReviewComment, SourceFile } from "../types";

export type SearchKind = "all" | "code" | "block" | "comment";

export interface SearchOptions {
  caseSensitive: boolean;
  wholeWord: boolean;
  regex: boolean;
}

interface LineMatch {
  line: number; // 1-indexed
  start: number; // 0-indexed plain-text char offset
  end: number; // exclusive
  matchIndex: number; // global 0-indexed match order within file
}

export interface TextSpan {
  start: number;
  end: number;
  isCurrent?: boolean;
}

interface GlobalSearchLine {
  lineNum: number;
  text: string;
  matches: TextSpan[];
  blockId?: string;
}

interface GlobalSearchHunk {
  lines: GlobalSearchLine[];
  firstMatchLine: number;
}

interface GlobalBlockFieldHit {
  field: "id" | "title" | "summary" | "detail";
  text: string;
  spans: TextSpan[];
}

interface GlobalBlockHit {
  filePath: string;
  block: Block;
  matchedFields: GlobalBlockFieldHit[];
}

interface GlobalCommentHit {
  filePath: string;
  comment: ReviewComment;
  spans: TextSpan[];
}

interface GlobalFileResultGroup {
  filePath: string;
  language?: string;
  totalMatches: number;
  codeHunks: GlobalSearchHunk[];
  blockHits: GlobalBlockHit[];
  commentHits: GlobalCommentHit[];
}

interface WorkspaceSearchResult {
  groups: GlobalFileResultGroup[];
  totalMatches: number;
  kindCounts: Record<SearchKind, number>;
  error?: string;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildSearchRegex(
  query: string,
  opts: SearchOptions
): { regex: RegExp | null; error?: string } {
  if (!query) return { regex: null };
  let pattern = opts.regex ? query : escapeRegExp(query);
  if (opts.wholeWord) {
    pattern = `\\b(?:${pattern})\\b`;
  }
  const flags = opts.caseSensitive ? "g" : "gi";
  try {
    return { regex: new RegExp(pattern, flags) };
  } catch (err) {
    return {
      regex: null,
      error: err instanceof Error ? err.message : "无效正则表达式",
    };
  }
}

function findMatchesInLine(lineText: string, regex: RegExp, maxPerLine = 100): TextSpan[] {
  const spans: TextSpan[] = [];
  regex.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(lineText)) !== null && spans.length < maxPerLine) {
    const start = m.index;
    const end = start + m[0].length;
    if (end > start) {
      spans.push({ start, end });
    }
    if (m[0].length === 0) {
      regex.lastIndex += 1;
      if (regex.lastIndex > lineText.length) break;
    }
  }
  return spans;
}

export function findAllMatchesInLines(
  rawLines: string[],
  regex: RegExp | null,
  maxTotal = 5000
): LineMatch[] {
  if (!regex || rawLines.length === 0) return [];
  const out: LineMatch[] = [];
  let idx = 0;
  for (let i = 0; i < rawLines.length && out.length < maxTotal; i++) {
    const spans = findMatchesInLine(rawLines[i], regex);
    for (const s of spans) {
      out.push({
        line: i + 1,
        start: s.start,
        end: s.end,
        matchIndex: idx++,
      });
      if (out.length >= maxTotal) break;
    }
  }
  return out;
}

export function highlightPlainText(text: string, spans: TextSpan[]): string {
  if (!text) return "";
  if (spans.length === 0) return escapeHtml(text);
  const sorted = [...spans].sort((a, b) => a.start - b.start);
  let out = "";
  let pos = 0;
  for (const s of sorted) {
    const start = Math.max(pos, Math.min(text.length, s.start));
    const end = Math.max(start, Math.min(text.length, s.end));
    if (start > pos) out += escapeHtml(text.slice(pos, start));
    if (end > start) {
      out += `<mark class="cm-search-mark${s.isCurrent ? " is-current" : ""}">${escapeHtml(
        text.slice(start, end)
      )}</mark>`;
    }
    pos = end;
  }
  if (pos < text.length) out += escapeHtml(text.slice(pos));
  return out;
}

export function highlightInlineCodeText(text: string, spans: TextSpan[]): string {
  const html = highlightPlainText(text, spans);
  return html.replace(/`([^`\n]+)`/g, (full, inner: string) => {
    const opens = (inner.match(/<mark\b/g) ?? []).length;
    const closes = (inner.match(/<\/mark>/g) ?? []).length;
    if (opens !== closes) return full;
    return `<code class="cm-md-code">${inner}</code>`;
  });
}

/**
 * Inject balanced <mark> tags around matched plain-text character ranges inside
 * an already syntax-highlighted HTML line without corrupting <span> tags or HTML entities.
 */
export function highlightMatchesInHtml(html: string, spans: TextSpan[]): string {
  if (spans.length === 0 || !html) return html;
  const sorted = [...spans].sort((a, b) => a.start - b.start);

  let out = "";
  let i = 0;
  let textPos = 0;
  let spanIdx = 0;
  let activeMark: TextSpan | null = null;

  const openMarkTag = (s: TextSpan) =>
    `<mark class="cm-search-mark${s.isCurrent ? " is-current" : ""}">`;

  const syncMarkBoundary = () => {
    if (activeMark && textPos >= activeMark.end) {
      out += "</mark>";
      activeMark = null;
    }
    while (spanIdx < sorted.length && sorted[spanIdx].end <= textPos) {
      spanIdx++;
    }
    if (!activeMark && spanIdx < sorted.length && textPos >= sorted[spanIdx].start) {
      activeMark = sorted[spanIdx];
      out += openMarkTag(activeMark);
    }
  };

  while (i < html.length) {
    if (html[i] === "<") {
      const gt = html.indexOf(">", i + 1);
      if (gt === -1) {
        syncMarkBoundary();
        out += html.slice(i);
        break;
      }
      const tag = html.slice(i, gt + 1);
      if (activeMark) {
        out += "</mark>" + tag + openMarkTag(activeMark);
      } else {
        out += tag;
      }
      i = gt + 1;
      continue;
    }

    syncMarkBoundary();

    if (html[i] === "&") {
      const semi = html.indexOf(";", i + 1);
      if (semi !== -1 && semi - i <= 10) {
        out += html.slice(i, semi + 1);
        i = semi + 1;
        textPos += 1;
        continue;
      }
    }

    out += html[i];
    i += 1;
    textPos += 1;
  }

  if (activeMark) {
    out += "</mark>";
  }
  return out;
}

function compileFilterPattern(raw: string): RegExp[] {
  return raw
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean)
    .map((token) => {
      const norm = token.replace(/\\/g, "/");
      const hasWildcard = norm.includes("*") || norm.includes("?");
      if (!hasWildcard) {
        return new RegExp(escapeRegExp(norm), "i");
      }
      const glob = norm
        .split("**")
        .map((part) =>
          part
            .split("*")
            .map((seg) => seg.split("?").map(escapeRegExp).join("."))
            .join("[^/]*")
        )
        .join(".*");
      const prefix = norm.includes("/") ? "^" : "(?:^|/)";
      return new RegExp(`${prefix}${glob}$`, "i");
    });
}

function matchesFileFilter(filePath: string, includeRaw: string, excludeRaw: string): boolean {
  const norm = filePath.replace(/\\/g, "/");
  const includes = compileFilterPattern(includeRaw);
  if (includes.length > 0 && !includes.some((re) => re.test(norm))) {
    return false;
  }
  const excludes = compileFilterPattern(excludeRaw);
  if (excludes.length > 0 && excludes.some((re) => re.test(norm))) {
    return false;
  }
  return true;
}

function buildBlockByLine(blocks: Block[]): Map<number, Block> {
  const map = new Map<number, Block>();
  for (const blk of blocks) {
    for (let ln = blk.start_line; ln <= blk.end_line; ln++) {
      map.set(ln, blk);
    }
  }
  return map;
}

interface RawCodeLineHit {
  lineNum: number;
  spans: TextSpan[];
  blockId?: string;
}

function buildHunksForLines(
  allLines: string[],
  hits: RawCodeLineHit[],
  blockByLine: Map<number, Block>,
  ctx: number
): GlobalSearchHunk[] {
  if (hits.length === 0) return [];
  const hitByLine = new Map<number, RawCodeLineHit>();
  for (const h of hits) hitByLine.set(h.lineNum, h);

  const hunks: GlobalSearchHunk[] = [];
  let curStart = Math.max(1, hits[0].lineNum - ctx);
  let curEnd = Math.min(allLines.length, hits[0].lineNum + ctx);
  let firstMatch = hits[0].lineNum;

  const pushHunk = (s: number, e: number, first: number) => {
    const hunkLines: GlobalSearchLine[] = [];
    for (let ln = s; ln <= e; ln++) {
      const hit = hitByLine.get(ln);
      const owner = blockByLine.get(ln);
      hunkLines.push({
        lineNum: ln,
        text: allLines[ln - 1] ?? "",
        matches: hit?.spans ?? [],
        blockId: hit?.blockId ?? owner?.id,
      });
    }
    hunks.push({ lines: hunkLines, firstMatchLine: first });
  };

  for (let k = 1; k < hits.length; k++) {
    const ln = hits[k].lineNum;
    const nextStart = Math.max(1, ln - ctx);
    const nextEnd = Math.min(allLines.length, ln + ctx);
    if (nextStart <= curEnd + 1) {
      curEnd = Math.max(curEnd, nextEnd);
    } else {
      pushHunk(curStart, curEnd, firstMatch);
      curStart = nextStart;
      curEnd = nextEnd;
      firstMatch = ln;
    }
  }
  pushHunk(curStart, curEnd, firstMatch);
  return hunks;
}

/**
 * Pure full-text content search across source code, block notes, and review comments,
 * grouped cleanly per file (strictly differentiated from Quick Open file navigation).
 */
export function searchWorkspace(opts: {
  files: Array<{ file: SourceFile; content: string }>;
  comments: ReviewComment[];
  query: string;
  searchOptions: SearchOptions;
  includeFilter: string;
  excludeFilter: string;
  kind: SearchKind;
  contextLines?: number;
  maxCodeMatchesTotal?: number;
}): WorkspaceSearchResult {
  const kindCounts: Record<SearchKind, number> = { all: 0, code: 0, block: 0, comment: 0 };
  const hasQuery = opts.query.length > 0;
  const { regex, error } = hasQuery
    ? buildSearchRegex(opts.query, opts.searchOptions)
    : { regex: null, error: undefined };

  if (error || !regex) {
    return { groups: [], totalMatches: 0, kindCounts, error };
  }

  const allowKind = (k: Exclude<SearchKind, "all">) => opts.kind === "all" || opts.kind === k;
  const ctx = opts.contextLines ?? 1;
  const maxCode = opts.maxCodeMatchesTotal ?? 1000;

  const commentsByFile = new Map<string, ReviewComment[]>();
  for (const c of opts.comments) {
    const list = commentsByFile.get(c.file_path) ?? [];
    list.push(c);
    commentsByFile.set(c.file_path, list);
  }

  const groups: GlobalFileResultGroup[] = [];
  let rawCodeTotal = 0;
  let totalMatches = 0;

  for (const { file, content } of opts.files) {
    if (!matchesFileFilter(file.path, opts.includeFilter, opts.excludeFilter)) continue;

    const lines = content.replace(/\r\n?/g, "\n").split("\n");
    const blockByLine = buildBlockByLine(file.blocks);

    // 1. Source code matches
    const matchedCodeHits: RawCodeLineHit[] = [];
    let fileCodeCount = 0;
    if (rawCodeTotal < maxCode) {
      for (let i = 0; i < lines.length && rawCodeTotal < maxCode; i++) {
        const spans = findMatchesInLine(lines[i], regex);
        if (spans.length === 0) continue;
        const ln = i + 1;
        const owner = blockByLine.get(ln);
        const cnt = spans.length;
        rawCodeTotal += cnt;
        kindCounts.code += cnt;
        if (allowKind("code")) {
          fileCodeCount += cnt;
          matchedCodeHits.push({ lineNum: ln, spans, blockId: owner?.id });
        }
      }
    }

    // 2. Block note matches
    const blockHits: GlobalBlockHit[] = [];
    for (const blk of file.blocks) {
      const matchedFields: GlobalBlockFieldHit[] = [];
      const testField = (field: GlobalBlockFieldHit["field"], text: string) => {
        const spans = findMatchesInLine(text, regex);
        if (spans.length > 0) {
          matchedFields.push({ field, text, spans });
        }
      };
      testField("id", blk.id);
      testField("title", blk.title);
      testField("summary", blk.summary);
      for (const d of blk.details ?? []) testField("detail", d);
      if (matchedFields.length === 0) continue;

      kindCounts.block += 1;
      if (allowKind("block")) {
        blockHits.push({ filePath: file.path, block: blk, matchedFields });
      }
    }

    // 3. Review comment matches
    const commentHits: GlobalCommentHit[] = [];
    for (const c of commentsByFile.get(file.path) ?? []) {
      const spans = findMatchesInLine(c.body, regex);
      if (spans.length === 0) continue;
      kindCounts.comment += 1;
      if (allowKind("comment")) {
        commentHits.push({
          filePath: file.path,
          comment: c,
          spans,
        });
      }
    }

    const codeHunks = buildHunksForLines(lines, matchedCodeHits, blockByLine, ctx);
    const groupTotal = fileCodeCount + blockHits.length + commentHits.length;
    if (groupTotal === 0) continue;

    totalMatches += groupTotal;
    groups.push({
      filePath: file.path,
      language: file.language,
      totalMatches: groupTotal,
      codeHunks,
      blockHits,
      commentHits,
    });
  }

  kindCounts.all = kindCounts.code + kindCounts.block + kindCounts.comment;

  return { groups, totalMatches, kindCounts };
}
