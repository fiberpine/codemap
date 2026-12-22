import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";

const rootDir = path.resolve(__dirname, "..");
const outDir = path.join(rootDir, "dist");
const emptyShim = path.resolve(__dirname, "src/shims/empty.ts");

function finalizeTemplatePlugin() {
  return {
    name: "codemap-finalize-template",
    closeBundle() {
      const indexHtml = path.join(outDir, "index.html");
      const templateHtml = path.join(outDir, "template.html");
      if (fs.existsSync(indexHtml)) {
        fs.renameSync(indexHtml, templateHtml);
      }
      if (!fs.existsSync(templateHtml)) {
        throw new Error(`Missing compiled template: ${templateHtml}`);
      }
      for (const entry of fs.readdirSync(outDir)) {
        if (entry !== "template.html") {
          fs.rmSync(path.join(outDir, entry), { recursive: true, force: true });
        }
      }
      const html = fs.readFileSync(templateHtml, "utf8");
      if (!html.includes("/*__CODEMAP_DATA__*/null")) {
        throw new Error("Missing /*__CODEMAP_DATA__*/null bootstrap placeholder in dist/template.html");
      }
      if (/<(?:script|link)\b[^>]+(?:src|href)\s*=\s*["']https?:\/\//i.test(html)) {
        throw new Error("Unexpected external HTTP(S) asset in dist/template.html");
      }
      const kib = (Buffer.byteLength(html, "utf8") / 1024).toFixed(1);
      console.log(`[codemap] Built offline template -> dist/template.html (${kib} KiB)`);
    },
  };
}

export default defineConfig({
  root: __dirname,
  base: "./",
  plugins: [
    react(),
    viteSingleFile({ removeViteModuleLoader: true }),
    finalizeTemplatePlugin(),
  ],
  resolve: {
    alias: {
      "@mermaid-js/layout-elk": emptyShim,
      cytoscape: emptyShim,
      "cytoscape-cose-bilkent": emptyShim,
      "cytoscape-fcose": emptyShim,
      katex: emptyShim,
    },
  },
  build: {
    outDir,
    emptyOutDir: true,
    sourcemap: false,
    cssCodeSplit: false,
    assetsInlineLimit: 2 * 1024 * 1024,
    chunkSizeWarningLimit: 5000,
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
});
