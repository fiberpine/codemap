# CodeMap Schema Reference

Write `map.codemap.json` using these exact keys (`strict` — unrecognized keys fail validation).
Never include `files[].content`; `codemap build` reads source files from disk automatically.

## Root Object
- `version?`: `"1.0"` (optional, defaults to `"1.0"`)
- `map_id?`: optional slug (`[a-zA-Z0-9._-]+`, e.g. `"aegis-gate-review1"`; auto-derived from `title` + paths if omitted)
- `title`: concise `<repo> review<N>` label (required, e.g. `"aegis-gate review1"`, `"aegis-gate review2"`)
- `subtitle?`: optional 1-line note describing the focus of this review
- `files[]` (required, non-empty): source files included in this review
- `tours[]?`: optional step-by-step walkthroughs across related blocks/files
- `diagrams[]?`: optional lightweight Mermaid diagrams scoped to the analyzed code

## `files[]` Entry
- `path`: repo-relative POSIX path (required, e.g. `"src/pipeline/executor.py"`)
- `source_path?`: optional build-time local path (stripped automatically by `codemap build`)
- `summary?`: optional 1-line file summary
- `language?`: optional highlight language (auto-detected from file extension if omitted)
- `blocks[]` (required): flat non-overlapping code blocks (gaps allowed)
- `groups[]?`: optional per-file business groups `{ id, label, block_ids[] }` for 1-click highlight filtering within that file (`label` should be a short 2–6 char phrase; put longer group explanations in your chat response, not in HTML; a block may belong to multiple groups)

## `blocks[]` Entry
- `id`: unique within file (`[a-zA-Z0-9._-]+`, e.g. `B01`, `E01`)
- `start_line`, `end_line`: 1-indexed inclusive line numbers from the source files you read
- `title`: concise label saying what this block does
- `summary`: plain explanation of what this block does (supports `**bold**` and `` `code` ``)
- `details?`: optional `string[]` bullets for key mechanics, state changes, or edge cases
- `default_collapsed?`: optional boolean (collapsed blocks keep head + tail lines with an expand bar)
- `refs[]?`: `{ label, file_path, block_id?, line }` clickable jumps to related blocks

*(Colors are assigned automatically: when `files[].groups[]` is present, blocks in the same group share one auto-assigned rainbow color; otherwise each block gets a distinct rainbow color in top-to-bottom order — do not specify colors manually.)*

## `tours[]` Entry (Optional)
- `id`: unique tour ID (`[a-zA-Z0-9._-]+`)
- `label`: short label shown in the top bar
- `title?`, `description?`, `color?` (`#RGB` / `#RRGGBB`)
- `steps[]` (non-empty): `{ file_path, block_id?, line, note }`

## `diagrams[]` Entry (Optional)
- `id`: unique diagram ID (`[a-zA-Z0-9._-]+`)
- `title`: diagram title
- `subtitle?`: optional short note
- `file_path?`: optional file path to show a quick-jump button on the diagram card
- `tour_id?`: optional linked tour ID to launch directly from the diagram card
- `content`: Mermaid diagram source (no `<script>`, `javascript:`, or inline `on*=` handlers)
- `node_links?`: `{ NodeId: { file_path, block_id?, line? } }` binds clickable diagram nodes to code
- `links[]?`: `{ label, file_path, block_id?, line }` optional collapsible quick-jump links below the diagram

## Offline Review Comment Format (`codemap-review-*.json`)
```json
[
  "src/pipeline/executor.py:L27-L54: 这里的异常捕获为什么吞掉了具体错误类型？",
  "src/utils/retry.py:L15-L22: 退避上限 5 秒能改成可配置吗？"
]
```
