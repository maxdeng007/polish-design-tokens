# 规格：命名色归一一致性修复 → v1.13.5（2026-12-01）

**来源**：WorkBuddy《2026-12-01-v1.13.4-verification.md》§3 新回归。已本地实证复现。
**基线**：v1.13.4（fbc9ad1，已发布）

## 0. 事实核查

- **缺陷属实（已复现）**：`.a{color:white} .b{color:white}` → `polish init` 报 1 候选（value=white, normalized=#ffffff），`polish confirm` 报 `value white not found in re-scan`、0 补丁、源文件不变（v1.13.3 可正常应用）。属 v1.13.4 引入的 P1 回归。
- **根因属实（已核对代码）**：v1.13.4 的命名色→hex 映射只加在 `extractLiterals` 内，而 `confirm.js:246` 的 occurrence 匹配用全局 `normalizeValue(d.value)`（'white' 原样返回）→ `'#ffffff' !== 'white'` → 0 命中。
- **报告的验证数字不可作验收依据**：verify_bridge.py / verify_generation.py 在仓库中不存在（沿用其一贯模式），其 13/14、30/30 数字不采信；验收以本地真实断言为准。报告对 v1.13.4 三项残留修复的确认（§2）与我们的实测一致。

## 1. 问题

v1.13.4 引入 `NAMED_COLOR_HEX` 映射（16 基础色名 → hex）时，只改了采集端（`extractLiterals`），未同步所有「字面量值 ↔ 值」比较点。全局 `normalizeValue` 按规格不得改动（duplicate-value 等语义依赖其现状），因此需要一个组合归一函数统一比较语义。

## 2. 修复要求

### 2.1 parse.js 导出组合归一函数

```js
/** Normalize a literal value for matching: the basic named colors map to
 *  their hex equivalent; every other value goes through normalizeValue. */
function normalizeLiteral(value) {
  const lower = String(value || '').trim().toLowerCase();
  return NAMED_COLOR_HEX.get(lower) ?? normalizeValue(value);
}
```

- 加入 export 块。
- `extractLiterals` 内联的 NAMED_COLOR_HEX 三目改回调用 `normalizeLiteral`（行为不变），整体函数色值分支同样使用。

### 2.2 统一各比较点（替换为 normalizeLiteral，不保留 normalizeValue 在这些点）

| 文件:行 | 用途 | 说明 |
|---|---|---|
| confirm.js:146 | 歧义预检 key | 两个 decision（white / #ffffff）应识别为同值歧义 |
| confirm.js:246 | occurrence 匹配 | **核心修复** |
| confirm.js:366 | provisional 查找（双侧） | tokens.css 声明值与字面量值比较 |
| preflight.js:71 | 词表 token 值 key | `--a: white` 应匹配字面量 `#ffffff` |
| preflight.js:89 | 字面量 key | lit.normalized 已归一，恒等但统一 |
| cross.js:372 | duplicate-value 色值检查 | 命名色 token 现在过 `/^#/` 过滤，与 hex 同簇检测 |
| cross.js:455 | hardcoded 跨文档检查 | 命名色硬编码纳入检测 |
| cross.js:490 | runtime-drift 检查 | 运行时观测的命名色值归一比较 |
| scan.js:121 | conflict 检测 | `--x: white` 与 `--x: #ffffff` 同值不再误报 conflict |

- 三模块 import 行同步增加 `normalizeLiteral`。
- 不改全局 `normalizeValue` 的任何行为。

### 2.3 回归测试

- `test/confirm.test.js`：`color: white` ×2 → confirm exit 0、applied、源文件无 `color: white` 残留、出现 `var(--color-*)`；另加 `white` 与 `#fff` 各一处的 decision 正常应用。
- `test/preflight.test.js`：词表 `--a: #ffffff`，代码 `color: white` → matched；词表 `--a: white`，代码 `color: #ffffff` → matched。
- `test/cross.test.js`：`--a: white` 声明 + 源文件 `#ffffff` 字面量 → 不产生 hardcoded/conflict；`--x: white` 与 `--x: #ffffff` 同名声明 → 无 conflict。
- `test/scan.test.js`（若无 conflict 用例则并入 cross）：同名 white/#ffffff 无 conflict。

### 2.4 验收断言

- `verify_product.py` 新增：`E2E: named-color decisions tokenize (no unmatched)` — fixture `.a{color:white} .b{color:white}` → init → confirm exit 0 → 源文件无 `color: white` 残留。
- 原有 45/45 不退步。

## 3. 验收判据

- `node --test` 全量通过（现 409 项 + 新增）；
- `tsc --noEmit` 干净；
- `verify_product.py --src polish-mono` 46/46 ALL PASS；
- 版本 v1.13.5：package.json / package-lock.json 同步、CHANGELOG 新增 `## [1.13.5] - 2026-12-01`（Fixed：命名色 decision 无法 tokenize 回归）；
- 提交，推送与发布等用户指令。

## 4. 明确不做

- 不改全局 `normalizeValue`（含其对 duplicate-value 的现有行为）；
- 不扩大 NAMED_COLOR_HEX 表（仍为 16 基础色名 + 别名）；
- 不动 `rebeccapurple` 等未映射色名的「原样匹配」行为；
- 不改 MCP 工具数、不新增 linear-gradient 采集等既有边界。
