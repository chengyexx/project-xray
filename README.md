# Project X-Ray · 项目骨架与模块变更透视台

面向**少看代码 / Vibe Coding 开发者**的项目结构副屏：把繁杂的文件树折叠成清晰的功能积木，并用**模块级「改前 vs 改后」大白话对比**代替满屏代码 Diff。

## 核心功能

1. **项目骨架可视化**：基于 TypeScript AST 与 `tsconfig` 路径别名静态解析本地 JS/TS/React/Vue/Node 项目，将文件自动聚合成功能积木画布（页面与路由、界面组件、状态与逻辑、接口服务、数据结构等）并画出依赖流向。
2. **模块级改前 vs 改后（默认零代码）**：对比 Git 工作区未提交改动（`Working Tree vs HEAD`）或任意历史 Commit，提取改前/改后实体差异与上游波及范围（Blast Radius），无 API Key 也能生成结构化大白话对比。
3. **可选 AI 语义翻译官**：在右上角填入 OpenAI 兼容接口（Base URL + Key + Model），可将静态分析出的模块差异一键润色成更口语化的说明与自测提示。
4. **实时监听**：接入本地目录监听（SSE），当旁边的 AI 编辑器修改文件时，画布自动更新并高亮最新受影响积木。

## 启动方式

```bash
npm install
npm run build
npm start
```

启动后访问 `http://localhost:4321`（开发模式可运行 `npm run dev`，前端在 `http://localhost:5173`）。

## 调研与设计文档

- 技术范式、竞品分析、可视化 Agent Skill 生态调研及后续开发交接建议见：[docs/RESEARCH.md](./docs/RESEARCH.md)
