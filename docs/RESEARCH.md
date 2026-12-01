# Project X-Ray · 技术范式、开源竞品与 Skill 生态调研

> 本文档整理自项目立项与原型迭代阶段的跨源调研（GitHub / Hacker News / arXiv / HuggingFace Papers / OpenAlex），供后续接手开发的 AI 助手或协作者快速对齐产品定位、技术范式、可复用基座与可借鉴设计。

---

## 1. 产品定位与差异化切口

**Project X-Ray** 面向 **少看代码 / Vibe Coding 开发者**，解决“代码由 AI 编写后，人既想掌控全局架构、又不想啃满屏行级 `git diff`”的痛点。

当前社区存在两个明显的空白区：
- **偏底层工程的工具**（`dependency-cruiser`、`Ataraxy-Labs/sem`、`CodeBoarding`、`devlensOSS`）默认展示文件级节点、函数调用链或面向工程师的 PR 审查流，认知门槛偏高；
- **偏一次性展示的 Agent Skill**（`archify`、`gitdiagram`、`visual-explainer`）擅长在单次对话中吐出一份静态 HTML 报告，但缺少**持续挂载本地仓库、自动聚合业务积木、按模块展示「改前 vs 改后（Before → After）」对照与波及范围**的工作台。

**Project X-Ray 的核心配方**：
1. **默认呈现三层泳道骨架（Layered DAG）+ 聚焦降噪（Focus & Dim）**，避免文件级连线变成“毛线球”；
2. **以模块为单位展示「改前 vs 改后」文字对比 + 影响半径（Blast Radius）**，默认零代码，仅在按需下钻时查看文件片段；
3. **无 API Key 也能跑**：确定性 AST 与依赖解析兜底真实结构变化，可选接入 LLM 将静态变化润色成更口语化的业务描述。

---

## 2. 技术范式底座（论文与工程互证）

| 结论级别 | 范式原则 | 核心依据（论文 / 工程实践） | 对本项目的指导意义 |
| :---: | :--- | :--- | :--- |
| **[A]** | **确定性静态图谱 + AI 语义翻译** | • `ArchAgent` ([arXiv:2601.13007](https://huggingface.co/papers/2601.13007))：消融实验证实注入静态依赖上下文可显著提高架构还原准确率<br>• `Code-Craft` ([arXiv:2504.08975](https://huggingface.co/papers/2504.08975))：先建代码图再自底向上逐层摘要（HCGS）<br>• `LLM Agents Can See Code Repositories` ([arXiv:2606.14061](https://huggingface.co/papers/2606.14061))：“结构图 + 文本”混合表示可减少最多 26% token 消耗 | 绝不让大模型直接“看目录猜架构”；必须先由 `ast-parser` + `module-grouper` 算出精确前后实体差异，再把精简事实交给 AI 翻译。 |
| **[A]** | **实体/模块级变更与影响半径** | • `CodeBoarding`（*"Review the change, not the diff"*）<br>• `Ataraxy-Labs/sem`（基于 tree-sitter 的函数/类实体 Diff 与 `sem impact`）<br>• `CodeWiki` ([arXiv:2510.24428](https://huggingface.co/papers/2510.24428)) | 对比 `HEAD`（或 Commit）与当前文件的 AST 导出实体和入参/Props 差异，并沿反向依赖边计算上游波及范围。 |
| **[A]** | **聚类聚合 + 语义缩放** | • `Semantic Zoom and Mini-Maps for Software Cities` ([arXiv:2510.00003](https://huggingface.co/papers/2510.00003))<br>• `emerge`（Louvain 聚类）与 `devlensOSS` | 必须把几十上百个文件先折合成 5–12 个高级功能模块，并在点击时淡化无关节点（Focus & Dim），避免信息过载。 |

---

## 3. 同类工具与可视化 Agent Skill 调研

### A. 代码可视化与语义 Diff 工具

| 仓库 | 星标（调研时） | License | 核心特点 | 可借鉴点 / 与我们的差异 |
| :--- | :---: | :---: | :--- | :--- |
| **[CodeBoarding/CodeBoarding](https://github.com/CodeBoarding/CodeBoarding)** | 2.7k★ | MIT | 静态抽关系 + LLM 写组件描述；支持按组件分组审 PR 变更 | 理念最接近（*"Review the change, not the diff"*）；但其重度绑定 PR/CI，不如本地副屏开箱即用 |
| **[Ataraxy-Labs/sem](https://github.com/Ataraxy-Labs/sem)** | 3.5k★ | Apache-2.0 | Rust + tree-sitter 实现 28+ 语言的实体级 `git diff` 与 `sem impact` | 如果后续要从 JS/TS 扩展到 Python / Go / Rust 多语言，可借鉴或集成 `sem` 作为底层实体解析器 |
| **[devlensio/devlensOSS](https://github.com/devlensio/devlensOSS)** | 72★ | AGPL-3.0 | Web 图谱，每个节点带技术/业务/安全三合一摘要及跳数 Blast Radius | 节点分类与业务/技术摘要分离思路值得借鉴；**注意其协议为 AGPL-3.0，不可直接混入闭源或宽松协议源码** |
| **[ahmedkhaleel2004/gitdiagram](https://github.com/ahmedkhaleel2004/gitdiagram)** | 19.1k★ | MIT | 任意 GitHub 仓库生成交互 Mermaid 架构图与解说视频 | 点击模块快速跳转源码的轻量体验很好，但不支持本地实时改动对比 |

### B. 面向 AI Agent 的可视化 Skill 生态

| 仓库 | 星标（调研时） | License | 核心定位 | 对后续迭代的启发 |
| :--- | :---: | :---: | :--- | :--- |
| **[Agents365-ai/drawio-skill](https://github.com/Agents365-ai/drawio-skill)** | 11.1k★ | MIT | 代码/IaC 转架构图，支持 Diagram IR 中间表示、`diagramctl sync` 增量同步、漂移 Diff 与 HTML 导出 | **增量架构同步与漂移对比**机制很扎实，后续做“跨多个 Commit 架构演进时间线”时可重点参考 |
| **[tt-a1i/archify](https://github.com/tt-a1i/archify)** | 101.9k★ | Apache-2.0 | 把代码库、架构诊断、PR 走查生成交互式单页 HTML 图解（支持 10 种图类型） | “AI 判断语义结构 + 确定性渲染器画图”的双段式架构，防止大模型坐标幻觉 |
| **[nicobailon/visual-explainer](https://github.com/nicobailon/visual-explainer)** | 11.4k★ | MIT | 把终端输出、`/diff-review`、计划审计与状态机回放渲染为自包含交互 HTML | 状态机事件逐步回放交互、自包含离线 HTML 分享导出模式非常适合加入本工具的“导出分享报告”功能 |
| **[oh-my-mermaid/oh-my-mermaid](https://github.com/oh-my-mermaid/oh-my-mermaid)** | 3.4k★ | MIT | `/omm-scan` + `omm view` 扫描生成 `.omm/` 架构文档目录供人与 AI 共享 | 把分析产物持久化到 `.xray/` 供团队和 AI Agent 复用，是一个很好的演进方向 |
| **[zarazhangrui/codebase-to-course](https://github.com/zarazhangrui/codebase-to-course)** | 5.8k★ | 无 License | 面向 Vibe Coders 的交互式单页课程：数据流动画、术语气泡、左代码右白话翻译 | **交互降噪设计极佳**，可借鉴其术语气泡与数据流动画理念；**注意该仓库未声明开源协议，仅可参考交互思想，严禁复制其代码** |

### C. 本项目选用的前端与解析技术基座

- **前端拓扑画布**：[`@xyflow/react`](https://github.com/xyflow/xyflow)（MIT，39.2k★）+ `@dagrejs/dagre` 自动分层排版，主视图采用轻量 DOM + 动态 SVG 贝塞尔曲线实现零遮挡 `Layered DAG`。
- **静态解析引擎**：当前内置 TypeScript Compiler API（零原生编译依赖，稳定解析 `.ts/.tsx/.js/.jsx/.mjs/.cjs/.vue` 与 `tsconfig` 路径别名）；后续如需多语言或更大型工程，可按需引入 `sverweij/dependency-cruiser`（MIT，7.5k★）或 tree-sitter / `sem`。

---

## 4. 现有代码骨架与后续开发建议（AI 交接指南）

### 当前仓库结构
- `server/ast-parser.mjs`：解析 JS/TS/Vue 文件的导入边、组件/Hook/路由/函数/类型导出与能力特征；
- `server/module-grouper.mjs`：路径别名解析、按业务域与架构层聚合模块（含子目录拆分如 `core/memory`）并生成模块依赖图；
- `server/git-diff.mjs`：对比 Working Tree vs `HEAD` 或历史 Commit，计算实体级 Before/After 差异、BFS 上游波及半径并合成白话摘要；
- `server/ai-translator.mjs`：可选 OpenAI 兼容接口润色与哈希缓存；
- `server/index.mjs`：Express API 与 `fs.watch` + SSE 实时刷新；
- `src/components/LayeredSkeletonView.tsx`：默认三层泳道画布 + 动态 SVG 依赖曲线 + Focus & Dim；
- `src/components/ModuleInspector.tsx`：按需滑出的右侧抽屉（`对比` / `链路` / `文件` 三页签 + `业务 | 技术` 视角切换）。

### 建议的下一步迭代方向（按优先级）
1. **持久化项目理解快照（`.xray/` 缓存）**：类似 `oh-my-mermaid` / `CodeBoarding`，把 AI 生成的模块职责与历史对比缓存到项目本地，避免每次打开重复分析与消耗 Token。
2. **大仓库自动聚类与语义折叠**：当单个仓库超过 20 个模块或单个文件夹超过 30 个文件时，引入基于导入密度的自动二级聚类，保证首屏始终清晰。
3. **跨 Commit 动画走查 / 一键导出离线 HTML 报告**：借鉴 `visual-explainer` / `archify`，支持把某次改动的骨架和改前/改后对比导出为单文件 HTML 发给协作者。
4. **多语言扩展**：通过 `tree-sitter` 或可选集成 `sem` 支持 Python / Go / Rust 仓库。
5. **自定义模块规则（`.xray.json`）**：允许用户在目标项目根目录放一份简短配置，自定义业务模块名称与分组规则。
