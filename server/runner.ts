/**
 * Mock execution engine + SSE hub.
 *
 * Deliberately single-threaded and in-process: the point of this stage is the *protocol*
 * (topological order, per-node state machine, event stream with replay), not throughput.
 * Swapping in BullMQ + real providers later only replaces `executeRun` and `mockGenerate`.
 */
import { randomUUID } from 'node:crypto';
import { db } from './db.ts';
import {
  NODE_SPECS,
  missingRequiredPorts,
  type CanvasDoc,
  type CanvasEdge,
  type CanvasNode,
  type NodeType,
} from '../shared/types.ts';

db.exec(`
  CREATE TABLE IF NOT EXISTS run (
    id          TEXT PRIMARY KEY,
    canvas_id   TEXT NOT NULL,
    status      TEXT NOT NULL,
    node_ids    TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    finished_at TEXT
  );

  CREATE TABLE IF NOT EXISTS task (
    id          TEXT PRIMARY KEY,
    run_id      TEXT NOT NULL,
    node_id     TEXT NOT NULL,
    state       TEXT NOT NULL,
    progress    INTEGER NOT NULL DEFAULT 0,
    attempts    INTEGER NOT NULL DEFAULT 1,
    result      TEXT,
    error       TEXT,
    updated_at  TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_task_run ON task(run_id);

  CREATE TABLE IF NOT EXISTS run_event (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id     TEXT NOT NULL,
    type       TEXT NOT NULL,
    data       TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_run_event ON run_event(run_id, id);
`);

export type RunStatus = 'running' | 'succeeded' | 'failed' | 'canceled';

export interface RunInfo {
  id: string;
  canvasId: string;
  status: RunStatus;
  nodeIds: string[];
  createdAt: string;
  finishedAt?: string;
}

export interface RunEvent {
  id: number;
  type:
    | 'run.started'
    | 'node.queued'
    | 'node.progress'
    | 'node.succeeded'
    | 'node.failed'
    | 'run.finished';
  data: Record<string, unknown>;
}

/* --------------------------------- events -------------------------------- */

const subscribers = new Map<string, Set<(event: RunEvent) => void>>();

function emit(runId: string, type: RunEvent['type'], data: Record<string, unknown>): void {
  const info = db
    .prepare('INSERT INTO run_event (run_id, type, data, created_at) VALUES (?, ?, ?, ?)')
    .run(runId, type, JSON.stringify(data), new Date().toISOString());
  const event: RunEvent = { id: Number(info.lastInsertRowid), type, data };
  for (const fn of subscribers.get(runId) ?? []) fn(event);
}

export function subscribe(runId: string, fn: (event: RunEvent) => void): () => void {
  const set = subscribers.get(runId) ?? new Set();
  set.add(fn);
  subscribers.set(runId, set);
  return () => {
    set.delete(fn);
    if (!set.size) subscribers.delete(runId);
  };
}

/** Replay support for Last-Event-ID after a reconnect. */
export function eventsSince(runId: string, lastId: number): RunEvent[] {
  const rows = db
    .prepare('SELECT id, type, data FROM run_event WHERE run_id = ? AND id > ? ORDER BY id ASC LIMIT 500')
    .all(runId, lastId) as Array<{ id: number; type: RunEvent['type']; data: string }>;
  return rows.map((r) => ({ id: r.id, type: r.type, data: JSON.parse(r.data) as Record<string, unknown> }));
}

export function getRun(id: string): RunInfo | null {
  const row = db.prepare('SELECT * FROM run WHERE id = ?').get(id) as
    | { id: string; canvas_id: string; status: RunStatus; node_ids: string; created_at: string; finished_at: string | null }
    | undefined;
  if (!row) return null;
  return {
    id: row.id,
    canvasId: row.canvas_id,
    status: row.status,
    nodeIds: JSON.parse(row.node_ids) as string[],
    createdAt: row.created_at,
    finishedAt: row.finished_at ?? undefined,
  };
}

function setRunStatus(id: string, status: RunStatus): void {
  db.prepare('UPDATE run SET status = ?, finished_at = ? WHERE id = ?').run(
    status,
    status === 'running' ? null : new Date().toISOString(),
    id,
  );
}

/* ------------------------------- topo sort -------------------------------- */

export function topologicalOrder(nodes: CanvasNode[], edges: CanvasEdge[], only?: string[]): CanvasNode[] {
  const relevant = only ? new Set(only) : new Set(nodes.map((n) => n.id));
  const inGraph = nodes.filter((n) => relevant.has(n.id));
  const indegree = new Map<string, number>(inGraph.map((n) => [n.id, 0]));
  const downstream = new Map<string, string[]>();

  for (const edge of edges) {
    if (!relevant.has(edge.source) || !relevant.has(edge.target)) continue;
    indegree.set(edge.target, (indegree.get(edge.target) ?? 0) + 1);
    const list = downstream.get(edge.source) ?? [];
    list.push(edge.target);
    downstream.set(edge.source, list);
  }

  const ready = inGraph.filter((n) => (indegree.get(n.id) ?? 0) === 0).map((n) => n.id);
  const order: CanvasNode[] = [];
  const byId = new Map(inGraph.map((n) => [n.id, n]));

  while (ready.length) {
    const id = ready.shift()!;
    order.push(byId.get(id)!);
    for (const next of downstream.get(id) ?? []) {
      const left = (indegree.get(next) ?? 0) - 1;
      indegree.set(next, left);
      if (left === 0) ready.push(next);
    }
  }

  if (order.length !== inGraph.length) {
    throw new Error('画布存在环，无法执行');
  }
  return order;
}

/* ------------------------------ mock provider ----------------------------- */

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function svgDataUri(params: Record<string, string | number>, kind: 'image' | 'video'): string {
  const ratio = String(params.ratio ?? params.duration ? (params.ratio ?? '16:9') : '16:9');
  const [rw, rh] = ratio.split(':').map(Number);
  const w = 640;
  const h = Math.round((w * (rh || 9)) / (rw || 16));
  const seed = Number(params.seed ?? 42);
  const hues = [seed % 360, (seed * 7) % 360];
  const title = kind === 'image' ? 'mock · 文生图' : `mock · 图生视频 ${String(params.duration ?? 5)}s`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
<stop offset="0%" stop-color="hsl(${hues[0]} 70% 45%)"/>
<stop offset="100%" stop-color="hsl(${hues[1]} 80% 32%)"/>
</linearGradient></defs>
<rect width="100%" height="100%" fill="url(#g)"/>
<g fill="#ffffff" opacity="0.9" font-family="system-ui,sans-serif">
<text x="28" y="${h - 46}" font-size="26" font-weight="600">${title}</text>
<text x="28" y="${h - 18}" font-size="17" opacity="0.75">seed ${seed} · ${ratio} · mock 占位，未调用真实模型</text>
</g></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

interface MockResult {
  previewUrl?: string;
  text?: string;
}

function mockGenerate(node: CanvasNode, upstreamText: string): MockResult {
  const params = node.data.params ?? {};
  switch (node.type as NodeType) {
    case 'text':
      return { text: String(params.body ?? '') };
    case 'llm':
      return {
        text: `[mock-${String(params.model ?? 'small')}] ${String(params.system ?? '')}\n\n${upstreamText || '（上游无文本）'}\n\n分镜：1) 雨夜街角 2) 推门 3) 书架特写 4) 回眸`,
      };
    case 'image-gen':
      return { previewUrl: svgDataUri(params, 'image') };
    case 'video-gen':
      return { previewUrl: svgDataUri(params, 'video') };
    case 'tts':
      return { text: `[mock-tts] ${String(params.voice ?? 'female')} · 约 ${Math.max(2, upstreamText.length / 6).toFixed(1)}s` };
    case 'output':
      return { text: upstreamText };
    default:
      return { text: '[mock] 已执行' };
  }
}

/* -------------------------------- executor -------------------------------- */

const FAIL_RATE = Number(process.env.MOCK_FAIL_RATE ?? 0);

function upstreamText(node: CanvasNode, nodes: CanvasNode[], edges: CanvasEdge[], results: Map<string, MockResult>): string {
  const sources = edges.filter((e) => e.target === node.id).map((e) => results.get(e.source)?.text ?? '');
  return sources.filter(Boolean).join('\n');
}

export function startRun(canvas: CanvasDoc, only?: string[]): RunInfo {
  const order = topologicalOrder(canvas.nodes, canvas.edges, only);
  const id = `r_${randomUUID().slice(0, 8)}`;
  const nodeIds = order.map((n) => n.id);
  const createdAt = new Date().toISOString();

  db.prepare('INSERT INTO run (id, canvas_id, status, node_ids, created_at) VALUES (?, ?, ?, ?, ?)').run(
    id,
    canvas.id,
    'running',
    JSON.stringify(nodeIds),
    createdAt,
  );

  emit(id, 'run.started', { runId: id, nodeIds, canvasId: canvas.id });
  void executeRun(id, canvas, order);

  return { id, canvasId: canvas.id, status: 'running', nodeIds, createdAt };
}

async function executeRun(runId: string, canvas: CanvasDoc, order: CanvasNode[]): Promise<void> {
  const results = new Map<string, MockResult>();
  let failed = 0;

  for (const node of order) {
    if (getRun(runId)?.status !== 'running') return;

    const taskId = `t_${randomUUID().slice(0, 8)}`;
    const stamp = () => new Date().toISOString();
    db.prepare(
      'INSERT INTO task (id, run_id, node_id, state, progress, attempts, updated_at) VALUES (?, ?, ?, ?, 0, 1, ?)',
    ).run(taskId, runId, node.id, 'queued', stamp());
    emit(runId, 'node.queued', { runId, nodeId: node.id, taskId });

    const missing = missingRequiredPorts(node, canvas.edges);
    if (missing.length) {
      const reason = `缺少必填输入：${missing.map((p) => p.label).join(' / ')}`;
      db.prepare('UPDATE task SET state = ?, error = ?, updated_at = ? WHERE id = ?').run(
        'failed',
        reason,
        stamp(),
        taskId,
      );
      emit(runId, 'node.failed', { runId, nodeId: node.id, taskId, reason, retryable: false, code: 'missing_input' });
      failed += 1;
      continue;
    }

    db.prepare('UPDATE task SET state = ?, updated_at = ? WHERE id = ?').run('running', stamp(), taskId);
    for (const progress of [18, 42, 68, 88, 100]) {
      await sleep(260);
      db.prepare('UPDATE task SET progress = ?, updated_at = ? WHERE id = ?').run(progress, stamp(), taskId);
      emit(runId, 'node.progress', { runId, nodeId: node.id, taskId, progress });
    }

    if (FAIL_RATE > 0 && Math.random() < FAIL_RATE) {
      const reason = 'provider_timeout（mock 随机失败，可重试）';
      db.prepare('UPDATE task SET state = ?, error = ?, updated_at = ? WHERE id = ?').run('failed', reason, stamp(), taskId);
      emit(runId, 'node.failed', { runId, nodeId: node.id, taskId, reason, retryable: true, code: 'provider_timeout' });
      failed += 1;
      continue;
    }

    const result = mockGenerate(node, upstreamText(node, canvas.nodes, canvas.edges, results));
    results.set(node.id, result);
    const assetId = `a_${randomUUID().slice(0, 6)}`;
    db.prepare('UPDATE task SET state = ?, progress = 100, result = ?, updated_at = ? WHERE id = ?').run(
      'succeeded',
      JSON.stringify(result),
      stamp(),
      taskId,
    );
    emit(runId, 'node.succeeded', {
      runId,
      nodeId: node.id,
      taskId,
      assetId,
      previewUrl: result.previewUrl,
      text: result.text,
    });
  }

  const status: RunStatus = failed > 0 ? 'failed' : 'succeeded';
  setRunStatus(runId, status);
  emit(runId, 'run.finished', { runId, status, failed, total: order.length });
}

/** Re-run a single node inside an existing run (the retry affordance in the UI). */
export function retryNode(runId: string, nodeId: string, canvas: CanvasDoc): boolean {
  const node = canvas.nodes.find((n) => n.id === nodeId);
  if (!node) return false;
  setRunStatus(runId, 'running');
  emit(runId, 'run.started', { runId, nodeIds: [nodeId], retry: true });
  void (async () => {
    await executeRun(runId, { ...canvas, nodes: canvas.nodes.filter((n) => n.id === nodeId) }, [node]);
  })();
  return true;
}

export function runSummary(runId: string): Array<{
  nodeId: string;
  state: string;
  progress: number;
  error: string | null;
}> {
  const rows = db
    .prepare('SELECT node_id, state, progress, error FROM task WHERE run_id = ? ORDER BY updated_at ASC')
    .all(runId) as Array<{ node_id: string; state: string; progress: number; error: string | null }>;
  return rows.map((r) => ({ nodeId: r.node_id, state: r.state, progress: r.progress, error: r.error }));
}

export function latestRunForCanvas(canvasId: string): RunInfo | null {
  const row = db
    .prepare('SELECT id FROM run WHERE canvas_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(canvasId) as { id: string } | undefined;
  return row ? getRun(row.id) : null;
}

export function runNodeCount(id: string): number {
  const row = db.prepare('SELECT COUNT(*) AS c FROM run_event WHERE run_id = ?').get(id) as { c: number };
  return row.c;
}

export const _internal = { NODE_SPECS };
