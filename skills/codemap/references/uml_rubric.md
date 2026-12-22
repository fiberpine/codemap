# CodeMap — Lightweight Diagram Guide

Diagrams are **optional** and strictly scoped to the **specific files or feature implementation currently being reviewed**. Do NOT draw whole-repo panoramas, directory trees, or business module classifications.

## When to Add a Diagram
- Tracing a non-trivial call chain or state transition across 2–6 files in the review scope (`sequenceDiagram` or `flowchart LR`).
- Showing the internal stages of a complex file or long function (`flowchart TD`) mapped directly to its `blocks[]` (`B01` → `B04`).
- If a single small file is already clear from its code blocks alone, omit `diagrams[]` completely.

## Authoring Rules
- **Concrete labels**: Pair real file/function names with short plain wording (e.g. `E01a["execute()<br/>逐批执行任务"]`).
- **Clickable nodes**: Bind `node_links` so single-clicking selects a node and double-clicking jumps straight to the corresponding `file_path` / `block_id` / `line`.
- **Grounded edges**: Every arrow must match real calls/data flow you actually read in the source files.
- **No unsafe HTML**: Never embed `<script>`, `javascript:`, inline `on*=` attributes, or Mermaid `click ... href` handlers; use `node_links`.
- **Clean colors**: Use subtle light-pastel `classDef` styles with dark ink when grouping nodes (e.g. blue `#eff6ff/#2563eb/#1e3a8a`, emerald `#f0fdf4/#16a34a/#14532d`, amber `#fffbeb/#d97706/#78350f`, violet `#f5f3ff/#7c3aed/#4c1d95`).
