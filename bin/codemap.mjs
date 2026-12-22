#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { buildCodeMapHtml, ensureTemplateFile, parseMapOverrides } from "../cli/build.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function resolveVersion() {
  if (process.env.CODEMAP_BUNDLED_VERSION) {
    return process.env.CODEMAP_BUNDLED_VERSION;
  }
  try {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../package.json"), "utf8"));
    return pkg.version || "0.1.0";
  } catch {
    return "0.1.0";
  }
}

const VERSION = resolveVersion();

const HELP = `CodeMap v${VERSION} — Block-level code review renderer

Usage:
  codemap build <map.json> [options]

Options:
  -o, --out <file>           Output offline HTML path (default: <map_dir>/map.html)
  --root <dir>               Source repository root for resolving files[].path
  --map <LOGICAL=LOCAL>      Override a logical file path (repeatable)
  --export-dir <dir>         Default comment export folder hint in HTML UI (default: output dir)
  --template <file>          Explicit offline HTML template path (optional)
  -v, --version              Print version
  -h, --help                 Show this help
`;

async function main(argv) {
  if (argv.length === 0 || argv[0] === "-h" || argv[0] === "--help") {
    console.log(HELP);
    return 0;
  }
  if (argv[0] === "-v" || argv[0] === "--version") {
    console.log(`codemap ${VERSION}`);
    return 0;
  }

  const command = argv[0];
  if (command !== "build") {
    console.error(`ERROR: Unknown command "${command}". Expected "build".\n\n${HELP}`);
    return 1;
  }

  let parsed;
  try {
    parsed = parseArgs({
      args: argv.slice(1),
      allowPositionals: true,
      options: {
        out: { type: "string", short: "o" },
        root: { type: "string" },
        map: { type: "string", multiple: true },
        "export-dir": { type: "string" },
        template: { type: "string" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch (err) {
    console.error(`ERROR: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }

  if (parsed.values.help) {
    console.log(HELP);
    return 0;
  }

  const inputPath = parsed.positionals[0];
  if (!inputPath) {
    console.error("ERROR: Missing <map.json> argument.\nUsage: codemap build <map.json> -o <out.html>");
    return 1;
  }

  try {
    const overrideMap = parseMapOverrides(parsed.values.map ?? []);
    const templatePath = await ensureTemplateFile({
      version: VERSION,
      scriptDir: __dirname,
      templatePath: parsed.values.template,
    });
    const res = buildCodeMapHtml({
      inputPath,
      outputPath: parsed.values.out,
      rootDir: parsed.values.root,
      exportDir: parsed.values["export-dir"],
      overrideMap,
      templatePath,
    });
    const kib = (res.bytes / 1024).toFixed(1);
    console.log(
      `BUILT "${res.mapId}" (${res.fileCount} file(s), ${res.blockCount} block(s), ${res.tourCount} tour(s), ${res.diagramCount} diagram(s), ${kib} KiB) -> ${res.outputPath}`
    );
    return 0;
  } catch (err) {
    console.error(`ERROR: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
}

process.exitCode = await main(process.argv.slice(2));
