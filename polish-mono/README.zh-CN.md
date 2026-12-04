![polish — 让 AI 生成的页面变成可维护的](banner.jpg)

[English](README.md) | [中文](README.zh-CN.md)

# polish — 让 AI 生成的页面变成可维护的

**AI 生成的页面一开始总是很乱：硬编码的颜色、重复的值、每次生成都重新发明一遍的命名。** polish 负责收拾——扫描项目中的令牌问题，明确指出哪些需要人做决定，并用备份安全地应用已显式确认的修复。

可以作为 CLI、AI 编码 agent 的 MCP 服务器，或 Node.js 模块使用。零运行时依赖。

## 30 秒开始

一条命令，两条旅程。把 `polish init` 指向一个目录，它会自动判断你处在哪个阶段，并把令牌契约写入 `AGENTS.md`——如果是乱糟糟的 AI 生成项目，还会顺手生成一份令牌草稿。手边没有项目？先拿内置样例试：

```bash
npx polish-design-tokens demo     # 把真实的 AI 生成样例写入临时目录
npx polish-design-tokens init <那个目录>
```

```
Polish initialized (migrate mode)
  49 literal(s) → 8 candidate tokens in tokens.css
  Names are inferred with confidence; review tokens.seed.json

Next:
  polish confirm tokens.seed.json --target=/tmp/polish-demo-aAosLn
  polish check /tmp/polish-demo-aAosLn --summary   # re-audit: expect zero literal clusters
```

`init` 自动判定模式：已有根令牌为 **generate**，只有硬编码字面量为 **migrate**，全新项目为 **greenfield**。跑完上面两条命令，你就看完了整个闭环：发现重复字面量 → 确认令牌命名 → 复检清零。然后把同样的命令指向你自己的项目即可。

## 它解决什么

AI 生成的代码"能跑"，但"不耐老"。几乎每个生成项目里都有这三个症状：

| 症状 | 表现 | polish 的处理 |
|---|---|---|
| **重复值** | `#fff` 出现 14 次、`8px` 出现 9 次——每一处都是未来的分歧点 | 以令牌候选（`literal-cluster`）的形式浮出水面 |
| **硬编码字面量** | 原始颜色和尺寸散落在 CSS、HTML 内联样式和 JSX style 对象里 | 检测出来，并对照你的令牌词表匹配 |
| **命名分裂** | `--color-*`、`--bg-*`、`--text-*` 多套命名并存；有令牌没引用、有引用没令牌 | 报告 `namespace`、`orphan`、`dangling`，按优先级排序 |

字面量匹配覆盖十六进制颜色、逗号或空格分隔的 `rgb()` / `rgba()` / `hsl()` / `hsla()`，以及 CSS 命名色。16 个基础色名（含 grey/cyan/magenta 别名）归一为对应 hex 并与其同簇；其余命名色（如 `rebeccapurple`）按原样匹配，不做归一。

## 两条旅程

**A. 生成前（止住新债）** —— 新项目在 AI 写页面之前先立好规矩：

```bash
polish init .            # 全新项目：把契约写入 AGENTS.md（greenfield 模式）
polish vocab . --summary            # 现有令牌清单（或用品牌起步：--starter=linear）
polish preflight page.jsx --vocab=. # 页面落地前先检查单个生成文件
```

**B. 存量清理（还旧债）** —— 已有的 AI 生成项目：

```bash
polish init <target>                # 判定 migrate 模式：生成 tokens.css + tokens.seed.json 草稿 + 契约
#   在 tokens.seed.json 里审查并修改命名（唯一需要人做的决定）
polish confirm tokens.seed.json --target=<target>
polish check <target> --summary     # 复检：期望零 literal-cluster
```

两条旅程共用同一批核心命令——开始用不需要知道 vocab/seed/confirm 这些内部词。

## 从 1.x 升级

v2.0.0 对 duplicate-value 自动化做了破坏性调整：

- **1.x：** 自动把第一个声明作为规范令牌，所以 `polish fix <target>` 可以不询问就合并重复值。
- **2.0：** 第一个声明只是建议。请传 `--canonical secondary=primary`，在向导或 HTML 报告中确认别名，或通过 API/MCP 提供 `canonical` 映射。没有这个决策时，`plan()` / `runPipeline()` 会把重复值归为判断性，`polish diff` 不生成补丁。

其他 2.0 变化：`--color-*` 与 `--space-*` 等正常分类不再触发命名空间告警；报告自动排除在扫描之外，并提供规范令牌选择器；人类可读输出改用决策导向标签。

## 所有命令

```bash
polish                                 # 启动交互式向导
polish demo  [--target=dir]            # 生成可复现的 AI 生成样例项目，打印后续命令
polish init  [target] [--mode=auto|generate|migrate|greenfield] [--starter=brand] [--agent=claude|cursor|windsurf|none] [--force]  # 一条命令完成接入：自动判定模式，写入令牌契约（migrate 时附令牌草稿）
polish agent init [--claude] [--cursor] [--windsurf] [--target=dir] [--force]  # 为 Claude Code / Cursor / Windsurf 写入 agent 规则文件
polish wizard [--target=dir] [--ignore=a,b]  # 带确认提示的引导式流水线
polish audit  <target> [--ignore=a,b] [--summary]  # 扫描并输出发现
polish check  <target> [--ignore=a,b]              # 健康检查：只读摘要，退出码 = 错误数
polish fix    <target> [--ignore=a,b] [--dry-run] [--canonical=secondary=primary]  # 显式确认规范令牌后一键修复
polish report <target> [--ignore=a,b] [--output=f] # 生成交互式 HTML 报告
polish plan   <findings.json> [--summary]   # 把发现转换为有序操作清单
polish diff   <plan.json> [--summary]       # 从计划生成机械性补丁
polish apply  <patches.json> [--summary]    # 应用补丁（自动创建 .backup 文件）
polish rollback <backups.json> [--target=dir] [--summary]  # 从 apply 备份清单恢复文件
polish confirm <decisions.json> [--target=dir] [--summary]  # 应用设计师确认的判断性决策
polish seed  <target> [--output=dir] [--force] [--ignore=a,b] [--summary]   # 从字面量簇生成 tokens.css + tokens.seed.json 草稿
polish vocab <target|--starter=brand> [--summary]   # 把根令牌（或品牌起步集）读作结构化词表（只读）
polish instructions [<target>]                        # 打印令牌契约文本，可粘贴进 AI 工具（只读）
polish preflight <file> [--vocab=dir] [--summary]     # 对照词表检查文件硬编码字面量；有漂移则退出码 1（只读）
polish doctor [--install] [--summary]      # 检查可选依赖；--install 自动安装缺失项
polish explain <finding-type>              # 解释某类发现的含义与修法
polish mcp                       # 启动 MCP 服务器（stdin/stdout JSON-RPC）
```

`--summary` 输出人类可读的摘要而非原始 JSON。TTY 下发现按严重程度着色。

**核心思路是机械/判断二分：** 13 类发现中只有 `duplicate-value` 可以自动修复，而且必须先由你显式确认规范令牌（`--canonical secondary=primary`、别名决策或向导）。第一个声明只是建议。其余全部摆到你面前并附清晰解释——决定权始终在你，绝不静默修补。

## Agent 集成

**MCP 服务器** —— 任何 AI 编码 agent（Claude、Qoder 等）都能驱动 polish。加入 MCP 配置：

```json
{
  "mcpServers": {
    "polish": {
      "command": "npx",
      "args": ["-y", "polish-design-tokens", "mcp"]
    }
  }
}
```

12 个工具覆盖完整闭环——`polish_audit`、`polish_seed` 等流水线工具、生成侧的 `polish_vocab` / `polish_preflight`，以及 `polish_token_contract` prompt，agent 无需手动粘贴即可拿到契约。

**Agent 规则** —— 把契约直接装进 agent 的规则文件，无需复制粘贴：

```bash
polish agent init --claude      # .claude/skills/polish/SKILL.md
polish agent init --cursor      # .cursor/rules/polish.mdc
polish agent init --windsurf    # .windsurfrules（managed section）
```

三个文件承载同一份契约文本——`polish init --agent=<平台>` 可以在接入时一步写入。managed 文件重复运行只替换 polish 段落；Claude/Cursor 规则文件没有 `--force` 会被拒绝覆盖。

**安装提示** —— 非技术用户把下面这段粘贴给任意 AI 聊天工具，agent 会自动安装并审计：

```text
请使用 "polish" 工具审计我项目中的设计令牌。

1. 全局安装 polish 工具：
   npm install -g polish-design-tokens

2. 对我的项目目录执行审计：
   [粘贴你的项目路径]

3. 用非技术语言汇报发现：
   - 存在哪些令牌问题（硬编码颜色、重复值、悬空引用、冲突等）
   - 哪些可以自动修复，哪些需要我决定
   - 给出清晰摘要，不要原始 JSON

不要应用任何修复或修改任何文件。只安装、审计、汇报。
```

## 原理与边界

- **默认只读** —— `audit`、`check`、`vocab`、`instructions`、`preflight` 从不写文件。
- **人把关** —— `init` 只生成文件（`AGENTS.md`、`tokens.css`、规则文件），绝不改动任何源样式文件；`confirm` 是唯一会改写源码的路径，且只应用你确认过的决策。每次写入都有 `.backup` 备份，失败的运行会整体回滚。
- **静态分析，无运行时** —— 扫描 CSS/SCSS/LESS/HTML/JS/TS/Vue/Svelte 源码。运行时测量可使用导出的 `measure()` 函数，用于 `runtime-drift` 与 `hardcoded` 发现。
- **不做的** —— 不做 SaaS 或托管 dashboard，不做通用 linter（语法交给 Stylelint，polish 管的是令牌*关系*），不做遥测，不做 LLM middleware。一个工具，一个任务：让 AI 生成的页面变成可维护的。

## 安装

```bash
npm install -g polish-design-tokens      # 全局 CLI
npm install polish-design-tokens --save-dev   # 作为项目依赖
```

需要 Node.js ≥ 18。完全离线可用——无运行时依赖。

## 可选技能

`polish doctor` 会报告哪些可选技能可以增强体验——令牌审计一个都不需要：

| 技能 / 工具 | 作用 |
|---|---|
| `awesome-design-md` | 54 份品牌 DESIGN.md（Vercel、Stripe、Linear、Notion 等）——支撑 `polish_style_lookup` |
| `dembrandt` | 设计令牌分析与分类——与 polish 的审计互补 |
| `taste` | 前端艺术方向——为判断性发现提供决策参考 |
| `impeccable` | 生产级前端生成——按你的令牌体系构建界面 |

## 交互式向导

不带参数运行 `polish`，进入引导式流水线：审计 → 计划 → 确认 → 补丁 → 应用，每一步都有确认提示。不需要记 JSON 文件和命令行参数。向导在应用步骤你确认之前，绝不修改文件。

## 流水线

```
findings.json → [polish plan] → plan.json → [polish diff] → patches.json → [polish apply] → files
```

- **计划** 把发现分为机械性（所需规范决策已显式确认，可自动修复）或判断性（需要决策），并按优先级排序。
- **补丁** 只为机械性项生成补丁。
- **应用** 带备份保护执行——要么全做要么不做：失败的运行会回滚本次写入的所有文件。

## Node.js API

```javascript
import { audit, runPipeline, seed, preflight, createDemo, init, agentInit } from 'polish-design-tokens';

const { graph, findings, plan, patches } = runPipeline('./my-project', [], null, {
  canonical: { '--heading': '--text' } // 可选：确认 duplicate-value 修复
});

const demo = createDemo();                    // 写入样例项目（demo 命令的固定输入）
const initResult = await init('./my-project'); // 一条命令接入：判定模式、写入契约（含令牌草稿）
const agentResult = await agentInit('./my-project', { platforms: ['claude', 'cursor'] });
```

自带 TypeScript 类型声明，无需 `@types` 包。完整签名见 [docs/api-reference.md](docs/api-reference.md)。

### 格式支持

| 文件类型 | 扩展名 | 提取内容 |
|-----------|-----------|-------------------|
| CSS | `.css` | 全部 `--name: value` 声明与 `var(--name)` 引用 |
| SCSS / LESS | `.scss`, `.less` | 同 CSS |
| HTML | `.html`, `.htm` | `<style>` 块、内联 `style=""` 属性、`<script>` 样式对象 |
| JavaScript / TypeScript | `.js`, `.ts`, `.jsx`, `.tsx`, `.mjs`, `.cjs` | 内联样式对象与 `setProperty()` 调用；JSX 文本内容忽略 |
| Vue / Svelte | `.vue`, `.svelte` | `<template>` 内联样式、`<script>` 样式对象、`<style>` 块 |

`node_modules`、`dist`、`.git` 等构建目录自动跳过。

## 能发现什么

**机械性（确认规范令牌后由 `polish diff` + `polish apply` 自动修复）：**

- **`duplicate-value`** —— 多个令牌名共用同一个值。修法：次级令牌别名到显式确认的主令牌。若未通过 `--canonical`、别名决策或向导确认，则只保留建议，不生成补丁。

**判断性（标记供人工审查）：** `conflict`、`dangling`、`orphan`、`namespace`、`hardcoded`、`runtime-drift`、`cascade-override`、`state-variation`、`theme-variation`、`dynamic-variable`、`literal-cluster`（重复字面量值——令牌候选，即 `polish seed` 的入口）。

运行 `polish explain <类型>` 可查看任意发现类型的白话解释。

## 故障排查

- **`polish apply` 报 `before text not found`** —— 补丁的 `before` 与文件内容不完全一致。查看 `.backup` 文件，重新审计后再生成补丁。
- **`polish_style_lookup` 返回 `found: false`** —— 传入 `brand` 参数（如 `"linear"`）使用内置品牌数据。
- **出现 `runtime-drift` / `hardcoded` 发现但没有数据** —— 这两类需要 `measure()` 提供的 `RuntimeObservation`，静态扫描不会产生。
- **大项目扫描慢** —— 扫描器零依赖且单线程；用 `--ignore=` 排除目录。

## 示例

- [`examples/walkthrough/`](https://github.com/maxdeng007/polish-design-tokens/tree/main/examples/walkthrough/) —— 完整的可运行流水线演练，含真实输出。
- [`examples/legacy-token-audit/noah-sample/`](https://github.com/maxdeng007/polish-design-tokens/tree/main/examples/legacy-token-audit/noah-sample/) —— 覆盖全部发现类型的归档测试案例。

## 许可证

MIT
