# Plan：命名色归一一致性修复 → v1.13.5（2026-12-01）

**规格**: [docs/superpowers/specs/2026-12-01-named-color-normalize-consistency.md](../specs/2026-12-01-named-color-normalize-consistency.md)
**基线**: v1.13.4（fbc9ad1，已发布）
**纪律**: 实施 → 验证 → 提交；推送/发布等用户指令。

## 任务

### T1：parse.js 导出 normalizeLiteral

文件：`polish-mono/src/lib/parse.js`

- 新增 `normalizeLiteral(value)`（NAMED_COLOR_HEX 查表 ?? normalizeValue），加入 export 块。
- `extractLiterals`：component 分支的 `NAMED_COLOR_HEX.has ? get : normalizeValue` 三目改为 `normalizeLiteral(component)`；整体函数色值分支 `normalizeValue(raw)` 改为 `normalizeLiteral(raw)`（恒等，统一）。

### T2：confirm.js 三处替换

- import 行加 `normalizeLiteral`。
- :146 `normalizeValue(d.value)` → `normalizeLiteral(d.value)`。
- :246 `normalizeValue(d.value)` → `normalizeLiteral(d.value)`（核心修复）。
- :366 双侧 `normalizeValue(d.raw) === normalizeValue(value)` → `normalizeLiteral(d.raw) === normalizeLiteral(value)`。

### T3：preflight.js / cross.js / scan.js 替换

- preflight.js：import 加 `normalizeLiteral`；:71、:89 替换。
- cross.js：import 加 `normalizeLiteral`；:372、:455、:490 替换。
- scan.js：import 加 `normalizeLiteral`；:121 替换（conflict 检测）。

### T4：回归测试

- `test/confirm.test.js`：命名色 decision 应用成功（exit 0、applied、源无 `color: white` 残留、出现 `var(--color-*)`）；white/#fff 混合 decision。
- `test/preflight.test.js`：词表 hex ↔ 代码命名色双向 matched。
- `test/cross.test.js`：`--a: white` 声明 + `#ffffff` 字面量无 hardcoded；`--x: white` 与 `--x: #ffffff` 同名无 conflict。
- `test/scan.test.js`：同名 white/#ffffff 无 conflict（若无 conflict 用例文件，并入 cross.test.js）。

### T5：verify_product.py 断言

- 新增 `E2E: named-color decisions tokenize (no unmatched)`：fixture `.a{color:white} .b{color:white}` → init → confirm exit 0 → 源文件无 `color: white` 残留。
- 版本/CHANGELOG 校验改 1.13.5。

### T6：版本、CHANGELOG、验证、提交

- package.json + package-lock.json（2 处）→ 1.13.5；CHANGELOG 新增 `## [1.13.5] - 2026-12-01`。
- 全量验证：`node --test`、`tsc --noEmit`、`python3 verify/verify_product.py --src polish-mono`（46/46）。
- 提交（含规格/计划；HANDOFF.md 与评估报告不提交）。**不推送不发布，等用户指令。**

## 风险点

- cross.js:372/455 的 `/^#/` 过滤在组合归一后会把命名色纳入色值检查——这是修复意图（命名色与 hex 同簇），不是副作用回归。
- confirm.js:366 与 scan.js:121 涉及 tokens.css 声明值（可能是 white），双侧统一后语义一致。
- 全局 normalizeValue 零改动，duplicate-value 等既有行为不变。
