# Plan：v1.13.3 残留问题修复 → v1.13.4（2026-12-01）

**规格**: [docs/superpowers/specs/2026-12-01-residual-audit.md](../specs/2026-12-01-residual-audit.md)
**基线**: v1.13.3（e2c1c10）
**纪律**: 实施 → 验证 → 提交；发布（推送/tag）等用户指令。报告验收数字不可作依据，全部以本地真实断言为准。

## 任务

### T1：extractLiterals 先整体判定函数色值（P1 主修复）

文件：`polish-mono/src/lib/parse.js`（:932-956）

- 在 `for (const component of raw.split(/\s+/))` 循环**之前**插入整体判定：

```js
if (FUNC_COLOR_RE.test(raw)) {
  out.push({ value: raw, normalized: normalizeValue(raw), kind, property: kebab,
            selector: ctx.selector || null, file: ctx.file, line: ctx.line });
  return out;
}
```

- FUNC_COLOR_RE 已支持任意内部内容（含空格），直接复用，不新增正则。
- 拆分循环与 `else return []` 保守语义不变。
- 顺带更新 :918-924 的函数注释：函数色值整体匹配优先于拆分。

### T2：normalizeValue 空格形式归一（P1 配套 + P2-a 空格形式）

文件：`polish-mono/src/lib/parse.js`（:898-910）

- `:900` `fn[2].split(',')` → `fn[2].split(/[\s,]+/)`。
- 效果：`rgb(255 255 255)`/`rgba(0 0 0 .5)` 与逗号形式同归一。hsl/hsla 不经过此分支（:887-891 空白折叠已统一其聚类键）。
- 5 分量以上的 slash-alpha 形式维持落到 :915 原样返回（与现状逗号 slash 行为一致，不新增处理）。

### T3：命名色→hex 映射（P2-a，收集期内）

文件：`polish-mono/src/lib/parse.js`

- 模块级新增静态映射 `NAMED_COLOR_HEX`：标准 16 基本色（black/white/red/green/blue/yellow/cyan/aqua/magenta/fuchsia/silver/gray/grey/maroon/olive/navy/purple/teal/lime）→ 对应 hex（含 grey 别名）。
- `extractLiterals` 的 component 分支：命中 `NAMED_COLORS` 时 `normalized: NAMED_COLOR_HEX.get(component.toLowerCase()) ?? normalizeValue(component)`。
- 不改全局 `normalizeValue`；未命中映射的命名色保持原值。
- README（en + zh-CN）的 format support 或字面量说明处补一句：命名色仅基础色名映射为 hex，其余（如 rebeccapurple）原样保留不聚类。

### T4：子路径 types 映射（P2-b）

文件：`polish-mono/package.json` + `polish-mono/src/`

- 17 个子路径全部改对象形式：`"./x": { "types": "./src/x.d.ts", "default": "./src/x.js" }`（`.` 与 `./mcp` 同理：mcp 指向 `./src/mcp-server.d.ts` + `./src/mcp-server.js`）。
- 新建 5 个声明文件：`src/seed.d.ts`、`src/vocab.d.ts`、`src/instructions.d.ts`、`src/preflight.d.ts`（按各模块现有 export 签名）、`src/mcp-server.d.ts`（无导出的最小声明）。
- 参照现有 `src/scan.d.ts` / `src/index.d.ts` 的写法与风格。

### T5：回归测试与验收断言

- `test/parse.test.js`：spaced/逗号函数色值同簇（rgba、rgb、hsl 各一条）；`normalizeValue` 空格形式断言。
- `test/cross.test.js`：`white` 与 `#fff` 同簇（如测试结构允许）。
- `verify_product.py`（现 41/41 → 44/44）：
  - `E2E: spaced functional colors are collected`：fixture = `.a/.b { color: #fff }` + `.c/.d { color: rgba(0, 0, 0, .5) }` → init 候选 ≥2 → confirm exit 0 → 源文件无 `rgba(0, 0, 0, .5)` 残留。
  - `E2E: spaced-only project is not greenfield`：仅带空格函数色值 fixture → init 非 greenfield / 有候选。
  - `E2E: named colors normalize to hex`：`color: white` ×2 → 采集且 normalized 为 #ffffff（或与 #fff 同簇）。
  - `E2E: all export subpaths carry types`：解析 package.json exports，17 个子路径均有 `types`。
  - 版本/CHANGELOG 检查同步 1.13.4。

### T6：版本、CHANGELOG、验证、提交

- `package.json` + `package-lock.json`（2 处）→ 1.13.4；`CHANGELOG.md` 新增 `## [1.13.4] - 2026-12-01`（Fixed：P1 空格函数色值漏采、P2-a 归一与命名色映射、P2-b types 映射）。
- 全量验证：`node --test`（现 403 项）、`tsc --noEmit`、`python3 verify/verify_product.py --src polish-mono`（44/44）。
- 提交（含 spec/plan 文档；HANDOFF.md 与评估报告不提交）。**不推送不发布，等用户指令。**

## 事实核对记录

- 缺陷真实：P1 两种形态（部分漏采 / 全漏采 greenfield 假绿灯 exit 0）、P2-a 归一不一致、P2-b types 缺失，均本地复现。
- 行号属实：parse.js:939/:952、:900、:881；FUNC_COLOR_RE :126；NAMED_COLORS 已存在（:106）。
- 报告验证数字虚假：verify_bridge.py / verify_generation.py 不存在；verify_product.py 实测 41/41，报告所称 34/34→34/35 无对应状态。
