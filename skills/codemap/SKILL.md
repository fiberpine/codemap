---
name: codemap
description: >-
  仅在用户明确指定为某个文件、某块功能的实现、文件列表或代码片段生成或
  处理 CodeMap 时使用。以代码块为单位拆解输出 JSON，构建离线 HTML 供
  快速 Review 与批注；读取用户粘贴的 Prompt 或导出的 comment 文件后等待
  下一步指令。
---

# CodeMap

面向开发过程中**局部代码快速 Review** 的轻量渲染工具：以**代码块**为单位拆解指定文件或功能实现，渲染成单文件离线 HTML（分色代码块 + 便签 + 可选单文件分组高亮 / 轻量图解 / 导览 + 离线批注导出）。

本工具只负责**针对性呈现与批注**，不做陌生项目全景分析，不建业务分类/业务图，也不替人决定怎么改代码。

## 边界

- **显式触发**：仅在用户明确要求生成、更新或处理 CodeMap 时使用。
- **限定范围**：只覆盖用户明确指定的对象（单个文件、某块功能的实现链路、文件列表或代码片段），不擅自扩散。
- **批注只是记录**：读完用户回传的批注（粘贴的 Prompt 或导出的文件）后，先整理复述并等待用户下一步指令（解释问题或按指定条目修改），绝不擅自改代码。
- **不嵌入源码**：不在 JSON 中写 `files[].content`；不手写 HTML。

## 输出目录与命名约定

`map.codemap.json` 和 `map.html` 统一放进 `<run_dir>`，**绝不写到 `codemap` 工具自己的源码目录**：
1. 用户明确指定了路径 → 用用户指定的路径。
2. 默认优先使用**系统临时目录**，按仓库名与顺延序号分目录，避免多次生成互相覆盖：
   `<tmp>/codemap/<repo>/review1/`、`<tmp>/codemap/<repo>/review2/`、`<tmp>/codemap/<repo>/review3/`…（Windows `%TEMP%`，macOS/Linux `/tmp`；检查已有目录顺延取下一个 `review<N>`）。
3. 若无可用的临时目录 → **先询问用户**是否放到目标项目根目录下（如 `<project>/.codemap/review1/`）。
4. **`title` 命名规范**：统一使用 **`<repo> review1` / `<repo> review2` / `<repo> review3`…**（如 `aegis-gate review1`），简洁直观，与输出目录序号保持一致；本次 Review 的具体主题与分组背景写在对话回复正文或 `subtitle` 中。

## 参考文档与命令

写 JSON 和画图前，先读本 Skill 目录下的两份规范文档：
- `references/schema.md`：`map.codemap.json` 的精确字段与 `codemap-review.json` 格式。
- `references/uml_rubric.md`：针对当前分析范围绘制轻量 Mermaid 图解与 `node_links` 点击绑定的要求。

直接运行本 Skill 内置的零依赖 Node 脚本（需 Node.js `>= 20`，无需克隆源码仓库）：
```bash
node <skill_dir>/scripts/codemap.mjs build <run_dir>/map.codemap.json -o <run_dir>/map.html --root <project_root>
```
（若本地已安装全局 `codemap` 命令，也可直接用 `codemap build ...`。）

## 工作流

### 1. 确定 `<run_dir>` 并读取指定源码
按「输出目录约定」选定 `<run_dir>`。带行号读取目标文件，围绕用户关注的那块实现理清代码块划分、数据流与跨文件调用关系，跳过无关文件和样板 import。

### 2. 编写 `<run_dir>/map.codemap.json`
严格按 `references/schema.md` 输出：
- `start_line` / `end_line` 取自实际读到的行号，不猜行号、不在函数/类中间截断。
- 以扁平、无重叠的**代码块**为核心组织 `blocks[]`，用 `refs[]` 串起相关跳转；单文件内代码块较多时，可按子职责补充可选的 `files[].groups[]`（每组用 2–6 字短语如 `建环`、`选路`、`限流`，供页面内一键高亮对应代码块；分组的详细背景说明写在对话回复正文里，不塞进 HTML）；跨多文件实现时可补充 `tours[]`（按调用顺序逐步跳读）。
- 仅在有助于看清当前这块代码的结构或调用关系时补充 `diagrams[]`（参考 `references/uml_rubric.md`），不要画无关的项目全景或业务分类图。

### 3. 构建离线 HTML 并交付
```bash
node <skill_dir>/scripts/codemap.mjs build <run_dir>/map.codemap.json -o <run_dir>/map.html --root <project_root>
```
校验报错时逐条修复重跑。完成后告知用户覆盖范围、`map.html` 完整路径，以及页面内点击「批注」可直接导出文件并自动把带路径的 Prompt 复制到剪贴板。

## 处理批注

离线 HTML 中的批注暂存在浏览器 `localStorage`；用户在页面导出批注后，可直接把剪贴板里的 Prompt 粘贴进对话，或提供导出的 `codemap-review-*.json` / `.md` 路径：
1. 若用户只给了文件路径则读取文件；按文件与行号整理并简明复述每条批注。
2. 等待用户明确指令：
   - **要求解释**：围绕对应代码位置解答，不改源码。
   - **要求修改**：按用户确认的条目改代码并跑通相关测试。
3. 如需在改完代码后继续看图，顺延新建下一个 `<run_dir>`（如 `review2`）重新生成 `map.codemap.json` 并再次 `codemap build` 即可。
