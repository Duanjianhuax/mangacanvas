# MangaCanvas · AI 漫剧无限画布

> 以**无限画布**为核心的 AIGC 创作工作台：节点式工作流、端口级类型校验、拓扑执行、SSE 进度回写、Revision 版本快照。

[English](./README.md) · 中文

## 这是什么

一个"先画图，再执行"的 AI 生产工具。把文本、LLM、文生图、图生视频、TTS 拖上画布，用端口连起来，点运行，节点实时亮进度条并把产物回写到节点上。

它不是流程管理后台——**画布本身就是产品**：节点系统、端口类型系统、连线校验、撤销重做、版本快照都是自研的一层，不是套个默认组件。

![画布](docs/screenshots/canvas.png)

## 当前进度（诚实标注）

| 能力 | 状态 |
| --- | --- |
| 无限画布：平移 / 缩放 / 框选 / 多选 / 吸附 / 迷你地图 | ✅ 已实现 |
| 6 类节点（文本 / LLM / 文生图 / 图生视频 / TTS / 输出）+ 端口类型着色 | ✅ 已实现 |
| 连线校验：类型不匹配拒绝、自连拒绝、环检测 | ✅ 前后端双重校验 |
| 撤销 / 重做（命令式历史栈 + 400ms 合并窗口） | ✅ 已实现 |
| 自动保存（800ms 防抖）+ revision 乐观锁 + 409 冲突处理 | ✅ 已实现 |
| 版本快照与回滚（滚动保留 50 个） | ✅ 已实现 |
| 拓扑执行 + SSE 进度回写 | 🚧 P0-3，`RunState` 契约已预留 |
| 统一模型网关（多 Provider / 限流 / 成本归集） | 🚧 P1 |
| MCP：把画布暴露给 AI Agent | 🚧 P1 |
| 多人协同（Yjs CRDT） | 🚧 P2 |

> 生成能力当前为 **mock 占位**，不接任何付费视频模型。Provider 接口按 `submit / poll / cancel` 预留，接真实供应商只需换实现。

## 快速开始

需要 Node.js ≥ 22（使用内置 `node:sqlite`，无需单独装数据库）。

```bash
npm install
npm run dev        # api :8787 + web :5173
```

打开 http://localhost:5173，首次启动自动写入一张演示画布（4 节点 3 连线）。

| 操作 | 快捷键 |
| --- | --- |
| 撤销 / 重做 | `⌘/Ctrl + Z` / `⇧ + Z` |
| 立即保存 | `⌘/Ctrl + S` |
| 删除选中 | `Delete` / `Backspace` |
| 框选 | 拖拽空白处（`Shift` 追加多选） |
| 新建文本节点 | 双击空白处 |

## 验证

```bash
npm run typecheck    # 前后端类型检查
npm run build        # 前端产物
npm run smoke        # 接口回归（需 api 正在运行）
```

`npm run smoke` 覆盖：健康检查、画布读取、过期 revision 被 409 拒绝、正常保存递增版本、非法连线被服务端拒绝、版本快照落库。

## 架构

```
shared/types.ts      # 节点规格、端口、校验、错误码 —— 前后端 + 未来 MCP 的唯一真相源
server/              # Express + node:sqlite：画布读写、乐观锁、版本快照、服务端校验
src/canvas/          # 画布层：store（历史栈）、节点/边组件、Inspector
src/App.tsx          # 外壳：工具栏、版本弹层、快捷键
scripts/smoke.ts     # 接口回归
```

数据模型演进：`node:sqlite` → PostgreSQL（仓储层已隔离，迁移只动 `server/db.ts`）。

## 设计取舍

- **DOM 节点而非自研 canvas**：DOM 白拿文本编辑、图片解码缓存、无障碍；canvas 只在"海量缩略图池"更划算，混合而非二选一。
- **运行时状态不进撤销栈**：`run` 挂在节点 data 上但不参与历史快照，否则 Ctrl+Z 会把进度条撤回去。
- **连线校验放两头**：前端即时提示，服务端写入时再校验，防止绕过前端写进非法 DAG。
- **409 目前是 last-write-wins**：本地内容优先，对齐 revision 后重试一次；真正的合并留给 P2 的 CRDT。

## License

MIT
