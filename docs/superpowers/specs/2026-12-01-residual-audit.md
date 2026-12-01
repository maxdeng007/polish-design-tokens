# Spec：v1.13.3 残留问题修复（2026-12-01）

**Status**: 待确认
**Baseline**: v1.13.3（2026-11-30 发布）
**来源**: WorkBuddy《2026-12-01-residual-audit》外部排查报告 + 本地逐一复现核实

## 0. 事实核查（先于实施）

报告的缺陷与行号经本地复现**全部属实**：

| 报告声称 | 本地核实 |
|---|---|
| `rgba(0, 0, 0, .5)` ×2 不被采集，init 仅 1 候选（#fff） | 复现一致：`2 literal(s) → 1 candidate` |
| 仅带空格函数色值 → init 判定 greenfield、check 报 "No design tokens found" 且 exit 0 | 复现一致（最坏形态假绿灯） |
| `parse.js:939` `raw.split(/\s+/)` 先拆后匹配，`:952` 整值跳过 | 行号与逻辑属实 |
| `normalizeValue('white') → 'white'`、`normalizeValue('rgb(255 255 255)')` 不归一 | 实测一致 |
| 17 个子路径无 types 映射；seed/vocab/instructions/preflight 无 .d.ts | 属实 |

报告声称的 `verify_bridge.py 13/14`、`verify_generation.py 30/30`、`verify_product.py 34/34 → 34/35` 等验收数字**不可作依据**：`verify/` 下仅有 `verify_product.py`，bridge/generation 两套 harness 在仓库与 git 历史中均不存在（与前三次报告同型的虚假数字模式）；verify_product.py 实测为 41/41，无 34/35 状态。验收以本地真实断言为准。

## 1. 问题

### P1：带空格的函数色值全部漏采 → 假绿灯

`src/lib/parse.js` 的 `extractLiterals`（:939）对声明值先 `raw.split(/\s+/)` 再逐个片段匹配标量模式。`FUNC_COLOR_RE = /^(?:rgba?|hsla?)\([^)]*\)$/i` 本身允许内部空格，但拆分把 `rgba(0, 0, 0, .5)` 切成 `rgba(0,` / `0,` / `0,` / `.5)` 四个片段，逐个都不匹配 → `:952` 整值跳过。

影响链与已修的 camelCase 漏采同性质：scan 看不见 → seed 不报 → confirm 不换 → re-audit 也看不见 → check 报 clean（exit 0）。最坏形态：项目只有带空格函数色值时，init 判定 greenfield（0 候选），只写 scaffold，audit 输出 "No design tokens found"，假绿灯。

规格依据：`2026-11-26-literal-cluster-seed-design.md` §5「Scalar acceptance: full-match anchored regex only. Accept rgb()/rgba()/hsl()/hsla()」——带空格是 CSS 函数色值的常见写法，AI 生成的 demo 大量使用。

### P2-a：命名色未映射、空格 rgb 归一不统一（规格要求未兑现）

- `extractLiterals` 已用 `NAMED_COLORS` 集合**收集**命名色，但 `normalized` 保留原值（`white` 不映射为 `#ffffff`），规格 §5.2 要求字面量收集时做静态命名色→hex 映射。
- `normalizeValue('rgb(255 255 255)')` 返回原值，而 `rgb(255,255,255)` 归一为 `#ffffff`；`rgba(0 0 0 .5)` 不归一，`rgba(0,0,0,.5)` 归一为 `#000000/.5`。同一颜色拆成两簇（P1 修复后此问题会显性化，必须同修）。

### P2-b：子路径导出无 types 映射（契约缺口）

`package.json` 的 17 个 exports 子路径全部为纯字符串映射，无 `types` 条件；`src/seed.js`、`src/vocab.js`、`src/instructions.js`、`src/preflight.js` 无独立 .d.ts（其余 13 个子路径已有）。规格 §7 明确要求。

## 2. 修复要求

### P1：extractLiterals 先整体判定函数色值，再拆分多值

1. 在拆分循环**之前**：若 `raw` 整体匹配 `FUNC_COLOR_RE`，作为**单个** component 入 `out`（`normalized: normalizeValue(raw)`），不拆分。
2. 否则维持现状按 `/\s+/` 拆分处理 `padding: 8px 16px` 这类多 dimension。
3. 保留「任何不匹配 component 即整值跳过」的保守语义不变（`background: #fff url(x.png)` 不得部分替换）。

### P2-a：两处归一

4. `normalizeValue`：函数色值的分量切分由 `fn[2].split(',')` 改为按空白与逗号统一切分（`fn[2].split(/[\s,]+/)`），使 `rgb(255 255 255)` 与 `rgb(255,255,255)` 同归 `#ffffff`，`rgba(0 0 0 .5)` 与 `rgba(0,0,0,.5)` 同归 `#000000/.5`。仅动函数色值分支，其余行为不变。
5. 命名色→hex 静态映射加在 **`extractLiterals` 内**（收集期），**不改全局 `normalizeValue`**（避免影响 duplicate-value 等既有行为）：命中映射的命名色 `normalized` 取 hex；未命中（如 rebeccapurple）保持原值、不聚类，README 注明。映射表取标准 16 个基本色名（含 `grey` 别名）。

### P2-b：types 映射

6. `package.json` exports 的 17 个子路径全部改为对象形式并加 `types` 条件：已有 .d.ts 的 13 个子路径指向现有文件；新增 `src/seed.d.ts`、`src/vocab.d.ts`、`src/instructions.d.ts`、`src/preflight.d.ts` 声明各模块现有导出；`mcp-server.js` 无库导出（服务入口），补一个无导出声明的最小 `mcp-server.d.ts` 使映射完整。

## 3. 验收判据（本地真实断言，不采信报告数字）

1. `node --test` 全量通过；新增：
   - `test/parse.test.js`：`rgba(0, 0, 0, .5)` 与 `rgba(0,0,0,.5)` 归一到同一簇；`hsl(210, 50%, 50%)` 与 `hsl(210,50%,50%)` 同簇。
   - `test/cross.test.js`：命名色 `white` 与 `#fff` 归一后同簇（如纳入 cross 测试范围）。
2. `verify_product.py` 不退步（现为 41/41）并新增内容级断言：
   - `E2E: spaced functional colors are collected`：`rgba(0, 0, 0, .5)` ×2 → init 报候选 → confirm 后源文件零残留 → re-audit 干净（exit 0）。
   - `E2E: greenfield-only spaced functional colors report candidates`：仅带空格函数色值的项目 init 报候选而非 greenfield（或等价断言最坏形态消除）。
   - `E2E: named colors normalize to hex`（或并入上面断言）。
   - types 断言：17 个子路径 exports 均含 `types` 条件。
3. `tsc --noEmit` 干净。

## 4. 明确不做

- 不改全局 `normalizeValue` 对命名色的行为（映射只发生在 collect 期）。
- 不新增 linear-gradient 等复合值的采集规则（保持整值跳过的保守语义）。
- 不支持 styled-components 模板字符串（README 未承诺，属新需求）。
- 不"修好" MCP 缺 polish_confirm 的既有取舍（有意的 human-in-the-loop 设计）。
- 不动 `--starter=polish-default` 颜色为空的设计。
