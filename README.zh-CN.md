# MangaCanvas

[![CI](https://github.com/Duanjianhuax/mangacanvas/actions/workflows/ci.yml/badge.svg)](https://github.com/Duanjianhuax/mangacanvas/actions/workflows/ci.yml)
![React](https://img.shields.io/badge/React-18-61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-5.6-3178C6)
![React Flow](https://img.shields.io/badge/React_Flow-12-FF0072)
![Node](https://img.shields.io/badge/Node.js-%E2%89%A522-339933)
![License](https://img.shields.io/badge/License-MIT-yellow)

[English](README.md) | 简体中文

> 一个以**无限画布**为核心的 AIGC 创作工作台：节点式工作流、端口级类型校验、拓扑执行、SSE 进度回写、Revision 版本快照。


![空闲画布 → 点运行 → 全部节点完成](docs/screenshots/demo.gif)

点一次运行：文本 → LLM 分镜 → 文生图 → 输出，进度条和产物沿一条 SSE 回写到节点。


## 这段是什么

MangaCanvas 是一个「先画图，再执行」的 AI 生产工具。你把文本、LLM、文生图、图生视频、TTS 拖到画布上，用端口连起来，点运行，节点会实时亮起进度条并把产物回写到节点上。

它不是流程管理后台，**画布本身就是产品**：节点系统、端口类型系统、连线校验、撤销重做、版本快照、画布状态对外暴露，都是自研的一层。

## 现状（诚实标注）

**做到哪里：P0-1 骨架 + P0-3 运行链路已完成并逐项验证；P0-2 的画布交互增强、P1 的网关 / MCP / 资产、P2 的协同都还没开始。**

| 已实现 | 说明 |
| --- | --- |
| 无限画布：平移 / 缩放 / 框选 / 多选 / 网格吸附 / 迷你地图 | React Flow v12 上自封装，非默认组件直接拼；这里的吸附指网格对齐（`snapToGrid`），不是拖动时的对齐参考线 |
| 6 类节点（文本 / LLM / 文生图 / 图生视频 / TTS / 输出）+ 端口类型着色 | 节点规格集中在 `shared/types.ts`，前端 / 服务端 / 未来 MCP 共用 |
| 连线校验：端口类型不匹配、自连、环 | 前端即时提示 + 服务端写入时再校验一次（`unknown_port` / `cycle_detected`） |
| 撤销 / 重做 | 命令式历史栈，400ms 合并窗口，上限 100 步 |
| 自动保存 + revision 乐观锁 + 409 对齐重试 | 800ms 防抖，冲突后对齐 revision 重试一次 |
| 版本快照与回滚 | 滚动保留 50 个 |
| 拓扑执行 | Kahn 拓扑序，有环直接 400 拒绝；`run / task / run_event` 三表与画布表隔离 |
| 单条 SSE 回写 | 一条 `GET /runs/:id/events` 推 6 类事件，进度 / 失败原因 / 产物落到节点；支持 `Last-Event-ID` 续传与单节点重试 |
| mock provider | 6 类节点都有确定性产出（含服务端生成的 SVG 占位图），不接任何付费模型 |

| 还没做（按原计划顺序） | 状态 |
| --- | --- |
| 分组（parent node）+ 组内拖动 | 🚧 未开始（P0-2） |
| 对齐参考线（拖动时出现的吸附引导线）、右键菜单、Inspector 参数联动预览 | 🚧 未开始（P0-2）；上面写的“网格吸附”是另一回事，参考线没做 |
| 节点虚拟化 / 500 节点性能验收 | 🚧 未开始（P0-2 后半） |
| 统一模型网关（多 Provider、路由、限流、成本归集） | 🚧 未开始（P1） |
| 画布结构化 schema + MCP 工具（读 / 批量建 / 改） | 🚧 未开始（P1） |
| 素材资产：分片上传、对象存储、缩略图与版本 | 🚧 未开始（P1） |
| 多人协同（Yjs CRDT） | 🚧 未开始（P2） |

> 生成能力当前为 **mock 占位**，不接任何付费模型。这里**没有** provider 抽象层：执行逻辑集中在 `server/runner.ts` 的 `mockGenerate(node, upstreamText)` 一个函数里，换真实模型就是替换这个函数，做法见下方「怎么把 mock 换成真实模型」。

## 这个仓库当前是什么状态

- 可运行、可复现：`npm install` → `npm run dev` 起来就是一屏能连能跑画布；`npm run smoke` 13 项回归全绿。
- 可讲清楚边界：上面两张表就是"做了什么 / 没做什么"，没有把 P1 的能力写成已完成。
- **开发暂停在 P0-3 之后**，恢复时的顺序是：P0-2（分组 → 右键菜单 → Inspector 参数联动预览 → 节点虚拟化）→ P1（网关 → MCP → 资产）→ P2（CRDT）。

## 快速开始

需要 Node.js ≥ 22（使用内置 `node:sqlite`，无需安装数据库）。

```bash
npm install
npm run dev          # api :8787 + web :5173
```

打开 http://localhost:5173 —— 首次启动会自动写入一张演示画布（4 节点 3 连线）。

快捷键：

| 操作 | 快捷键 |
| --- | --- |
| 撤销 / 重做 | `⌘/Ctrl + Z` / `⇧ + Z` |
| 立即保存 | `⌘/Ctrl + S` |
| 删除选中 | `Delete` / `Backspace` |
| 框选 | 拖拽空白处（按住 `Shift` 追加多选） |
| 新建文本节点 | 双击空白处 |

## 验证

```bash
npm run typecheck    # 前后端类型检查
npm run build        # 前端产物
npm run smoke        # 接口回归（需 api 正在运行）
```

`npm run smoke` 现在跑 **13 项**：健康检查、画布读取、过期 revision 被 409 拒绝、正常保存递增版本、非法连线被服务端拒绝、版本快照落库，以及 P0-3 的链路——启动一次运行、等任务收敛到 succeeded、SSE 回放里能读到 `run.started` / `node.succeeded` 且每帧带自增 `id:`。

## 怎么把 mock 换成真实模型

所有节点产出都来自 `server/runner.ts` 的一个函数：

```ts
function mockGenerate(node: CanvasNode, upstreamText: string): MockResult
// MockResult = { text?: string; previewUrl?: string }
```

最小改法：

1. 在函数里按 `node.type` 换成真实调用，返回 `{ text }` 或 `{ previewUrl }`。文本类（LLM 分镜、TTS 文案、输出透传）可以同步返回。
2. 图像和视频一般是「先提交、再轮询」，这时把这段执行体改成「提交拿 taskId → 轮询状态 → 写回产物」。`task` 表已有 `state / progress` 字段，`run_event` 已有 `node.progress` 事件，不需要改协议。
3. 密钥只从环境变量读，不要进代码。`.env` 已在 `.gitignore` 里，变量名参考 `.env.example`。
4. 换完跑 `npm run smoke`。13 项回归断言的是协议行为（事件类型、状态收敛、`Last-Event-ID` 回放），不依赖产出内容，换 provider 不会挂。

还没做的部分：没有统一的 provider 抽象，也没有多供应商路由、限流、成本归集，这些在原计划的 P1 里。

## 接口一览（当前实现）

| 方法 / 路径 | 作用 |
| --- | --- |
| `GET /api/health` | 存活检查，返回已注册节点类型数 |
| `GET /api/canvas` · `PUT /api/canvas` | 读画布 / 存画布（带 `revision`，过期返回 409 `revision_conflict`） |
| `GET /api/canvas/versions` · `POST /api/canvas/versions/:seq/restore` | 版本列表 / 回滚到某个快照 |
| `POST /api/canvas/run` | 按拓扑序启动一次运行，可带 `nodeIds` 只跑子集；有环返回 400 `cycle_detected` |
| `GET /api/runs/latest` · `GET /api/runs/:id` | 最近一次运行 / 指定运行详情（含每个节点的 state、progress、error） |
| `POST /api/runs/:id/retry/:nodeId` | 单节点重试（仅 `retryable` 的失败可重试） |
| `GET /api/runs/:id/events` | SSE：`run.started` / `node.queued` / `node.progress` / `node.succeeded` / `node.failed` / `run.finished`，支持 `Last-Event-ID` |

## 技术栈

| 层 | 选型 | 版本 | 在这里干什么 |
| --- | --- | --- | --- |
| UI | React | 18.3 | 画布外壳、节点卡片、Inspector |
| 语言 | TypeScript | 5.6（`strict`） | 两套 tsconfig：web 带 DOM lib、server 不带，分别类型检查 |
| 画布引擎 | React Flow（`@xyflow/react`） | 12.3 | 平移 / 缩放 / 框选、handle、连线；在它之上自封装，不是默认组件直接拼 |
| 状态 | Zustand + Immer | 4.5 / 10 | 画布 store 与命令式撤销重做历史栈 |
| 构建 | Vite + `@vitejs/plugin-react` | 5.4 / 4.3 | 开发服务与生产产物 |
| 运行时 | Node.js | ≥22 | 要用内置的 `node:sqlite` |
| HTTP | Express + cors | 4.21 | 画布读写、运行编排、SSE 端点 |
| 存储 | `node:sqlite`（Node 内置） | — | 运行时表 + 画布表 + 版本表；手写预编译语句，没有 ORM |
| 实时 | SSE（`text/event-stream`） | — | 一次运行一条流，支持 `Last-Event-ID` 续传 |
| 开发工具 | tsx、concurrently、cross-env | 4.19 / 9.1 / 7.0 | 直接在 Node 上跑 TS、前后端一起起 |
| CI | GitHub Actions | — | `typecheck`（两套 tsconfig）→ `build` → 13 项 `smoke` |

**没有用**的：数据库服务、ORM、状态机库、WebSocket。每一个的理由都在下面的设计取舍里。

## 架构

一次运行的完整链路：

```mermaid
sequenceDiagram
    participant UI as Canvas UI
    participant API as Express API (server/)
    participant DB as node:sqlite
    participant R as runner.ts

    UI->>API: PUT /api/canvas（带 revision）
    API->>DB: 乐观锁校验，过期返回 409
    UI->>API: POST /api/canvas/run
    API->>DB: Kahn 拓扑排序 → 写 run + task
    API-->>UI: runId
    UI->>API: GET /api/runs/:id/events（SSE）
    loop 按拓扑序逐节点
        R->>DB: 写 task state / progress
        R-->>UI: node.progress → node.succeeded
    end
    R->>DB: run.finished
```

代码结构：

```
shared/types.ts      # 节点规格、端口、校验、错误码 —— 前后端 + 未来 MCP 的唯一真相源
server/              # Express + node:sqlite：画布读写、乐观锁、版本快照、服务端校验
src/canvas/          # 画布层：store(历史栈)、节点/边组件、Inspector
src/App.tsx          # 外壳：工具栏、版本弹层、快捷键
scripts/smoke.ts     # 接口回归
```

数据模型演进路线：`node:sqlite` → PostgreSQL（Repository 层已隔离，迁移只改 `server/db.ts`）。

## 设计取舍

- **为什么用 React Flow 做 DOM 节点而不是自研 canvas**：DOM 节点白拿文本编辑、图片解码缓存、无障碍；canvas 只在"海量缩略图池"里更划算。混合而非二选一。
- **运行时状态不进撤销栈**：`run` 状态挂在节点 data 上但不参与历史快照，否则 Ctrl+Z 会把进度条撤回去。
- **连线校验放两头**：前端即时提示，服务端在写入时再校验一次，防止被绕过写入非法 DAG。
- **409 当前是 last-write-wins**：本地内容优先，只对齐 revision 后重试一次。真正的合并留给 P2 的 CRDT。
- **节点尺寸自己测，不等渲染器**：React Flow 靠 `ResizeObserver` + `requestAnimationFrame` 发现节点尺寸，这两个机制在部分嵌入式 / 无头渲染器里不触发，节点会一直停在 `visibility:hidden`，`fitView` 也变成空操作。这里改成节点卡片自己上报 `offsetWidth/offsetHeight` 并写回 `width/height`，再显式触发一次 handle 边界计算，画布不再依赖帧循环。
- **运行态与文档态分开存**：`run / task / run_event` 三张表独立于 `canvas`，跑完一次不改画布 revision，撤销栈也不会被进度事件污染。

## License

MIT
