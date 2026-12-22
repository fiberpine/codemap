<div align="center">
  <img src="docs/logo.svg" alt="CodeMap" width="56" height="56" />
  <h1>CodeMap</h1>
  <p>把指定文件或功能链路按代码块渲染成单文件离线 HTML，配合 Coding Agent 做局部代码 Review 与批注回流。</p>
  <p>
    <a href="https://github.com/fiberpine/codemap/releases"><img src="https://img.shields.io/github/v/release/fiberpine/codemap?style=flat-square" alt="Release" /></a>
    <img src="https://img.shields.io/badge/node-%3E%3D20-339933?style=flat-square" alt="Node >= 20" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-64748b?style=flat-square" alt="MIT License" /></a>
  </p>
</div>

![CodeMap 代码块精读视图](docs/images/01-code-review.png)

AI 多轮修改代码后，靠纯文本翻看长文件或跨文件链路很慢。CodeMap 作为标准 [Agent Skill](https://agentskills.io) 运行：Agent 读取目标源码并按代码块输出 JSON，内置脚本将其打包为单个离线 HTML；你在浏览器里分块阅读、按组高亮、写批注，再一键导出并把带文件路径与行号的 Prompt 粘回给 Agent。

不依赖 Python、AST 或本地服务，只需 Node.js `>= 20`。

---

## Usage

不需要克隆或构建本仓库，直接安装 Skill 即可使用。

### 1. 安装 Skill

**方式 A：通过 `npx skills` 安装（推荐）**

支持 Claude Code、Cursor、Codex、Antigravity 等遵循 Agent Skills 规范的工具：

```bash
npx skills add fiberpine/codemap
```

> 首次构建离线 HTML 时，脚本会自动从 GitHub Release 下载并缓存当前版本的 `template.html` 到 `~/.cache/codemap/`（仅首次联网，之后完全离线）。

**方式 B：直接下载离线压缩包（零联网依赖）**

前往 [Releases](https://github.com/fiberpine/codemap/releases) 下载 `codemap-skill-v0.1.0.zip`，解压后将 `codemap/` 目录放到对应 Agent 的 skills 目录中即可：

- Claude Code：`~/.claude/skills/codemap`
- Codex：`~/.codex/skills/codemap`
- Cursor：`~/.cursor/skills/codemap`（或项目内 `.cursor/skills/codemap`）
- Antigravity：`~/.gemini/antigravity/skills/codemap`

压缩包内已包含 `SKILL.md`、`references/`、零依赖打包脚本 `scripts/codemap.mjs` 与预编译模板 `scripts/template.html`。

### 2. 在对话中使用

直接告诉 Agent 你想 Review 哪几个文件或哪块实现：

```text
用 codemap 帮我 review internal/gateway/proxy.go 和 router.go 的请求处理链路
```

Agent 会按 `<repo> review1`、`review2`… 的命名约定在系统临时目录生成 `map.codemap.json` 与单文件 `map.html`（不污染你的项目目录）。浏览器打开 `map.html` 看完并写好批注后，点右上角 **批注 → 下载 `.json` 并复制 Prompt**，直接粘贴回对话即可。Agent 只整理复述，等你确认后再决定解释或改代码。

---

## Features

### 单文件业务分组高亮

文件内配置 `groups` 后，同组代码块自动分配同一种颜色并在顶部显示带色点的分组条。点击某个分组仅高亮对应代码块与右侧 Minimap，不触发滚动；按住 `Ctrl` 可多选。

![单文件业务分组高亮](docs/images/02-group-highlight.png)

### 搜索与跳转分离

- **`Ctrl+Shift+F` 全文检索**：跨文件搜索源码、块说明与批注，支持 `Aa` / `ab` / `.*` 和包含/排除文件 Glob 过滤，结果按文件折叠展示。

![跨文件全文检索](docs/images/03-search-grep.png)

- **`Ctrl+P` 快速跳转**：优先显示最近打开的文件，支持模糊匹配及前缀模式（`:行号` / `文件:行号` 实时预览目标行、`@` 当前文件代码块大纲、`>` 命令面板），底部可一键转入全文检索。

![快速跳转](docs/images/04-quick-open.png)

### 可选轻量图解

涉及多文件调用或状态机时可附带针对当前审查范围的 Mermaid 图解。单击选中节点查看摘要，双击直达对应源码行；普通滚轮正常滚动页面，`Ctrl+滚轮` 缩放，支持平滑全屏展开。

![轻量可点击图解](docs/images/05-diagram.png)

### 离线批注与 Prompt 导出

支持按代码块（点便签 💬 或按 `c`）或按选中的代码行添加批注，暂存在浏览器 `localStorage`。可配置默认保存目录，导出 `.json` 或 `.md` 的同时自动复制包含文件路径与行号的 Prompt 到剪贴板。

![离线批注与导出](docs/images/06-comment-export.png)

---

## Shortcuts

| 快捷键 | 说明 |
| :--- | :--- |
| `Ctrl+F` | 当前文件内查找 |
| `Ctrl+Shift+F` | 跨文件全文检索 |
| `Ctrl+P` | 快速跳转（文件 / 块 / `:行号` / `@当前块` / `>命令`） |
| `Ctrl+G` | 跳转到当前文件指定行号 |
| `Ctrl+Shift+P` | 打开命令面板 |
| `Ctrl+B` | 展开 / 收起左侧文件树 |
| `g c` / `g d` | 切换「代码」与「图解」视图 |
| `j` / `k`（或 `]` / `[`） | 下 / 上一个代码块 |
| `c` | 给当前代码块写批注 |
| `←` / `→` | 导览模式下切换上 / 下一步 |
| `Esc` | 依次关闭弹窗 / 查找 / 导览 / 清除分组高亮 |

---

## Development

仅在修改 CodeMap 源码或本地重新构建前端模板时需要：

```bash
git clone https://github.com/fiberpine/codemap.git
cd codemap
npm install
npm run build      # 编译 dist/template.html、打包 skills/codemap/scripts/codemap.mjs 与离线 zip
npm test           # 运行 CLI 校验与构建测试
```

用自带示例验证本地构建：

```bash
node bin/codemap.mjs build examples/mini-pipeline/mini_pipeline.codemap.json \
  --root examples/mini-pipeline \
  -o .codemap/mini-pipeline.html
```

CLI 参数：

```text
codemap build <map.json> [options]

  -o, --out <file>         输出离线 HTML 路径（默认 <map_dir>/map.html）
  --root <dir>             源码根目录，用于解析 files[].path
  --map <LOGICAL=LOCAL>    覆盖单个逻辑路径对应的本地文件（可重复）
  --export-dir <dir>       页面内批注默认保存目录提示（默认输出目录）
  --template <file>        显式指定离线 HTML 模板路径
```

---

## Authors

- [@yxd0379](https://github.com/yxd0379) (Xiandu Yu)
- [@fiberpine](https://github.com/fiberpine) (yuzhe li)

## License

[MIT](LICENSE)
