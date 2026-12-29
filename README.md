# MangaCanvas

[![CI](https://github.com/Duanjianhuax/mangacanvas/actions/workflows/ci.yml/badge.svg)](https://github.com/Duanjianhuax/mangacanvas/actions/workflows/ci.yml)
![React](https://img.shields.io/badge/React-18-61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-5.6-3178C6)
![React Flow](https://img.shields.io/badge/React_Flow-12-FF0072)
![Node](https://img.shields.io/badge/Node.js-%E2%89%A522-339933)
![License](https://img.shields.io/badge/License-MIT-yellow)

English | [简体中文](README.zh-CN.md)

> An **infinite-canvas** workbench for AIGC production: node-based workflows, port-level type checking, topological execution, SSE progress write-back, revision snapshots.

![idle canvas → run → every node completed](docs/screenshots/demo.gif)

One click on run: text → LLM storyboard → text-to-image → output. Progress and artifacts are written back onto the nodes over a single SSE stream.


## What this is

MangaCanvas is a "draw the graph first, then execute it" tool for AI production. You drag text, LLM, text-to-image, image-to-video and TTS nodes onto the canvas, wire them through typed ports, hit run, and each node lights up with live progress while its artifact is written back.

It is not a workflow admin panel. **The canvas is the product**: the node system, the port type system, edge validation, undo/redo, version snapshots and the canvas state exposed over HTTP are all built here rather than assembled from a ready-made editor.

## Status (stated honestly)

**Where it stands: P0-1 (skeleton) and P0-3 (run pipeline) are done and verified item by item. P0-2 (canvas interaction polish), P1 (model gateway / MCP / assets) and P2 (collaboration) have not started.**

| Implemented | Notes |
| --- | --- |
| Infinite canvas: pan / zoom / box-select / multi-select / grid snapping / minimap | Built on React Flow v12 with our own wrappers, not default components glued together. "Snapping" here means grid alignment (`snapToGrid`), not the alignment guides you get while dragging |
| 6 node types (text / LLM / text-to-image / image-to-video / TTS / output) with colour-coded ports | Node specs live in `shared/types.ts`, shared by web, server and a future MCP layer |
| Edge validation: port kind mismatch, self-loop, cycle | Immediate feedback in the UI plus a second check on server write (`unknown_port` / `cycle_detected`) |
| Undo / redo | Command-style history stack, 400 ms merge window, capped at 100 steps |
| Autosave + revision optimistic lock + 409 align-and-retry | 800 ms debounce; on conflict, align to the server revision and retry once |
| Version snapshots and rollback | Rolling window of 50 |
| Topological execution | Kahn ordering; a cycle is rejected with 400. `run / task / run_event` tables are kept separate from the canvas table |
| Single SSE write-back | One `GET /runs/:id/events` stream carries 6 event types; progress, failure reason and artifacts land on the nodes. Supports `Last-Event-ID` resume and per-node retry |
| Mock provider | All 6 node types produce deterministic output (including server-generated SVG placeholders). No paid model is called |

| Not built yet (in original order) | Status |
| --- | --- |
| Grouping (parent node) + dragging inside a group | 🚧 Not started (P0-2) |
| Alignment guides (the snap lines shown while dragging), context menu, live preview in the Inspector | 🚧 Not started (P0-2). The "grid snapping" listed above is a different feature; the guides are not implemented |
| Node virtualization / 500-node performance sign-off | 🚧 Not started (second half of P0-2) |
| Unified model gateway (multi-provider, routing, rate limiting, cost attribution) | 🚧 Not started (P1) |
| Structured canvas schema + MCP tools (read / bulk create / update) | 🚧 Not started (P1) |
| Asset pipeline: chunked upload, object storage, thumbnails, versions | 🚧 Not started (P1) |
| Multiplayer editing (Yjs CRDT) | 🚧 Not started (P2) |

> Generation is currently a **mock placeholder**; no paid model is wired in. There is **no** provider abstraction layer: execution lives in a single function, `mockGenerate(node, upstreamText)` in `server/runner.ts`. Swapping in a real model means replacing that function — see "Replacing the mock with a real model" below.

## What state this repository is in

- Runs and reproduces: `npm install` then `npm run dev` gives you a canvas you can wire up and execute. `npm run smoke` runs 13 regression checks, all green.
- States its own boundaries: the two tables above are the "done / not done" list. Nothing from P1 is described as finished.
- **Development is paused after P0-3.** The resume order is P0-2 (grouping → context menu → live Inspector preview → node virtualization) → P1 (gateway → MCP → assets) → P2 (CRDT).

## Quick start

Requires Node.js ≥ 22 (it uses the built-in `node:sqlite`, so no database to install).

```bash
npm install
npm run dev          # api :8787 + web :5173
```

Open http://localhost:5173. The first start seeds a demo canvas (4 nodes, 3 edges).

Keyboard shortcuts:

| Action | Shortcut |
| --- | --- |
| Undo / redo | `⌘/Ctrl + Z` / `⇧ + Z` |
| Save now | `⌘/Ctrl + S` |
| Delete selection | `Delete` / `Backspace` |
| Box select | Drag on empty canvas (hold `Shift` to add to the selection) |
| New text node | Double-click empty canvas |

## Verification

```bash
npm run typecheck    # type check for web and server
npm run build        # web bundle
npm run smoke        # API regression (requires the api to be running)
```

`npm run smoke` currently runs **13 checks**: health, canvas read, a stale revision rejected with 409, a normal save bumping the version, an illegal edge rejected server-side, version snapshots persisted — plus the P0-3 path: start a run, wait for tasks to converge to `succeeded`, and confirm the SSE replay contains `run.started` / `node.succeeded` with an auto-incrementing `id:` on every frame.

## Replacing the mock with a real model

Every node's output comes from one function in `server/runner.ts`:

```ts
function mockGenerate(node: CanvasNode, upstreamText: string): MockResult
// MockResult = { text?: string; previewUrl?: string }
```

The minimal change:

1. Switch on `node.type` and call the real service, returning `{ text }` or `{ previewUrl }`. Text outputs (LLM storyboard, TTS copy, output pass-through) can return synchronously.
2. Image and video are usually submit-then-poll. Rewrite that body as "submit and get a taskId → poll status → write the artifact back". The `task` table already has `state / progress`, and `run_event` already emits `node.progress`, so the protocol does not change.
3. Read secrets from environment variables only. `.env` is already in `.gitignore`; see `.env.example` for names.
4. Run `npm run smoke`. The 13 checks assert protocol behaviour (event types, state convergence, `Last-Event-ID` replay) and do not depend on artifact content, so swapping the provider will not break them.

Still missing: a unified provider abstraction, multi-vendor routing, rate limiting and cost attribution. Those are part of the original P1 plan.

## API surface (current)

| Method / path | Purpose |
| --- | --- |
| `GET /api/health` | Liveness check; returns the number of registered node types |
| `GET /api/canvas` · `PUT /api/canvas` | Read / save the canvas (carries `revision`; a stale one returns 409 `revision_conflict`) |
| `GET /api/canvas/versions` · `POST /api/canvas/versions/:seq/restore` | List versions / roll back to a snapshot |
| `POST /api/canvas/run` | Start a run in topological order; accepts `nodeIds` to run a subset. A cycle returns 400 `cycle_detected` |
| `GET /api/runs/latest` · `GET /api/runs/:id` | Latest run / a specific run (including each node's state, progress, error) |
| `POST /api/runs/:id/retry/:nodeId` | Retry a single node (only `retryable` failures) |
| `GET /api/runs/:id/events` | SSE: `run.started` / `node.queued` / `node.progress` / `node.succeeded` / `node.failed` / `run.finished`, with `Last-Event-ID` support |

## Tech stack

| Layer | Choice | Version | What it does here |
| --- | --- | --- | --- |
| UI | React | 18.3 | Canvas shell, node cards, Inspector |
| Language | TypeScript | 5.6 (`strict`) | Two tsconfigs — web with DOM libs, server without — type-checked separately |
| Canvas engine | React Flow (`@xyflow/react`) | 12.3 | Pan / zoom / box-select, handles, edges; wrapped rather than assembled from default components |
| State | Zustand + Immer | 4.5 / 10 | Canvas store and the command-style undo / redo history stack |
| Build | Vite + `@vitejs/plugin-react` | 5.4 / 4.3 | Dev server and production bundle |
| Runtime | Node.js | ≥22 | Required for the built-in `node:sqlite` |
| HTTP | Express + cors | 4.21 | Canvas read/write, run orchestration, the SSE endpoint |
| Storage | `node:sqlite` (Node built-in) | — | Runtime tables plus canvas and version tables; hand-written prepared statements, no ORM |
| Realtime | SSE (`text/event-stream`) | — | One stream per run, with `Last-Event-ID` resume |
| Dev tooling | tsx, concurrently, cross-env | 4.19 / 9.1 / 7.0 | Run TypeScript directly on Node, start api and web together |
| CI | GitHub Actions | — | `typecheck` (both tsconfigs) → `build` → 13-check `smoke` |

Deliberately absent: a database server, an ORM, a state machine library, WebSocket. Each has a reason in the design trade-offs below.

## Architecture

One run, end to end:

```mermaid
sequenceDiagram
    participant UI as Canvas UI
    participant API as Express API (server/)
    participant DB as node:sqlite
    participant R as runner.ts

    UI->>API: PUT /api/canvas (with revision)
    API->>DB: optimistic lock check, 409 if stale
    UI->>API: POST /api/canvas/run
    API->>DB: Kahn order → run + task rows
    API-->>UI: runId
    UI->>API: GET /api/runs/:id/events (SSE)
    loop each node in topological order
        R->>DB: task state / progress
        R-->>UI: node.progress → node.succeeded
    end
    R->>DB: run.finished
```

Code layout:

```
shared/types.ts      # node specs, ports, validation, error codes — single source of truth for web, server and future MCP
server/              # Express + node:sqlite: canvas read/write, optimistic locking, version snapshots, server-side validation
src/canvas/          # canvas layer: store (history stack), node/edge components, Inspector
src/App.tsx          # shell: toolbar, version dialog, shortcuts
scripts/smoke.ts     # API regression
```

Data model roadmap: `node:sqlite` → PostgreSQL (the repository layer is already isolated; a migration only touches `server/db.ts`).

## Design trade-offs

- **Why React Flow with DOM nodes instead of a custom canvas**: DOM nodes get text editing, image decode caching and accessibility for free; a raw canvas only wins in "huge thumbnail pools". Mixed approach, not either/or.
- **Runtime state stays out of the undo stack**: `run` state hangs off node data but is not part of history snapshots, otherwise Ctrl+Z would rewind a progress bar.
- **Edge validation on both ends**: the UI gives instant feedback, the server validates again on write so an invalid DAG cannot be persisted by bypassing the UI.
- **409 is last-write-wins for now**: local content wins, we align to the server revision and retry once. Real merging is left to the P2 CRDT work.
- **Nodes measure themselves instead of waiting for the renderer**: React Flow discovers node size through `ResizeObserver` + `requestAnimationFrame`. In some embedded or headless renderers neither fires, so nodes stay at `visibility:hidden` and `fitView` becomes a no-op. Here each node card reports its own `offsetWidth/offsetHeight` back into `width/height`, and handle bounds are recomputed explicitly, so the canvas no longer depends on a frame loop.
- **Runtime state and document state are stored separately**: `run / task / run_event` are independent of `canvas`; finishing a run does not bump the canvas revision, and progress events never pollute the undo stack.

## License

MIT
