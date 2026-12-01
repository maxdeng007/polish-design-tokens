# 文章骨架：《vibe coding 之后怎么收拾：一次真实迁移》

> 状态：骨架（C3）。素材全部取自仓库内可复现的 demo 项目（`polish demo` 生成，
> before 为 `polish-mono/src/demo.js` 的固定内容，after 为 `scripts/record-demo.sh`
> 实跑产出）。发布前由作者补录屏（C2）与截图。

## 定位

- **目标读者**：用 AI 编程工具快速产出页面、随后被"散落的硬编码样式值"反噬的前端与全栈开发者。
- **核心承诺**：一次真实、可复现的迁移——从硬编码页面到令牌化项目，5 条命令、约 30 秒，全程带备份、可回滚。
- **篇幅建议**：2000–3000 字，配 4–6 张图（录屏帧、审计报告、before/after 对比）。

## 结构

### 1. 开篇钩子（约 200 字）

场景化切入：AI 十分钟生成一个落地页，改主题色时要在十几个文件里逐个搜索替换
`#3b82f6`；某个"白色"在 HTML 里是 `#ffffff`、在 JSX 里是 `'#fff'`，改起来全靠肉眼。
引出问题：**生成很快，维护很贵——缺的是设计令牌（design tokens）。**

### 2. 背景：vibe coding 产出的结构性问题（约 300 字）

- AI 生成的样式天然倾向字面量：颜色、间距、字号直接写死在每个组件里。
- 三个典型症状：值重复散落、同值不同写法（`#ffffff` / `white` / `'#fff'`）、
  没有单一事实来源，改一个值要全局搜。
- 点明解法方向：把重复字面值收口为 CSS 变量（设计令牌），让"值"只有一处定义。

### 3. Before：一个真实的 AI 生成页面（代码块）

取自 demo 的固定内容，展示硬编码全貌：

```css
/* styles.css — before */
.nav {
  padding: 8px 16px;
  background-color: #ffffff;
  color: #0f1011;
}
.nav a { color: #3b82f6; }
.footer {
  padding: 16px;
  border-color: #e5e7eb;
  color: #0f1011;
  font-size: 14px;
}
```

```jsx
// components/Card.jsx — before
export default function Card({ title, body }) {
  return (
    <div style={{
      padding: '16px',
      backgroundColor: '#ffffff',
      borderColor: '#e5e7eb',
      borderRadius: '8px',
      color: '#0f1011',
    }}>
      <h3 style={{ color: '#3b82f6', fontSize: '14px' }}>{title}</h3>
      <p style={{ padding: '8px 16px', color: '#0f1011' }}>{body}</p>
    </div>
  );
}
```

要点：同一个 `#3b82f6` 在 HTML、CSS、JSX 三处出现；`#ffffff` 与白色写法不统一。

### 4. 诊断：先审计，不动手（约 300 字 + 截图）

命令链（只读，不改任何文件）：

```bash
polish demo --target=./nova-demo     # 生成可复现的样例项目
polish init ./nova-demo              # 生成 tokens.css + tokens.seed.json + 命名建议
polish check ./nova-demo --summary   # 只读健康检查
```

审计结论（真实输出）：53 个字面量 → 9 个候选令牌；命名按置信度分档——
high 5 个直接采用，medium 2 个提示复核，low 2 个回退序数名（`--color-2`、`--color-4`）。

### 5. 迁移：完整命令链（核心章节，约 500 字）

五步走，每步说明"做什么 / 为什么"：

```bash
# 1. 生成固定样例（每次运行内容一致，便于复现）
polish demo --target=./nova-demo

# 2. 初始化令牌契约：起草 tokens.css，并按置信度给出命名建议
polish init ./nova-demo

# 3. 设计师决策：把低置信度的 --color-2 改名为 --color-primary
#    编辑 tokens.seed.json 中 map[].chosenName（confirm 的权威输入）

# 4. 应用决策：生成补丁并落盘，自动创建 .backup 备份（全有或全无）
polish confirm ./nova-demo/tokens.seed.json --target=./nova-demo

# 5. 复验：健康检查应清零
polish check ./nova-demo --summary
```

安全要点（如实写）：`check` 严格只读；`confirm` 每次运行先建 `.backup`，
预检失败不写任何内容，执行失败整体回滚，`polish rollback` 可恢复。

### 6. After：令牌化之后（代码块 + 截图）

真实产出（与第 3 节同一文件）：

```css
/* styles.css — after */
.nav {
  padding: var(--space-2) var(--space-4);
  background-color: var(--color-4);
  color: var(--color-text);
}
.nav a { color: var(--color-primary); }
.footer {
  padding: var(--space-4);
  border-color: var(--color-border);
  color: var(--color-text);
  font-size: var(--font-size-2);
}
```

```jsx
// components/Card.jsx — after
export default function Card({ title, body }) {
  return (
    <div style={{
      padding: 'var(--space-4)',
      backgroundColor: 'var(--color-4)',
      borderColor: 'var(--color-border)',
      borderRadius: 'var(--radius-4)',
      color: 'var(--color-text)',
    }}>
      <h3 style={{ color: 'var(--color-primary)', fontSize: 'var(--font-size-2)' }}>{title}</h3>
      <p style={{ padding: 'var(--space-2) var(--space-4)', color: 'var(--color-text)' }}>{body}</p>
    </div>
  );
}
```

收益总结：改主题色只需改 `tokens.css` 一处；`--color-primary` 全局唯一定义；
re-audit 清零（仅剩 1 条信息性 namespace 提示）。

### 7. 收尾（约 200 字）

- 适用边界：适合 AI 生成/存量硬编码页面的令牌化收口；不替代设计系统的治理决策。
- 复现方式：`bash scripts/record-demo.sh`（固定输入，两次运行结果一致）。
- 行动号召：贴出自己的迁移（见 README「Show your migration」）。

## 发布前清单（作者执行）

- [ ] 录屏（C2）：按 `scripts/record-demo.sh` 录 30 秒，标题「AI 生成的页面，30 秒变成可维护的」
- [ ] 截图：`polish report` 生成的 HTML 报告、`polish check` 清零输出
- [ ] 配图：before/after 文件对比图
- [ ] 全文通读，核对命令与输出与仓库当前版本一致
