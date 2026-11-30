# 计划：setProperty 形态的定点替换锚点缺失修复（v1.13.3）

日期：2026-11-30 · 对应规格：`docs/superpowers/specs/2026-11-30-setproperty-anchor.md`

## 前置事实核对（已实测）

- 缺陷复现属实：v1.13.2 上 `init → confirm` 对含 `setProperty` 的输入 exit 1、
  Status partial、1 条决策 unmatched；对象字面量 4 处替换正确，`setProperty` 的
  `'24px'` 原样保留。
- 根因行号属实：`src/confirm.js:94-103` 的 `ANCHOR_RE` 只匹配 `prop:` 形态；
  `src/lib/parse.js:694` 的 `litSpRe` 采集 `setProperty(...)`。
- 回归定性属实：`git show v1.13.1:polish-mono/src/confirm.js` 确认 v1.13.1 为全局
  `replace()`、无锚点，同输入下 setProperty 值会被替换——确系 v1.13.2 引入的回归。
- **报告的验收数字与仓库不符**：报告称 `verify_product.py` 已有断言
  `E2E: setProperty literals are tokenized (no unmatched)` 且 33/34 FAIL、bridge 13/14、
  generation 30/30。实测：该断言不存在（grep 无结果）；两套 harness 不存在。
  **与前两次评价同款：缺陷真实、验证数字不可作依据**。本次自建真实断言。

## 任务

### T1 扩展 ANCHOR_RE（src/confirm.js）

- 抽出属性拼写交替串（8 个 LITERAL_PROPS 属性 × kebab/camel，长优先）为模块级常量；
- `ANCHOR_RE` 改为两分支交替：
  - 分支 1（保持）：`(?<![\\w-])(props)\s*:`；
  - 分支 2（新增）：`setProperty\s*\(\s*(["'])(props)\1\s*,\s*(["'])`——
    prop 引号用反向引用，value 引号独立（兼容 `'padding', "24px"`），`\s*` 容忍括号前空白；
- 合成循环中属性名取 `m[1] || m[3]`，`anchor.kind` 推导不变；
- `segStart`：分支 2 匹配终点即 value 开引号之后，直接作为段起点；分支 1 维持
  冒号后跳过空白。`segEnd` 分段逻辑不动。

### T2 回归测试（test/confirm.test.js）

- setProperty 与对象字面量同行混写：4 处（对象 2 + setProperty 2）各得正确令牌、
  零 unmatched、同行一个 replace 补丁；
- 纯 setProperty 行（单行两个 setProperty）；
- 双引号变体 `setProperty("padding", "24px")`。

### T3 验收断言（verify/verify_product.py）

- 新增内容级 E2E：写 setProperty 夹具 → init → confirm → 断言 exit 0、
  `applied` 且 `setProperty` 行的值被替换、零 unmatched；
  断言名 `E2E: setProperty literals are tokenized (no unmatched)`，结果 41/41。

### T4 版本与文档

- `package.json` / `package-lock.json` 同步 `1.13.3`（先同步再提交）；
- `CHANGELOG.md` 新增 `## [1.13.3] - 2026-11-30`。

### T5 验证与提交

- `node --test`、`tsc --noEmit`、`verify_product.py` 41/41；
- 端到端冒烟（demo→init→confirm→check→rollback）不回归；
- 提交（不推送、不发布）。

## 明确不做

- 不退回全局 `replace()`；不改 v1.13.2 定点替换/去重主体逻辑；
- 不给 MCP 加 `polish_confirm`；不放宽 rollback 路径守卫；
- 不发 npm、不推 tag、不推远端。
