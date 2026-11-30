# 规格：同行同值不同 kind 的 tokenize 补丁交叉污染

日期：2026-11-30 · 版本：v1.13.2 候选 · 状态：待用户确认

## 1. 问题

v1.13.1 已把 literal 按 `kind + normalized` 分簇，`.x { padding: 24px; font-size: 24px }` 会正确产生
`--space-6` 与 `--font-size-6` 两个候选。但 `confirm` 落补丁时两者合并错误，导致同行同值不同 kind
的替换交叉污染。

复现实测（v1.13.1，exit 0、零 unmatched、re-audit clean）：

```css
.x { padding: var(--font-size-6); font-size: var(--font-size-6); }
.y { padding: var(--font-size-6); font-size: var(--font-size-6); }
```

`padding` 拿到字号令牌，`--space-6` 生成却无人引用。

## 2. 根因（src/confirm.js，v1.13.1 行号，已核对属实）

- **:239** 组内 subs 去重条件 `group.subs.some(s => s.value === o.value)` 只看 value 不看 kind。
  分簇后同一行有两个 value 相同、kind 不同的 occurrence，第一个决策的 sub 先占住该行，第二个被当成重复跳过。
- **:262-264** 合成补丁用 `after.replace(new RegExp(..., 'g'), var(${s.to}))` 全局替换，
  把该行所有同值出现一起换成第一个 sub 的令牌。

两者叠加：`padding` 与 `font-size` 都拿到 `--font-size-6`。

## 3. 修复要求

1. 组内 subs 去重键必须带 kind：`s.value === o.value && s.kind === o.kind`。
2. 仅加 kind 不够——全局 `replace()` 仍会交叉替换。每个 sub 的替换必须限定在**属于自己 kind 的
   occurrence 位置**上，定点替换。
3. 定点定位方案（在 confirm 侧实现，不动 parse 层）：
   - occurrence 现字段为 `{value, normalized, kind, property, selector, file, line}`，无列号；
   - confirm 合成补丁时重读该行文本，用 occurrence 自带的 `property` 做锚点：
     在行内找出全部 LITERAL_PROPS 属性声明（kebab 与 camelCase 两种拼写，大小写不敏感），
     每个值匹配位置归属到其**最近前一个属性锚点**的声明段内，按锚点属性的 kind 过滤；
   - 所有目标位置**从后往前**定点拼接，避免前面的替换改变后面偏移。
   - 选择此方案（而非 parse 层加 column）的理由：column 需在 CSS/JS/SFC 三套解析器里维护偏移，
     回归面大；confirm 侧方案只用 confirm 已读取的行文本与既有 `property` 字段，parse 契约不变，
     适合补丁版本。
4. 语义保持：apply 的 all-or-nothing 与备份/回滚不变；同行多个替换仍合成**一个** replace 补丁
   （不退化成两个 `before` 相同的补丁）；歧义拒绝（同 value+kind → 不同 to）不变；
   kind-less 旧 decisions 的 value-only 兜底行为不变。

## 4. 边界与已知取舍

- 锚点属性集 = LITERAL_PROPS 全量 8 项（color/background/background-color/border-color → color；
  padding/gap → space；font-size → font-size；border-radius → radius）。
- 多值声明（`padding: 8px 16px`）同段内各分量按各自 sub 替换，同 kind 时归属正确。
- 注释/字符串中的属性锚点与值匹配沿用现有全局替换的固有边界（不新增风险，也不在本次处理）。
- 值匹配位置若找不到任何前置锚点，跳过该位置（保守：不猜归属）；`after === before` 时沿用
  现有 unmatched 报告路径。

## 5. 验收判据

- `node --test`：396 → 新增回归用例全过。
- `tsc --noEmit` 干净。
- `python3 verify/verify_product.py --src polish-mono`：新增一条内容级 E2E 断言
  `E2E: same-line same-value different-kind stays distinct`（同行 padding/font-size 各得其令牌、
  `--space-6` 被 padding 引用），全部通过。
- 端到端冒烟：demo→init→confirm→re-audit 及 rollback 路径不回归。

## 6. 明确不做

- 不放宽、不删除任何断言与判定逻辑。
- 不给 MCP 加 `polish_confirm`。
- 不放宽 rollback 的路径守卫。
- 不在 parse 层加 column（本次选 confirm 侧方案）。
