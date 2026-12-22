export type ViewMode = "code" | "diagrams";
export type ThemeMode = "light" | "dark";

export const SEARCH_TAB_ID = "__codemap_search__";

interface BlockRef {
  label: string;
  file_path: string;
  block_id?: string;
  line: number;
}

export interface Block {
  id: string;
  start_line: number;
  end_line: number;
  title: string;
  summary: string;
  details?: string[];
  default_collapsed?: boolean;
  refs?: BlockRef[];
}

export interface FileGroup {
  id: string;
  label: string;
  block_ids: string[];
}

export interface SourceFile {
  path: string;
  summary?: string;
  language?: string;
  line_count?: number;
  content?: string;
  blocks: Block[];
  groups?: FileGroup[];
}

interface TourStep {
  file_path: string;
  block_id?: string;
  line: number;
  note: string;
}

export interface Tour {
  id: string;
  label: string;
  title?: string;
  description?: string;
  color?: string;
  steps: TourStep[];
}

export interface JumpTarget {
  file_path: string;
  block_id?: string;
  line?: number;
}

interface DiagramLink {
  label: string;
  file_path: string;
  block_id?: string;
  line: number;
}

export interface Diagram {
  id: string;
  title: string;
  subtitle?: string;
  file_path?: string;
  tour_id?: string;
  content: string;
  node_links?: Record<string, JumpTarget>;
  links?: DiagramLink[];
}

export interface CodeMapManifest {
  version: string;
  map_id: string;
  title: string;
  subtitle?: string;
  files: SourceFile[];
  tours: Tour[];
  diagrams: Diagram[];
}

interface BootstrapMeta {
  default_export_dir?: string;
}

interface BootstrapData {
  manifest: CodeMapManifest;
  files: Map<string, string>;
  meta: BootstrapMeta;
}

export type CommentScope = "block" | "lines";

export interface ReviewComment {
  id: string;
  file_path: string;
  block_id?: string;
  scope: CommentScope;
  start_line: number;
  end_line: number;
  body: string;
  code_excerpt?: string;
  created_at: string;
  updated_at: string;
}

export interface PendingReveal {
  filePath: string;
  blockId?: string;
  line: number;
  seq: number;
}

function fnv1aHash(str: string): string {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export function normalizeLogicalPath(p: string): string {
  return p.replace(/\\/g, "/").replace(/^\.\/+/, "").replace(/^\/+/, "");
}

function isHexColor(v: unknown): v is string {
  return typeof v === "string" && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(v.trim());
}

export function createCommentId(): string {
  return `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function normalizeBundle(raw: unknown): CodeMapManifest {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const title = typeof obj.title === "string" && obj.title.trim() ? obj.title.trim() : "CodeMap";
  const subtitle = typeof obj.subtitle === "string" ? obj.subtitle : undefined;

  const rawFiles = Array.isArray(obj.files) ? obj.files : [];
  const files: SourceFile[] = rawFiles
    .filter((f): f is Record<string, unknown> => Boolean(f && typeof f === "object"))
    .map((f, idx) => {
      const filePath = normalizeLogicalPath(
        typeof f.path === "string" && f.path ? f.path : `file_${idx}.txt`
      );
      const content = typeof f.content === "string" ? f.content.replace(/\r\n?/g, "\n") : undefined;
      const lineCount =
        typeof f.line_count === "number" && f.line_count > 0
          ? f.line_count
          : content !== undefined
            ? Math.max(1, content.split("\n").length)
            : undefined;

      const rawBlocks = Array.isArray(f.blocks) ? f.blocks : [];
      const blocks: Block[] = rawBlocks
        .filter((b): b is Record<string, unknown> => Boolean(b && typeof b === "object"))
        .map((b, bIdx) => {
          const startLine = typeof b.start_line === "number" ? Math.max(1, Math.floor(b.start_line)) : 1;
          const endLine =
            typeof b.end_line === "number" ? Math.max(startLine, Math.floor(b.end_line)) : startLine;

          const refs: BlockRef[] | undefined = Array.isArray(b.refs)
            ? b.refs
                .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === "object"))
                .map((r) => ({
                  label: typeof r.label === "string" ? r.label : String(r.block_id ?? r.file_path ?? "ref"),
                  file_path: normalizeLogicalPath(typeof r.file_path === "string" ? r.file_path : filePath),
                  block_id: typeof r.block_id === "string" ? r.block_id : undefined,
                  line: typeof r.line === "number" ? Math.max(1, Math.floor(r.line)) : 1,
                }))
            : undefined;

          return {
            id: typeof b.id === "string" && b.id ? b.id : `B${String(bIdx + 1).padStart(2, "0")}`,
            start_line: startLine,
            end_line: endLine,
            title: typeof b.title === "string" && b.title ? b.title : `Block ${bIdx + 1}`,
            summary: typeof b.summary === "string" ? b.summary : "",
            details: Array.isArray(b.details)
              ? b.details
                  .filter((d): d is string => typeof d === "string" && d.trim().length > 0)
                  .map((d) => d.trim())
              : undefined,
            default_collapsed: Boolean(b.default_collapsed),
            refs: refs && refs.length > 0 ? refs : undefined,
          };
        })
        .sort((a, b) => a.start_line - b.start_line || b.end_line - a.end_line);

      const blockIdSet = new Set(blocks.map((b) => b.id));
      const rawGroups = Array.isArray(f.groups) ? f.groups : [];
      const groups: FileGroup[] = rawGroups
        .filter((g): g is Record<string, unknown> => Boolean(g && typeof g === "object"))
        .map((g, gIdx) => {
          const ids = Array.isArray(g.block_ids)
            ? Array.from(
                new Set(
                  g.block_ids.filter(
                    (id): id is string => typeof id === "string" && blockIdSet.has(id)
                  )
                )
              )
            : [];
          return {
            id: typeof g.id === "string" && g.id ? g.id : `G${gIdx + 1}`,
            label: typeof g.label === "string" && g.label.trim() ? g.label.trim() : `分组 ${gIdx + 1}`,
            block_ids: ids,
          };
        })
        .filter((g) => g.block_ids.length > 0);

      return {
        path: filePath,
        summary: typeof f.summary === "string" ? f.summary : undefined,
        language: typeof f.language === "string" ? f.language : undefined,
        line_count: lineCount,
        content,
        blocks,
        groups: groups.length > 0 ? groups : undefined,
      };
    });

  const rawTours = Array.isArray(obj.tours) ? obj.tours : [];
  const tours: Tour[] = rawTours
    .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === "object"))
    .map((t, idx) => ({
      id: typeof t.id === "string" && t.id ? t.id : `tour_${idx}`,
      label: typeof t.label === "string" && t.label ? t.label : String(t.title ?? `Tour ${idx + 1}`),
      title: typeof t.title === "string" ? t.title : undefined,
      description: typeof t.description === "string" ? t.description : undefined,
      color: isHexColor(t.color) ? t.color.trim() : undefined,
      steps: Array.isArray(t.steps)
        ? t.steps
            .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === "object"))
            .map((s) => ({
              file_path: normalizeLogicalPath(
                typeof s.file_path === "string" ? s.file_path : files[0]?.path ?? ""
              ),
              block_id: typeof s.block_id === "string" ? s.block_id : undefined,
              line: typeof s.line === "number" ? Math.max(1, Math.floor(s.line)) : 1,
              note: typeof s.note === "string" ? s.note : "",
            }))
        : [],
    }));

  const rawDiagrams = Array.isArray(obj.diagrams) ? obj.diagrams : [];
  const diagrams: Diagram[] = rawDiagrams
    .filter((d): d is Record<string, unknown> => Boolean(d && typeof d === "object"))
    .map((d, idx) => {
      const nodeLinksRaw =
        d.node_links && typeof d.node_links === "object"
          ? (d.node_links as Record<string, unknown>)
          : undefined;
      let nodeLinks: Record<string, JumpTarget> | undefined;
      if (nodeLinksRaw) {
        nodeLinks = {};
        for (const [nodeId, target] of Object.entries(nodeLinksRaw)) {
          if (!target || typeof target !== "object") continue;
          const t = target as Record<string, unknown>;
          if (typeof t.file_path !== "string") continue;
          nodeLinks[nodeId] = {
            file_path: normalizeLogicalPath(t.file_path),
            block_id: typeof t.block_id === "string" ? t.block_id : undefined,
            line: typeof t.line === "number" ? Math.max(1, Math.floor(t.line)) : undefined,
          };
        }
      }
      const links: DiagramLink[] | undefined = Array.isArray(d.links)
        ? d.links
            .filter((l): l is Record<string, unknown> => Boolean(l && typeof l === "object"))
            .map((l) => ({
              label: typeof l.label === "string" ? l.label : String(l.file_path ?? "Jump"),
              file_path: normalizeLogicalPath(typeof l.file_path === "string" ? l.file_path : ""),
              block_id: typeof l.block_id === "string" ? l.block_id : undefined,
              line: typeof l.line === "number" ? Math.max(1, Math.floor(l.line)) : 1,
            }))
        : undefined;

      return {
        id: typeof d.id === "string" && d.id ? d.id : `diag_${idx}`,
        title: typeof d.title === "string" && d.title ? d.title : `Diagram ${idx + 1}`,
        subtitle: typeof d.subtitle === "string" ? d.subtitle : undefined,
        file_path: typeof d.file_path === "string" ? normalizeLogicalPath(d.file_path) : undefined,
        tour_id: typeof d.tour_id === "string" ? d.tour_id : undefined,
        content: typeof d.content === "string" ? d.content : "",
        node_links: nodeLinks && Object.keys(nodeLinks).length > 0 ? nodeLinks : undefined,
        links: links && links.length > 0 ? links : undefined,
      };
    })
    .filter((d) => d.content.trim().length > 0);

  const mapId =
    typeof obj.map_id === "string" && obj.map_id.trim()
      ? obj.map_id.trim()
      : `map-${fnv1aHash(title + "::" + files.map((f) => f.path).sort().join("|"))}`;

  return {
    version: typeof obj.version === "string" && obj.version ? obj.version : "1.0",
    map_id: mapId,
    title,
    subtitle,
    files,
    tours,
    diagrams,
  };
}

export function parseBootstrapPayload(raw: unknown): BootstrapData | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const files = new Map<string, string>();
  let manifest: CodeMapManifest;
  let meta: BootstrapMeta = {};

  if (obj.manifest && typeof obj.manifest === "object") {
    manifest = normalizeBundle(obj.manifest);
    if (obj.files && typeof obj.files === "object") {
      for (const [k, v] of Object.entries(obj.files as Record<string, unknown>)) {
        if (typeof v === "string") {
          files.set(normalizeLogicalPath(k), v.replace(/\r\n?/g, "\n"));
        }
      }
    }
    if (obj.meta && typeof obj.meta === "object") {
      const m = obj.meta as Record<string, unknown>;
      meta = {
        default_export_dir:
          typeof m.default_export_dir === "string" ? m.default_export_dir : undefined,
      };
    }
  } else {
    manifest = normalizeBundle(raw);
  }

  for (const f of manifest.files) {
    if (f.content !== undefined && !files.has(f.path)) {
      files.set(f.path, f.content);
    }
  }

  return { manifest, files, meta };
}
