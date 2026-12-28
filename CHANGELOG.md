# Changelog

Notable changes are recorded here. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versioning follows [SemVer](https://semver.org/).

## [0.1.0] - 2026-12-29

First public snapshot. Development is paused after P0-3 — see the status tables in the README for exactly what is and is not built.

### Added

- Infinite canvas on React Flow v12 with our own wrappers: pan, zoom, box-select, multi-select, grid snapping, minimap.
- Node system with 6 types (text / LLM / text-to-image / image-to-video / TTS / output) and colour-coded port kinds; all specs centralised in `shared/types.ts` for web, server and a future MCP layer.
- Port-level edge validation — kind mismatch, self-loop, cycle — checked both in the UI and again on server write (`port_kind_mismatch` / `cycle_detected`).
- Command-style undo / redo: 400 ms merge window, 100-step cap.
- Autosave with 800 ms debounce, revision-based optimistic locking, and one align-and-retry on 409 `revision_conflict`.
- Version snapshots with rollback, rolling window of 50.
- Topological execution (Kahn); a cycle is rejected with 400. `run / task / run_event` tables are kept separate from the canvas table.
- One SSE stream, `GET /api/runs/:id/events`, carrying 6 event types, with `Last-Event-ID` resume and per-node retry.
- Mock provider covering all 6 node types with deterministic output, including server-rendered SVG placeholders.
- `npm run smoke`: 13-check API regression, executed in CI on every push to `main`.
- `.env.example`, plus a "replace the mock with a real model" section in the README.

### Changed

- README states the current boundary explicitly: P0-1 / P0-3 done, P0-2 / P1 / P2 not started, development paused after P0-3.
- Lockfile resolved against the official npm registry instead of a mirror.
- English README is now the default (`README.md`); Chinese moved to `README.zh-CN.md`.
- `package.json` declares `engines.node >= 22` and repository / license metadata.

### Fixed

- README no longer describes a `submit / poll / cancel` provider interface that does not exist in the code — execution is a single `mockGenerate(node, upstreamText)` function.
- "Snapping" in the README clarified as grid alignment (`snapToGrid`), not drag-time alignment guides.

### Notes

- No paid model integration. No provider abstraction, multi-vendor routing, rate limiting or cost attribution yet — those are part of the original P1 plan.
- No git tag cut for this version.
