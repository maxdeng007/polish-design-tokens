# 执行计划：v1.13.0 Demo 走查发现修复

- Date: 2026-11-30
- Status: **待确认 — 先写计划，确认后实施，不发版**
- 规格：[2026-11-30-demo-walkthrough-findings.md](../specs/2026-11-30-demo-walkthrough-findings.md)
- 基线：v1.13.0 已发布；本计划产出 v1.13.1 候选

## 修复顺序与任务

按 P0-1 → P0-2 → 5.1 → 5.2 顺序实施。每个任务独立可验证，全部完成后统一跑全量验证。

### T1 — P0-1：JSX camelCase 样式属性采集（parse.js）

**改动点**（`polish-mono/src/lib/parse.js`）：

1. `extractLiterals` 入口（约 :926）加 camelCase → kebab-case 归一：
   `const norm = String(prop || '').replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();`
   再查 `LITERAL_PROPS.get(norm)`。
2. 放宽 `litRe`（约 :693）与 `litSpRe`（约 :699）的属性 alternation 为通用
   `[A-Za-z][A-Za-z0-9-]*`，归一化与 map 过滤交由 extractLiterals（LITERAL_PROPS
   保持 kebab-case 单一权威，不加 camelCase 副本）。
3. 保留 `jsStringIsCssContext` 等既有上下文判定（防止误抓文档字符串）。

**测试**：新增解析器用例 —— JSX style 对象 4 个 camelCase 属性
（backgroundColor/borderColor/borderRadius/fontSize）全部采集，kind 分别为
color / color / radius / font-size；`setProperty('backgroundColor', '#fff')` 同样采集。

**验证**：`node --test` 相关文件 + 复现脚本中 grep Card.jsx 不再有残留字面量。

### T2 — P0-2：kind 分簇与 decisions 契约连锁（cross/seed/bin/confirm）

**改动点**（四处，缺一不可）：

1. `src/cross.js:58-61` `clusterLiterals` 聚类 key 改 `kind + ' ' + normalized` 复合键。
2. `src/seed.js` `map[]` 增加 `kind` 字段（与 values[] 的 kind 一致）。
3. `bin/polish.mjs:277-284` 重建 tokenize decisions 时带 kind：
   `{ action: 'tokenize', value: m.value, kind: m.kind, to: m.chosenName }`。
4. `src/confirm.js:211` 匹配加 kind 约束：
   `literals.filter(l => l.normalized === normalizeValue(d.value) && (l.kind === d.kind || !d.kind))`
   —— `!d.kind` 兜底兼容旧 seed.json 与手写 decisions。

**规格同步**：`2026-11-26-literal-cluster-seed-design.md` §4.5.3 歧义规则限定为
「同一 value + kind 映射到不同令牌 → 拒绝整个确认」；§6.2/6.3 聚类 key 表述
`normalizeValue(value)` 改为 value + kind。

**测试**：同值不同 kind 产生两个簇（--space-* 与 --font-size-* 各一）；
同 value 不同 kind 的两条决策各自生效、零 unmatched；旧 seed.json（无 kind）
仍可正常 confirm。

**验证**：复现脚本中 `index.html` 不再出现 `font-size: var(--space-`。

### T3 — 5.1：诊断信息走 stderr（bin/polish.mjs）

1. `bin/polish.mjs:290-294` medium-confidence 提示 `console.log` → `console.error`。
2. `bin/polish.mjs:310-311` `Unmatched decisions` 块同改 `console.error`。

**测试**：不带 `--summary` 的 confirm stdout 是纯 JSON（可直接 `JSON.parse`）；
warning 出现在 stderr。

### T4 — 5.2：summary 输出 backup manifest 指引（format.js）

`src/format.js` `formatApply`：backupCount > 0 时在末尾追加一行
`Backup manifest: see confirm JSON output (run without --summary)`。
不改回滚契约。

**测试**：`--summary` 输出含该指引行；JSON 模式输出不变。

### T5 — 验收断言与回归

1. `verify/verify_product.py` 新增两条内容级 E2E 断言（读源文件，不依赖 finding 数）：
   - E2E: JSX camelCase style props fully tokenized — Card.jsx 无 4 类字面量残留
   - E2E: font-size does not reference a space token — index.html 无 `font-size: var(--space-`
2. 全量验证：`node --test`（全过）+ `tsc`（干净）+ `verify_product.py`（39/39）。
3. 走一遍完整链路 demo → init → confirm → re-audit → rollback，确认端到端无残留、
   check 不再假绿灯。

## 明确不做

- 不放宽 rollback 路径守卫（复制目录上拒绝是正确行为）。
- 不给 MCP 加 polish_confirm（有意取舍，保持 human-in-the-loop）。
- 不补 polish-default 颜色令牌（品牌决策，有意留空，已知缺口）。
- 不替换 demo 夹具（demo.js 是唯一权威样例，改夹具等于改验收标准）。

## 交付

- 全部任务完成并验证通过后，按本仓库发布管线出 v1.13.1（**不自动发布，待用户确认**）。
