import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { buildCodeMapHtml, jsonForScriptTag, parseMapOverrides } from "../cli/build.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const exampleRoot = path.join(repoRoot, "examples", "mini-pipeline");
const exampleJson = path.join(exampleRoot, "mini_pipeline.codemap.json");

function makeTmpDir(prefix = "codemap-test-") {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test("jsonForScriptTag safely escapes closing tags and line separators", () => {
  const escaped = jsonForScriptTag({ code: "</script>\u2028\u2029" });
  assert.ok(!escaped.includes("</script>"));
  assert.ok(escaped.includes("<\\/script>"));
  assert.ok(escaped.includes("\\u2028"));
  assert.ok(escaped.includes("\\u2029"));
});

test("parseMapOverrides parses repeatable LOGICAL=LOCAL mappings", () => {
  const map = parseMapOverrides(["./src\\a.ts=/tmp/a.ts", "b.py=C:\\work\\b.py"]);
  assert.equal(map.get("src/a.ts"), "/tmp/a.ts");
  assert.equal(map.get("b.py"), "C:\\work\\b.py");
  assert.throws(() => parseMapOverrides(["missing-equals"]), /LOGICAL_PATH=LOCAL_FILE/);
});

test("buildCodeMapHtml builds example end-to-end into single-file offline HTML", () => {
  const tmp = makeTmpDir();
  try {
    const outHtml = path.join(tmp, "mini-pipeline.html");
    const res = buildCodeMapHtml({
      inputPath: exampleJson,
      outputPath: outHtml,
      rootDir: exampleRoot,
    });

    assert.equal(res.mapId, "mini-pipeline-review1");
    assert.equal(res.fileCount, 6);
    assert.equal(res.tourCount, 1);
    assert.equal(res.diagramCount, 2);
    assert.ok(fs.existsSync(outHtml));

    const html = fs.readFileSync(outHtml, "utf8");
    assert.ok(!html.includes("/*__CODEMAP_DATA__*/null"), "bootstrap placeholder must be replaced");
    assert.ok(html.includes("<title>mini-pipeline review1 — CodeMap</title>"));
    assert.ok(html.includes('"default_export_dir"'));
    assert.ok(html.includes("run_with_backoff"));
    assert.ok(!/<(?:script|link)\b[^>]+(?:src|href)\s*=\s*["']https?:\/\//i.test(html));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("buildCodeMapHtml rejects legacy bloat fields, parent_id nesting, and inline files[].content", () => {
  const tmp = makeTmpDir();
  try {
    const srcFile = path.join(tmp, "a.py");
    fs.writeFileSync(srcFile, "def hi():\n    return 1\n", "utf8");

    const badLegacy = path.join(tmp, "legacy.json");
    fs.writeFileSync(
      badLegacy,
      JSON.stringify({
        title: "Test",
        modules: [{ id: "m1", label: "Biz", paths: ["a.py"] }],
        files: [{ path: "a.py", blocks: [] }],
      }),
      "utf8"
    );
    assert.throws(
      () => buildCodeMapHtml({ inputPath: badLegacy, outputPath: path.join(tmp, "out.html"), rootDir: tmp }),
      /Schema validation failed/
    );

    const badInline = path.join(tmp, "inline.json");
    fs.writeFileSync(
      badInline,
      JSON.stringify({
        title: "Test",
        files: [{ path: "a.py", content: "inline not allowed", blocks: [] }],
      }),
      "utf8"
    );
    assert.throws(
      () => buildCodeMapHtml({ inputPath: badInline, outputPath: path.join(tmp, "out.html"), rootDir: tmp }),
      /Schema validation failed/
    );

    const badNested = path.join(tmp, "nested.json");
    fs.writeFileSync(
      badNested,
      JSON.stringify({
        title: "Test",
        files: [
          {
            path: "a.py",
            blocks: [
              { id: "B1", parent_id: "P1", start_line: 1, end_line: 2, title: "A", summary: "A" },
            ],
          },
        ],
      }),
      "utf8"
    );
    assert.throws(
      () => buildCodeMapHtml({ inputPath: badNested, outputPath: path.join(tmp, "out.html"), rootDir: tmp }),
      /Schema validation failed/
    );

    const badCategories = path.join(tmp, "categories.json");
    fs.writeFileSync(
      badCategories,
      JSON.stringify({
        title: "Test",
        categories: [{ id: "c1", label: "Cat", accent_color: "#2563eb" }],
        files: [{ path: "a.py", blocks: [] }],
      }),
      "utf8"
    );
    assert.throws(
      () => buildCodeMapHtml({ inputPath: badCategories, outputPath: path.join(tmp, "out.html"), rootDir: tmp }),
      /Schema validation failed/
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("buildCodeMapHtml catches out-of-range lines, overlapping blocks, and unsafe diagrams", () => {
  const tmp = makeTmpDir();
  try {
    fs.writeFileSync(path.join(tmp, "a.js"), "line1\nline2\nline3\nline4\n", "utf8");

    const badLines = path.join(tmp, "bad-lines.json");
    fs.writeFileSync(
      badLines,
      JSON.stringify({
        title: "Test",
        files: [
          {
            path: "a.js",
            blocks: [
              { id: "B1", start_line: 1, end_line: 3, title: "A", summary: "A" },
              { id: "B2", start_line: 3, end_line: 99, title: "B", summary: "B" },
            ],
          },
        ],
        diagrams: [
          {
            id: "D1",
            title: "XSS",
            content: "flowchart TD\n A[\"<script>alert(1)</script>\"]",
          },
        ],
      }),
      "utf8"
    );

    assert.throws(
      () => buildCodeMapHtml({ inputPath: badLines, outputPath: path.join(tmp, "out.html"), rootDir: tmp }),
      (err) => {
        const msg = String(err);
        return (
          msg.includes("exceeds file line count") &&
          msg.includes("overlapping blocks") &&
          msg.includes("disallowed script")
        );
      }
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("buildCodeMapHtml validates per-file groups and rejects unknown block_ids", () => {
  const tmp = makeTmpDir();
  try {
    fs.writeFileSync(path.join(tmp, "g.go"), "package g\nfunc a(){}\nfunc b(){}\nfunc c(){}\n", "utf8");

    const okJson = path.join(tmp, "ok-groups.json");
    fs.writeFileSync(
      okJson,
      JSON.stringify({
        title: "Group Test",
        files: [
          {
            path: "g.go",
            blocks: [
              { id: "B1", start_line: 1, end_line: 2, title: "A", summary: "A" },
              { id: "B2", start_line: 3, end_line: 4, title: "B", summary: "B" },
            ],
            groups: [
              { id: "grp-init", label: "初始化", block_ids: ["B1", "B2"] },
              { id: "grp-run", label: "执行", block_ids: ["B2"] },
            ],
          },
        ],
      }),
      "utf8"
    );
    const outHtml = path.join(tmp, "ok-groups.html");
    const res = buildCodeMapHtml({ inputPath: okJson, outputPath: outHtml, rootDir: tmp });
    assert.equal(res.blockCount, 2);
    const html = fs.readFileSync(outHtml, "utf8");
    assert.ok(html.includes('"grp-init"'));
    assert.ok(html.includes('"初始化"'));

    const badJson = path.join(tmp, "bad-groups.json");
    fs.writeFileSync(
      badJson,
      JSON.stringify({
        title: "Bad Group Test",
        files: [
          {
            path: "g.go",
            blocks: [{ id: "B1", start_line: 1, end_line: 2, title: "A", summary: "A" }],
            groups: [
              { id: "g1", label: "组1", block_ids: ["NO_SUCH_BLOCK"] },
              { id: "g1", label: "重复", block_ids: ["B1"] },
            ],
          },
        ],
      }),
      "utf8"
    );
    assert.throws(
      () => buildCodeMapHtml({ inputPath: badJson, outputPath: path.join(tmp, "bad.html"), rootDir: tmp }),
      (err) => {
        const msg = String(err);
        return msg.includes('unknown block_id "NO_SUCH_BLOCK"') && msg.includes('duplicate group id "g1"');
      }
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("bundled skills/codemap/scripts/codemap.mjs runs standalone", () => {
  const bundledCli = path.join(repoRoot, "skills", "codemap", "scripts", "codemap.mjs");
  assert.ok(fs.existsSync(bundledCli), "bundled skill CLI must exist (run npm run build)");
  const ver = spawnSync(process.execPath, [bundledCli, "--version"], { encoding: "utf8" });
  assert.equal(ver.status, 0, ver.stderr);
  assert.match(ver.stdout, /^codemap 0\.1\.0/);

  const tmp = makeTmpDir();
  try {
    const outHtml = path.join(tmp, "standalone.html");
    const res = spawnSync(
      process.execPath,
      [bundledCli, "build", exampleJson, "--root", exampleRoot, "-o", outHtml],
      { encoding: "utf8" }
    );
    assert.equal(res.status, 0, res.stderr);
    assert.ok(fs.existsSync(outHtml));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("CLI bin/codemap.mjs builds HTML and handles --export-dir", () => {
  const tmp = makeTmpDir();
  try {
    const outHtml = path.join(tmp, "review.html");
    const customExportDir = path.join(tmp, "exports");
    const res = spawnSync(
      process.execPath,
      [
        path.join(repoRoot, "bin", "codemap.mjs"),
        "build",
        exampleJson,
        "--root",
        exampleRoot,
        "--export-dir",
        customExportDir,
        "-o",
        outHtml,
      ],
      { encoding: "utf8" }
    );
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /BUILT "mini-pipeline-review1"/);
    assert.ok(fs.existsSync(outHtml));
    const html = fs.readFileSync(outHtml, "utf8");
    assert.ok(html.includes(JSON.stringify(customExportDir)));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
