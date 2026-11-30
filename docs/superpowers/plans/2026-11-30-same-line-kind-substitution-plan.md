# 计划：同行同值不同 kind 的 tokenize 补丁交叉污染修复（v1.13.2）

日期：2026-11-30 · 对应规格：`docs/superpowers/specs/2026-11-30-same-line-kind-substitution.md`

## 前置事实核对（已实测）

- 缺陷复现属实：v1.13.1 上 `init → confirm` 后 `padding` 与 `font-size` 均变为 `var(--font-size-6)`，
  `--space-6` 孤儿，exit 0、零 unmatched、re-audit clean。
- 根因行号属实：`src/confirm.js:239`（value-only 去重）、`:262-264`（全局替换）。
- **报告的验收数字与仓库不符**：报告称 `verify_product.py` 已有断言
  `E2E: same-line same-value different-kind stays distinct` 且 32/33 FAIL、bridge 13/14、generation 30/30。
  实测：该断言在仓库中不存在（grep 无结果）；`verify_bridge.py` / `verify_generation.py` 在仓库及
  git 历史中均不存在；`verify_product.py` 现有 39 项断言全过。**缺陷本身真实，但报告引用的验证
  数字不可作依据**（与 2026-11-30 v1.13.0 评价核对时同款错误）。本次计划自建真实断言，不引用其数字。

## 任务

### T1 修复 confirm.js 的去重与定点替换

- `src/lib/parse.js`：导出 `LITERAL_PROPS`（confirm 需要属性→kind 映射，单一权威源）。
- `src/confirm.js`：
  - subs 结构增加 `kind`，去重键改 `s.value === o.value && s.kind === o.kind`；
  - 新增行内锚点定位：构造属性锚点正则（8 个 LITERAL_PROPS 属性 × kebab/camel 拼写，
    大小写不敏感，长属性优先，`(?<![\\w-])` 词边界）；对每个 sub 的值匹配位置，归属到
    最近前一个锚点的声明段（段边界 `;,}\\)\\]` 与行尾），按锚点 kind 过滤；
  - 替换改为位置列表从后往前定点拼接；`after === before` 时沿用现有 unmatched 报告。
- 保持：一行一个 replace 补丁、apply/备份/回滚语义、歧义拒绝、kind-less 兜底，均不变。

### T2 回归测试（test/confirm.test.js）

- 同行同值不同 kind 端到端（apply 后断言 `padding: var(--space-6)`、`font-size: var(--font-size-6)`、
  无 `--font-size-*` 用于 padding）；
- JS camelCase 同行同值不同 kind（`padding: '24px', fontSize: '24px'`）；
- 多分量声明同行（`padding: 8px 16px` 与 `font-size: 16px` 同行，16px 两 kind 各归其位）；
- 既有 kind 约束 / 同值不同 kind 异文件 / kind-less 三个用例确认不回归。

### T3 验收断言（verify/verify_product.py）

- 新增内容级 E2E：写同行同值不同 kind 夹具 → init → confirm → 断言产物
  （`padding: var(--space-` 且 `font-size: var(--font-size-`，且无 `padding: var(--font-size-`）；
  断言名 `E2E: same-line same-value different-kind stays distinct`。
- 结果应为 40/40。

### T4 版本与文档

- `package.json` / `package-lock.json` 同步 `1.13.2`（**先同步再提交，教训复用**）；
- `CHANGELOG.md` 新增 `## [1.13.2] - 2026-11-30`（标题必须为 `## [X.Y.Z]` 格式）；
- 规格与计划文档（本计划 + 规格）入库。

### T5 验证

- `node --test`（396 + 新增）、`tsc --noEmit`、`python3 verify/verify_product.py --src polish-mono`（40/40）；
- 端到端冒烟：demo→init→confirm→re-audit→rollback 路径不回归。

## 明确不做

- 不发 npm、不推 tag、不推远端（按纪律：实施、验证、提交，发布待用户确认）。
- 不给 MCP 加 `polish_confirm`；不放宽 rollback 路径守卫；不动 parse 层 column。
