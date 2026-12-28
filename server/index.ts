import express, { type Request, type Response } from 'express';
import cors from 'cors';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { getCanvas, listVersions, restoreVersion, saveCanvas } from './db.ts';
import {
  eventsSince,
  getRun,
  latestRunForCanvas,
  retryNode,
  runSummary,
  startRun,
  subscribe,
} from './runner.ts';
import {
  ERROR_CODES,
  NODE_SPECS,
  validateConnection,
  type ApiError,
  type CanvasEdge,
  type CanvasNode,
} from '../shared/types.ts';

const app = express();
const PORT = Number(process.env.PORT ?? 8787);
const CANVAS_ID = process.env.CANVAS_ID ?? 'demo';

app.use(cors());
app.use(express.json({ limit: '8mb' }));

function fail(res: Response, status: number, body: ApiError): void {
  res.status(status).json(body);
}

app.get('/api/health', (_req, res) => {
  res.json({ status: 'UP', canvasId: CANVAS_ID, nodeTypes: Object.keys(NODE_SPECS).length });
});

/* ------------------------------- execution -------------------------------- */

app.get('/api/node-specs', (_req, res) => {
  res.json(Object.values(NODE_SPECS));
});

app.get('/api/canvas', (_req, res) => {
  const doc = getCanvas(CANVAS_ID);
  if (!doc) return fail(res, 404, { code: ERROR_CODES.notFound, message: '画布不存在' });
  res.json(doc);
});

app.post('/api/canvas/run', (req, res) => {
  const doc = getCanvas(CANVAS_ID);
  if (!doc) return fail(res, 404, { code: ERROR_CODES.notFound, message: '画布不存在' });

  const only = Array.isArray(req.body?.nodeIds) ? (req.body.nodeIds as string[]) : undefined;
  if (only && only.some((id) => !doc.nodes.some((n) => n.id === id))) {
    return fail(res, 400, { code: ERROR_CODES.unknownNode, message: 'nodeIds 含不存在的节点' });
  }

  try {
    const run = startRun(doc, only);
    res.status(202).json(run);
  } catch (error) {
    fail(res, 400, { code: ERROR_CODES.cycleDetected, message: (error as Error).message });
  }
});

app.get('/api/runs/latest', (_req, res) => {
  const run = latestRunForCanvas(CANVAS_ID);
  res.json(run ? { ...run, tasks: runSummary(run.id) } : null);
});

app.get('/api/runs/:id', (req, res) => {
  const run = getRun(req.params.id);
  if (!run) return fail(res, 404, { code: ERROR_CODES.notFound, message: '运行不存在' });
  res.json({ ...run, tasks: runSummary(run.id) });
});

app.post('/api/runs/:id/retry/:nodeId', (req, res) => {
  const doc = getCanvas(CANVAS_ID);
  if (!doc) return fail(res, 404, { code: ERROR_CODES.notFound, message: '画布不存在' });
  if (!getRun(req.params.id)) return fail(res, 404, { code: ERROR_CODES.notFound, message: '运行不存在' });
  const ok = retryNode(req.params.id, req.params.nodeId, doc);
  if (!ok) return fail(res, 404, { code: ERROR_CODES.unknownNode, message: '节点不存在' });
  res.status(202).json({ ok: true });
});

/** SSE: replay from Last-Event-ID, then stream live events. */
app.get('/api/runs/:id/events', (req, res) => {
  const runId = req.params.id;
  if (!getRun(runId)) return fail(res, 404, { code: ERROR_CODES.notFound, message: '运行不存在' });

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(': connected\n\n');

  const lastId = Number(req.headers['last-event-id'] ?? req.query.lastEventId ?? 0) || 0;
  for (const event of eventsSince(runId, lastId)) {
    res.write(`id: ${event.id}\nevent: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`);
  }

  const unsubscribe = subscribe(runId, (event) => {
    res.write(`id: ${event.id}\nevent: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`);
  });

  const heartbeat = setInterval(() => res.write(': ping\n\n'), 15000);

  req.on('close', () => {
    clearInterval(heartbeat);
    unsubscribe();
    res.end();
  });
});

function isNodeArray(value: unknown): value is CanvasNode[] {
  return Array.isArray(value) && value.every((n) => n && typeof n === 'object' && 'id' in n && 'type' in n);
}

function isEdgeArray(value: unknown): value is CanvasEdge[] {
  return Array.isArray(value) && value.every((e) => e && typeof e === 'object' && 'source' in e && 'target' in e);
}

/** Server-side guard: every edge must still be legal after a write. */
function validateDoc(nodes: CanvasNode[], edges: CanvasEdge[]): ApiError | null {
  for (const node of nodes) {
    if (!NODE_SPECS[node.type]) {
      return { code: ERROR_CODES.badRequest, message: `未知节点类型: ${String(node.type)}` };
    }
  }
  const ids = new Set(nodes.map((n) => n.id));
  for (const edge of edges) {
    if (!ids.has(edge.source) || !ids.has(edge.target)) {
      return { code: ERROR_CODES.badRequest, message: `边引用了不存在的节点: ${edge.id}` };
    }
    const result = validateConnection(
      nodes,
      edges.filter((e) => e.id !== edge.id),
      edge,
    );
    if (!result.ok) return { code: result.code, message: `边 ${edge.id} 非法: ${result.message}` };
  }
  return null;
}

app.put('/api/canvas', (req: Request, res: Response) => {
  const { revision, title, nodes, edges } = req.body ?? {};
  if (typeof revision !== 'number' || !isNodeArray(nodes) || !isEdgeArray(edges)) {
    return fail(res, 400, { code: ERROR_CODES.badRequest, message: 'revision / nodes / edges 缺失或格式错误' });
  }

  const invalid = validateDoc(nodes, edges);
  if (invalid) return fail(res, 400, invalid);

  try {
    const result = saveCanvas({
      id: CANVAS_ID,
      title: typeof title === 'string' && title.trim() ? title.trim() : '未命名画布',
      revision,
      nodes,
      edges,
    });
    if (!result.ok) {
      return fail(res, 409, {
        code: ERROR_CODES.revisionConflict,
        message: '画布已被修改，请先拉取最新版本',
        detail: { revision: result.current.revision, updatedAt: result.current.updatedAt },
      });
    }
    res.json(result.doc);
  } catch (error) {
    fail(res, 500, { code: 'internal_error', message: (error as Error).message });
  }
});

app.get('/api/canvas/versions', (_req, res) => {
  res.json(listVersions(CANVAS_ID));
});

app.post('/api/canvas/versions/:seq/restore', (req, res) => {
  const seq = Number(req.params.seq);
  if (!Number.isInteger(seq)) return fail(res, 400, { code: ERROR_CODES.badRequest, message: 'seq 非法' });
  const doc = restoreVersion(CANVAS_ID, seq);
  if (!doc) return fail(res, 404, { code: ERROR_CODES.notFound, message: '版本不存在' });
  res.json(doc);
});

/* ------------------------- production static hosting ---------------------- */

const here = dirname(fileURLToPath(import.meta.url));
const distDir = resolve(here, '../dist');
if (existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get(/^(?!\/api).*/, (_req, res) => {
    res.sendFile(resolve(distDir, 'index.html'));
  });
}

app.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`[mangacanvas] api listening on http://127.0.0.1:${PORT} (canvas=${CANVAS_ID})`);
});
