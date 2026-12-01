---
name: polish
license: MIT
github: https://github.com/maxdeng007/polish-design-tokens
description: 审计并修复 AI 生成页面中的设计令牌问题。当用户要求检查/审计设计令牌、清理页面中硬编码的颜色/间距/字号等值、让 AI 生成的 CSS/JSX 样式可维护、把重复字面值提取为 CSS 变量（tokens）、或要求"把页面令牌化/迁移到设计令牌"时使用。也适用于用户抱怨 AI 生成的样式散乱、值到处硬编码、想统一收口为 tokens.css 的场景。
metadata:
  author: maxdeng007
  version: 1.13.6
  display_name: "Polish（设计令牌审计与修复）"
---

# Polish — 设计令牌审计与修复

polish 是一个零依赖的 CLI + MCP 工具，用于把 AI 生成页面里散落的硬编码样式值（颜色、间距、字号、圆角等）收口为可维护的设计令牌（`tokens.css` + CSS 变量）。它先审计、再分类、后修复，全程带备份。

## 何时使用

- 用户要审计某个项目的令牌健康度（硬编码值、重复值、悬空引用、冲突）。
- 用户想把 AI 生成页面里的硬编码样式提取为设计令牌。
- 用户想修复令牌问题，但要求先看报告、再动手。

## 前置条件

- Node.js ≥ 18。
- 无需安装即可用 `npx` 调用；常驻使用建议全局安装：

```bash
npm install -g polish-design-tokens
```

## 核心工作流

### 1. 先审计（只读，绝不改文件）

```bash
polish check <project-dir>          # 健康检查，有错误时退出码 1，适合 CI
polish audit <project-dir>          # 详细审计，输出 findings.json
```

把发现用人类语言总结给用户：有哪些问题、哪些可自动修复、哪些需要用户决策。**不要直接修改任何文件。**

### 2. 冷启动项目（还没有 tokens.css）

```bash
polish demo                          # 一键生成可审计的示例项目（体验流程用）
polish init <project-dir>            # 为项目生成 tokens.css + tokens.seed.json（自动命名）
```

### 3. 修复（带备份，全有或全无）

机械性问题（重复值等）可一键修复：

```bash
polish fix <project-dir>             # 扫描 + 应用机械性补丁（自动创建 .backup）
polish fix <project-dir> --dry-run   # 只预览，不落盘
```

判断性问题（删除、改名、别名）需要用户确认。生成决策清单并让用户过目：

```bash
polish report <project-dir>          # 生成交互式 HTML 报告，用户勾选后导出 decisions.json
polish confirm decisions.json --target=<project-dir>
```

### 4. 复验

```bash
polish check <project-dir>           # 应退出码 0（clean）
```

## 安全约定

- `check` / `audit` 严格只读，永不改文件。
- `fix` / `confirm` / `apply` 改文件：每次运行先创建 `.backup` 备份，严格全有或全无——预检失败则不写入任何内容（`aborted`），执行中失败则整体回滚（`rolledBack`）。
- 修复前向用户展示将改什么；修复后展示 apply 报告与备份清单位置。需要恢复时：`polish rollback`。

## 通过 MCP 使用

在代理的 MCP 配置中注册（一行）：

```bash
claude mcp add polish -- npx -y polish-design-tokens@latest mcp
```

或写入配置 JSON（Cursor 用 `.cursor/mcp.json`，Windsurf 用 `~/.codeium/windsurf/mcp_config.json`）：

```json
{"mcpServers":{"polish":{"command":"npx","args":["-y","polish-design-tokens@latest","mcp"]}}}
```

MCP 工具：`polish_extract`、`polish_audit`、`polish_plan`、`polish_diff`、`polish_apply`、`polish_rollback`、`polish_measure`、`polish_seed`、`polish_vocab`、`polish_preflight`、`polish_doctor`、`polish_style_lookup`。

## 注意

- 同一目录重复运行 `confirm` 会报 unmatched（字面量已成 `var(--*)`，决策自然匹配不上），属预期行为，不是缺陷。
- 报告给用户时用通俗语言总结 findings，不要直接甩原始 JSON。
