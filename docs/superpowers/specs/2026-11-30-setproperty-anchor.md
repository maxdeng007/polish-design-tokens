# 规格：setProperty 形态的定点替换锚点缺失（v1.13.2 回归）

日期：2026-11-30 · 版本：v1.13.3 候选 · 状态：待用户确认

## 1. 问题

v1.13.2 用「属性锚点 + 从后往前定点拼接」替换全局 `replace()`，修复了同行同值不同 kind
的交叉污染。但 `ANCHOR_RE`（`src/confirm.js:94-103`）只识别 `prop: value` 形态，而
`src/lib/parse.js:694` 的 `litSpRe` 明确采集 `setProperty('prop', 'value')`。

scan 收得到 setProperty 的 literal，confirm 定点替换时找不到锚点 → 静默跳过 →
决策报 unmatched（exit 1、Status: partial）。对象字面量同文件的替换不受影响。

复现实测（v1.13.2）：

```js
// a.js
const s = { padding:'24px', fontSize:'24px' };
el.style.setProperty('padding', '24px'); el.style.setProperty('font-size', '24px');
const s2 = { padding:'24px', fontSize:'24px' };
```

`init` → `confirm`：对象字面量的 4 处正确替换为 `--space-6` / `--font-size-6`，
两行 `setProperty` 的 `'24px'` 原样保留，1 条决策 unmatched。

## 2. 回归确认

v1.13.1 的合成逻辑是全局 `after.replace()`（`git show v1.13.1:polish-mono/src/confirm.js:264`，
无 ANCHOR_RE），同一输入上 setProperty 的值也会被替换（代价是 P0-3 交叉污染）。
v1.13.2 修好交叉污染、引入锚点后漏掉这一路——确属新引入的回归，不是历史遗留。

## 3. 修复要求（局部改动，不重构替换逻辑）

1. `ANCHOR_RE` 增加 `setProperty('prop', 'value')` 分支，保留现有 `prop: value` 分支
   （CSS 声明、JS 对象、camelCase 拼写、大小写不敏感全部维持）。
2. `segStart` 计算相应调整：setProperty 分支的匹配终点落在 value 实参的开引号之后，
   即段从值字面量开始；`prop:` 分支维持「冒号后跳过空白」的现有逻辑。
   `segEnd` 的 `; , } ) ]` 分段逻辑不变。
3. `anchor.kind` 仍用 `LITERAL_PROPS.get(normalizeProp(属性名))` 推导，两分支共用。
4. 属性名捕获需兼容两种引号：`setProperty` 的 prop 引号与 value 引号可以不同
   （`litSpRe` 允许 `'padding', "24px"`），锚点正则同样放行。
5. 保持：从后往前 splice、同行合成一个 replace 补丁、apply 备份/回滚语义、
   kind 过滤、kind-less 兜底，全部不变。不得退回全局 `replace()`。

## 4. 验收判据

- `node --test`：新增回归用例全过（setProperty 与对象字面量同行混写，两类 occurrence
  各得正确 kind 的令牌、零 unmatched；含双引号变体）。
- `tsc --noEmit` 干净。
- `python3 verify/verify_product.py --src polish-mono`：新增断言
  `E2E: setProperty literals are tokenized (no unmatched)`，全部通过。
- 端到端冒烟不回归。

## 5. 明确不做

- 不放宽、不删除任何断言与判定逻辑。
- 不退回全局 `replace()`（P0-3 交叉污染会复发）。
- 不改 v1.13.2 已验证的定点替换与去重逻辑主体。
- 不给 MCP 加 `polish_confirm`；不放宽 rollback 路径守卫。
