import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { build as esbuild } from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));
const version = pkg.version;

const skillDir = path.join(repoRoot, "skills", "codemap");
const outScript = path.join(skillDir, "scripts", "codemap.mjs");
const templateHtml = path.join(repoRoot, "dist", "template.html");
const outZip = path.join(repoRoot, "dist", `codemap-skill-v${version}.zip`);

// Minimal pure-Node CRC32 + ZIP writer (zero OS shell dependency)
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[i] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function createZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name.replace(/\\/g, "/"), "utf8");
    const raw = Buffer.isBuffer(data) ? data : Buffer.from(data);
    const compressed = zlib.deflateRawSync(raw, { level: 9 });
    const crc = crc32(raw);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

fs.mkdirSync(path.dirname(outScript), { recursive: true });

await esbuild({
  entryPoints: [path.join(repoRoot, "bin", "codemap.mjs")],
  outfile: outScript,
  bundle: true,
  minify: true,
  platform: "node",
  format: "esm",
  target: "node20",
  define: {
    "process.env.CODEMAP_BUNDLED_VERSION": JSON.stringify(version),
  },
});

const scriptKib = (fs.statSync(outScript).size / 1024).toFixed(1);
console.log(`[codemap] Bundled standalone skill CLI -> skills/codemap/scripts/codemap.mjs (${scriptKib} KiB)`);

if (fs.existsSync(templateHtml)) {
  const zipEntries = [
    { name: "codemap/SKILL.md", data: fs.readFileSync(path.join(skillDir, "SKILL.md")) },
    {
      name: "codemap/references/schema.md",
      data: fs.readFileSync(path.join(skillDir, "references", "schema.md")),
    },
    {
      name: "codemap/references/uml_rubric.md",
      data: fs.readFileSync(path.join(skillDir, "references", "uml_rubric.md")),
    },
    { name: "codemap/scripts/codemap.mjs", data: fs.readFileSync(outScript) },
    { name: "codemap/scripts/template.html", data: fs.readFileSync(templateHtml) },
  ];
  const zipBuf = createZipBuffer(zipEntries);
  fs.writeFileSync(outZip, zipBuf);
  const zipKib = (zipBuf.length / 1024).toFixed(1);
  console.log(`[codemap] Packaged offline skill zip -> dist/codemap-skill-v${version}.zip (${zipKib} KiB)`);
}
