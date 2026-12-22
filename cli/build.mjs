import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_TEMPLATE_PATH = path.resolve(__dirname, "../dist/template.html");
const DATA_PLACEHOLDER = "/*__CODEMAP_DATA__*/null";
const RELEASE_REPO = "fiberpine/codemap";

/**
 * Locate the compiled offline HTML template (next to script, repo dist/, or ~/.cache/codemap/).
 * When running from a standalone installed skill (e.g. `npx skills add`), downloads and caches
 * the matching GitHub Release `template.html` once automatically.
 */
export async function ensureTemplateFile({ version, scriptDir = __dirname, templatePath } = {}) {
  if (templatePath) {
    const resolved = path.resolve(templatePath);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      throw new Error(`HTML template not found: ${resolved}`);
    }
    return resolved;
  }

  const ver = version || "0.1.0";
  const cachePath = path.join(os.homedir(), ".cache", "codemap", `template-v${ver}.html`);
  const candidates = [
    path.join(scriptDir, "template.html"),
    path.resolve(scriptDir, "../dist/template.html"),
    path.resolve(scriptDir, "../../../dist/template.html"),
    cachePath,
  ];

  for (const cand of candidates) {
    if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
      return cand;
    }
  }

  const downloadUrl =
    process.env.CODEMAP_TEMPLATE_URL ||
    `https://github.com/${RELEASE_REPO}/releases/download/v${ver}/template.html`;
  process.stderr.write(`[codemap] Downloading offline template v${ver} (cached once)...\n`);

  let res;
  try {
    res = await fetch(downloadUrl, {
      redirect: "follow",
      headers: { "User-Agent": `codemap/${ver}` },
    });
  } catch (err) {
    throw new Error(
      `Failed to download template from ${downloadUrl}: ${err instanceof Error ? err.message : String(err)}\nHint: download the offline skill zip from https://github.com/${RELEASE_REPO}/releases`
    );
  }
  if (!res.ok) {
    throw new Error(
      `Failed to download template (HTTP ${res.status}) from ${downloadUrl}\nHint: download the offline skill zip from https://github.com/${RELEASE_REPO}/releases or pass --template <file>`
    );
  }

  const html = await res.text();
  if (!html.includes(DATA_PLACEHOLDER)) {
    throw new Error(`Downloaded template from ${downloadUrl} is invalid (missing data placeholder)`);
  }

  fs.mkdirSync(path.dirname(cachePath), { recursive: true });
  const tmpPath = `${cachePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, html, "utf8");
  fs.renameSync(tmpPath, cachePath);
  return cachePath;
}

const HEX_COLOR_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const ID_RE = /^[a-zA-Z0-9._-]+$/;
const UNSAFE_DIAGRAM_RE = /<\s*script\b|javascript\s*:|\bon[a-z]{2,20}\s*=/i;

const EXT_TO_LANG = {
  py: "python",
  ts: "typescript",
  tsx: "tsx",
  js: "javascript",
  jsx: "jsx",
  mjs: "javascript",
  cjs: "javascript",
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
  bash: "bash",
  zsh: "bash",
  ps1: "powershell",
  sql: "sql",
  yaml: "yaml",
  yml: "yaml",
  json: "json",
  css: "css",
  scss: "scss",
  html: "html",
  xml: "xml",
  md: "markdown",
  rb: "ruby",
  php: "php",
  swift: "swift",
};

const BlockRefSchema = z
  .object({
    label: z.string().min(1),
    file_path: z.string().min(1),
    block_id: z.string().min(1).optional(),
    line: z.number().int().min(1),
  })
  .strict();

const BlockSchema = z
  .object({
    id: z.string().min(1).regex(ID_RE, "invalid block id"),
    start_line: z.number().int().min(1),
    end_line: z.number().int().min(1),
    title: z.string().min(1),
    summary: z.string(),
    details: z.array(z.string().min(1)).optional(),
    default_collapsed: z.boolean().optional(),
    refs: z.array(BlockRefSchema).optional(),
  })
  .strict();

const FileGroupSchema = z
  .object({
    id: z.string().min(1).regex(ID_RE, "invalid group id"),
    label: z.string().min(1).max(32),
    block_ids: z.array(z.string().min(1)).min(1),
  })
  .strict();

const FileSchema = z
  .object({
    path: z.string().min(1),
    source_path: z.string().min(1).optional(),
    summary: z.string().optional(),
    language: z.string().min(1).optional(),
    blocks: z.array(BlockSchema),
    groups: z.array(FileGroupSchema).optional(),
  })
  .strict();

const TourStepSchema = z
  .object({
    file_path: z.string().min(1),
    block_id: z.string().min(1).optional(),
    line: z.number().int().min(1),
    note: z.string(),
  })
  .strict();

const TourSchema = z
  .object({
    id: z.string().min(1).regex(ID_RE, "invalid tour id"),
    label: z.string().min(1),
    title: z.string().optional(),
    description: z.string().optional(),
    color: z.string().regex(HEX_COLOR_RE).optional(),
    steps: z.array(TourStepSchema).min(1),
  })
  .strict();

const JumpTargetSchema = z
  .object({
    file_path: z.string().min(1),
    block_id: z.string().min(1).optional(),
    line: z.number().int().min(1).optional(),
  })
  .strict();

const DiagramLinkSchema = z
  .object({
    label: z.string().min(1),
    file_path: z.string().min(1),
    block_id: z.string().min(1).optional(),
    line: z.number().int().min(1),
  })
  .strict();

const DiagramSchema = z
  .object({
    id: z.string().min(1).regex(ID_RE, "invalid diagram id"),
    title: z.string().min(1),
    subtitle: z.string().optional(),
    file_path: z.string().min(1).optional(),
    tour_id: z.string().min(1).optional(),
    content: z.string().min(1),
    node_links: z.record(z.string(), JumpTargetSchema).optional(),
    links: z.array(DiagramLinkSchema).optional(),
  })
  .strict();

const CodeMapSchema = z
  .object({
    version: z.string().min(1).default("1.0"),
    map_id: z.string().min(1).regex(ID_RE, "invalid map_id").optional(),
    title: z.string().min(1),
    subtitle: z.string().optional(),
    files: z.array(FileSchema).min(1),
    tours: z.array(TourSchema).optional(),
    diagrams: z.array(DiagramSchema).optional(),
  })
  .strict();

export function normalizeLogicalPath(p) {
  return String(p).replace(/\\/g, "/").replace(/^\.\/+/, "").replace(/^\/+/, "");
}

function guessLanguage(filePath) {
  const dot = filePath.lastIndexOf(".");
  if (dot < 0) return undefined;
  return EXT_TO_LANG[filePath.slice(dot + 1).toLowerCase()];
}

function deriveMapId(title, filePaths) {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  const hash = crypto
    .createHash("sha256")
    .update(`${title}|${[...filePaths].sort().join("|")}`)
    .digest("hex")
    .slice(0, 8);
  return slug ? `${slug}-${hash}` : `map-${hash}`;
}

export function jsonForScriptTag(obj) {
  return JSON.stringify(obj)
    .replace(/<\//g, "<\\/")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function resolveSourceFile(fileObj, { jsonDir, rootDir, cwd, overrideMap }) {
  const logical = normalizeLogicalPath(fileObj.path);
  const candidates = [];

  if (overrideMap.has(logical)) {
    candidates.push(path.resolve(overrideMap.get(logical)));
  }
  if (fileObj.source_path) {
    const sp = fileObj.source_path;
    candidates.push(path.isAbsolute(sp) ? sp : path.resolve(jsonDir, sp));
  }
  if (rootDir) {
    candidates.push(path.resolve(rootDir, logical));
  }
  if (cwd) {
    candidates.push(path.resolve(cwd, logical));
  }
  candidates.push(path.resolve(jsonDir, logical));

  for (const cand of candidates) {
    if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
      return fs.readFileSync(cand, "utf8").replace(/\r\n?/g, "\n");
    }
  }
  throw new Error(
    `Source file not found for "${logical}". Checked:\n${candidates.map((c) => `  - ${c}`).join("\n")}\nHint: pass --root <repo_root> or --map ${logical}=<local_file>`
  );
}

function checkNoOverlap(blocks, label, errors) {
  const sorted = [...blocks].sort((a, b) => a.start_line - b.start_line || a.end_line - b.end_line);
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    if (curr.start_line <= prev.end_line) {
      errors.push(
        `${label}: overlapping blocks ${prev.id} (L${prev.start_line}-L${prev.end_line}) and ${curr.id} (L${curr.start_line}-L${curr.end_line})`
      );
    }
  }
}

export function parseMapOverrides(items = []) {
  const map = new Map();
  for (const item of items) {
    const eq = item.indexOf("=");
    if (eq <= 0) {
      throw new Error(`--map must be LOGICAL_PATH=LOCAL_FILE, got: ${item}`);
    }
    const logical = normalizeLogicalPath(item.slice(0, eq).trim());
    const localPath = item.slice(eq + 1).trim();
    if (!logical || !localPath) {
      throw new Error(`Invalid --map entry: ${item}`);
    }
    map.set(logical, localPath);
  }
  return map;
}

/**
 * Validate map.codemap.json, load referenced source files, and emit a single-file offline HTML.
 */
export function buildCodeMapHtml({
  inputPath,
  outputPath,
  rootDir,
  exportDir,
  overrideMap = new Map(),
  templatePath = DEFAULT_TEMPLATE_PATH,
  cwd = process.cwd(),
}) {
  const resolvedInput = path.resolve(inputPath);
  if (!fs.existsSync(resolvedInput) || !fs.statSync(resolvedInput).isFile()) {
    throw new Error(`Input JSON not found: ${resolvedInput}`);
  }

  const resolvedTemplate = path.resolve(templatePath);
  if (!fs.existsSync(resolvedTemplate) || !fs.statSync(resolvedTemplate).isFile()) {
    throw new Error(
      `HTML template not found: ${resolvedTemplate}. Run \`npm run build\` in the codemap package first.`
    );
  }

  let rawJson;
  try {
    rawJson = JSON.parse(fs.readFileSync(resolvedInput, "utf8"));
  } catch (err) {
    throw new Error(`Invalid JSON in ${resolvedInput}: ${err instanceof Error ? err.message : String(err)}`);
  }

  const parsed = CodeMapSchema.safeParse(rawJson);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((iss) => `  - ${iss.path.join(".") || "<root>"}: ${iss.message}`)
      .join("\n");
    throw new Error(`Schema validation failed:\n${details}`);
  }

  const data = parsed.data;

  const jsonDir = path.dirname(resolvedInput);
  const resolvedRoot = rootDir ? path.resolve(rootDir) : undefined;
  const resolvedOut = path.resolve(outputPath ?? path.join(jsonDir, "map.html"));
  const resolvedExportDir = exportDir ? path.resolve(exportDir) : path.dirname(resolvedOut);

  const errors = [];
  const filesContent = {};
  const blocksByFile = new Map();
  const normalizedFiles = [];

  for (const f of data.files) {
    const logical = normalizeLogicalPath(f.path);
    if (blocksByFile.has(logical)) {
      errors.push(`Duplicate file path: "${logical}"`);
      continue;
    }

    const text = resolveSourceFile(f, {
      jsonDir,
      rootDir: resolvedRoot,
      cwd,
      overrideMap,
    });
    const lineCount = Math.max(1, text.split("\n").length);
    filesContent[logical] = text;

    const blockMap = new Map();
    const normBlocks = [];
    for (const b of f.blocks) {
      if (blockMap.has(b.id)) {
        errors.push(`${logical}: duplicate block id "${b.id}"`);
        continue;
      }
      if (b.end_line < b.start_line) {
        errors.push(`${logical}/${b.id}: end_line (${b.end_line}) < start_line (${b.start_line})`);
      }
      if (b.end_line > lineCount) {
        errors.push(`${logical}/${b.id}: end_line (${b.end_line}) exceeds file line count (${lineCount})`);
      }

      const normalizedBlock = {
        id: b.id,
        start_line: b.start_line,
        end_line: b.end_line,
        title: b.title,
        summary: b.summary,
        ...(b.details && b.details.length > 0 ? { details: b.details } : {}),
        ...(b.default_collapsed ? { default_collapsed: true } : {}),
        ...(b.refs && b.refs.length > 0
          ? {
              refs: b.refs.map((r) => ({
                label: r.label,
                file_path: normalizeLogicalPath(r.file_path),
                ...(r.block_id ? { block_id: r.block_id } : {}),
                line: r.line,
              })),
            }
          : {}),
      };
      blockMap.set(b.id, normalizedBlock);
      normBlocks.push(normalizedBlock);
    }

    // Flat non-overlapping blocks keep source code lines 100% continuous
    checkNoOverlap(normBlocks, logical, errors);

    // Validate optional per-file business groups (each block_id must exist in this file)
    const groupIds = new Set();
    const normGroups = [];
    for (const g of f.groups ?? []) {
      if (groupIds.has(g.id)) {
        errors.push(`${logical}: duplicate group id "${g.id}"`);
        continue;
      }
      groupIds.add(g.id);
      const uniqueBlockIds = [];
      const seenBlockIds = new Set();
      for (const bid of g.block_ids) {
        if (!blockMap.has(bid)) {
          errors.push(`${logical}/group "${g.id}": unknown block_id "${bid}"`);
          continue;
        }
        if (!seenBlockIds.has(bid)) {
          seenBlockIds.add(bid);
          uniqueBlockIds.push(bid);
        }
      }
      if (uniqueBlockIds.length > 0) {
        normGroups.push({
          id: g.id,
          label: g.label.trim(),
          block_ids: uniqueBlockIds,
        });
      }
    }

    blocksByFile.set(logical, blockMap);
    normalizedFiles.push({
      path: logical,
      ...(f.summary ? { summary: f.summary } : {}),
      language: f.language ?? guessLanguage(logical),
      line_count: lineCount,
      blocks: normBlocks.sort((a, b) => a.start_line - b.start_line || b.end_line - a.end_line),
      ...(normGroups.length > 0 ? { groups: normGroups } : {}),
    });
  }

  // Validate block refs
  for (const f of normalizedFiles) {
    for (const b of f.blocks) {
      for (const r of b.refs ?? []) {
        const targetBlocks = blocksByFile.get(r.file_path);
        if (!targetBlocks) {
          errors.push(`${f.path}/${b.id}: ref target file "${r.file_path}" is not in files[]`);
        } else if (r.block_id && !targetBlocks.has(r.block_id)) {
          errors.push(`${f.path}/${b.id}: ref target block "${r.block_id}" not found in "${r.file_path}"`);
        }
      }
    }
  }

  // Validate tours
  const tourIds = new Set();
  const normalizedTours = [];
  for (const t of data.tours ?? []) {
    if (tourIds.has(t.id)) {
      errors.push(`Duplicate tour id "${t.id}"`);
      continue;
    }
    tourIds.add(t.id);
    const steps = t.steps.map((s) => {
      const fp = normalizeLogicalPath(s.file_path);
      const targetBlocks = blocksByFile.get(fp);
      if (!targetBlocks) {
        errors.push(`tour "${t.id}": step file "${fp}" is not in files[]`);
      } else if (s.block_id && !targetBlocks.has(s.block_id)) {
        errors.push(`tour "${t.id}": step block "${s.block_id}" not found in "${fp}"`);
      }
      return {
        file_path: fp,
        ...(s.block_id ? { block_id: s.block_id } : {}),
        line: s.line,
        note: s.note,
      };
    });
    normalizedTours.push({
      id: t.id,
      label: t.label,
      ...(t.title ? { title: t.title } : {}),
      ...(t.description ? { description: t.description } : {}),
      ...(t.color ? { color: t.color } : {}),
      steps,
    });
  }

  // Validate diagrams
  const diagramIds = new Set();
  const normalizedDiagrams = [];
  for (const d of data.diagrams ?? []) {
    if (diagramIds.has(d.id)) {
      errors.push(`Duplicate diagram id "${d.id}"`);
      continue;
    }
    diagramIds.add(d.id);
    if (UNSAFE_DIAGRAM_RE.test(d.content)) {
      errors.push(`diagram "${d.id}": disallowed script/event handler content`);
    }
    const fp = d.file_path ? normalizeLogicalPath(d.file_path) : undefined;
    if (fp && !blocksByFile.has(fp)) {
      errors.push(`diagram "${d.id}": file_path "${fp}" is not in files[]`);
    }
    if (d.tour_id && !tourIds.has(d.tour_id)) {
      errors.push(`diagram "${d.id}": tour_id "${d.tour_id}" is not in tours[]`);
    }

    let nodeLinks;
    if (d.node_links) {
      nodeLinks = {};
      for (const [nodeId, target] of Object.entries(d.node_links)) {
        const tfp = normalizeLogicalPath(target.file_path);
        const targetBlocks = blocksByFile.get(tfp);
        if (!targetBlocks) {
          errors.push(`diagram "${d.id}": node_links.${nodeId} file "${tfp}" is not in files[]`);
        } else if (target.block_id && !targetBlocks.has(target.block_id)) {
          errors.push(`diagram "${d.id}": node_links.${nodeId} block "${target.block_id}" not found in "${tfp}"`);
        }
        nodeLinks[nodeId] = {
          file_path: tfp,
          ...(target.block_id ? { block_id: target.block_id } : {}),
          ...(target.line ? { line: target.line } : {}),
        };
      }
    }

    const links = d.links?.map((l) => {
      const lfp = normalizeLogicalPath(l.file_path);
      const targetBlocks = blocksByFile.get(lfp);
      if (!targetBlocks) {
        errors.push(`diagram "${d.id}": link file "${lfp}" is not in files[]`);
      } else if (l.block_id && !targetBlocks.has(l.block_id)) {
        errors.push(`diagram "${d.id}": link block "${l.block_id}" not found in "${lfp}"`);
      }
      return {
        label: l.label,
        file_path: lfp,
        ...(l.block_id ? { block_id: l.block_id } : {}),
        line: l.line,
      };
    });

    normalizedDiagrams.push({
      id: d.id,
      title: d.title,
      ...(d.subtitle ? { subtitle: d.subtitle } : {}),
      ...(fp ? { file_path: fp } : {}),
      ...(d.tour_id ? { tour_id: d.tour_id } : {}),
      content: d.content,
      ...(nodeLinks && Object.keys(nodeLinks).length > 0 ? { node_links: nodeLinks } : {}),
      ...(links && links.length > 0 ? { links } : {}),
    });
  }

  if (errors.length > 0) {
    throw new Error(`Validation failed:\n${errors.map((e) => `  - ${e}`).join("\n")}`);
  }

  const mapId = data.map_id ?? deriveMapId(data.title, normalizedFiles.map((f) => f.path));
  const manifest = {
    version: data.version,
    map_id: mapId,
    title: data.title,
    ...(data.subtitle ? { subtitle: data.subtitle } : {}),
    files: normalizedFiles,
    tours: normalizedTours,
    diagrams: normalizedDiagrams,
  };

  const templateHtml = fs.readFileSync(resolvedTemplate, "utf8");
  if (!templateHtml.includes(DATA_PLACEHOLDER)) {
    throw new Error(`Template ${resolvedTemplate} is missing ${DATA_PLACEHOLDER} placeholder`);
  }

  const payload = {
    manifest,
    files: filesContent,
    meta: {
      default_export_dir: resolvedExportDir,
    },
  };
  const safeTitle = data.title.replace(/[<>&]/g, (ch) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" }[ch]));
  const finalHtml = templateHtml
    .replace("<title>CodeMap</title>", `<title>${safeTitle} — CodeMap</title>`)
    .replace(DATA_PLACEHOLDER, () => jsonForScriptTag(payload));

  fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
  fs.writeFileSync(resolvedOut, finalHtml, "utf8");

  const blockCount = normalizedFiles.reduce((sum, f) => sum + f.blocks.length, 0);
  return {
    mapId,
    outputPath: resolvedOut,
    fileCount: normalizedFiles.length,
    blockCount,
    tourCount: normalizedTours.length,
    diagramCount: normalizedDiagrams.length,
    bytes: Buffer.byteLength(finalHtml, "utf8"),
  };
}
