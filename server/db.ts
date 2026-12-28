import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { CanvasDoc, CanvasEdge, CanvasNode, NodeType, CanvasNodeData } from '../shared/types.ts';
import { NODE_SPECS } from '../shared/types.ts';

const DB_PATH = resolve(process.env.CANVAS_DB ?? 'server/data/mangacanvas.db');
mkdirSync(dirname(DB_PATH), { recursive: true });

export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS canvas (
    id          TEXT PRIMARY KEY,
    title       TEXT NOT NULL,
    revision    INTEGER NOT NULL DEFAULT 1,
    nodes       TEXT NOT NULL,
    edges       TEXT NOT NULL,
    updated_at  TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS canvas_version (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    canvas_id   TEXT NOT NULL,
    seq         INTEGER NOT NULL,
    title       TEXT NOT NULL,
    nodes       TEXT NOT NULL,
    edges       TEXT NOT NULL,
    created_at  TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_canvas_version ON canvas_version(canvas_id, seq DESC);
`);

const DEMO_ID = 'demo';

function now(): string {
  return new Date().toISOString();
}

function node(id: string, type: NodeType, x: number, y: number, params: Record<string, string | number>): CanvasNode {
  const spec = NODE_SPECS[type];
  const defaults: Record<string, string | number> = {};
  for (const p of spec.params) defaults[p.key] = p.default;
  return {
    id,
    type,
    position: { x, y },
    data: { label: spec.label, params: { ...defaults, ...params } } satisfies CanvasNodeData,
  };
}

function seed(): void {
  const nodes: CanvasNode[] = [
    node('n_text', 'text', 40, 160, {}),
    node('n_llm', 'llm', 360, 120, {}),
    node('n_img', 'image-gen', 700, 120, {}),
    node('n_out', 'output', 1020, 160, {}),
  ];
  const edges: CanvasEdge[] = [
    { id: 'e1', source: 'n_text', sourceHandle: 'out:out', target: 'n_llm', targetHandle: 'in:prompt' },
    { id: 'e2', source: 'n_llm', sourceHandle: 'out:out', target: 'n_img', targetHandle: 'in:prompt' },
    { id: 'e3', source: 'n_img', sourceHandle: 'out:out', target: 'n_out', targetHandle: 'in:in' },
  ];
  db.prepare(
    'INSERT INTO canvas (id, title, revision, nodes, edges, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(DEMO_ID, '演示画布 · 雨夜书店', 1, JSON.stringify(nodes), JSON.stringify(edges), now());
}

const row = db.prepare('SELECT id FROM canvas WHERE id = ?').get(DEMO_ID);
if (!row) seed();

export interface CanvasRow {
  id: string;
  title: string;
  revision: number;
  nodes: string;
  edges: string;
  updated_at: string;
}

function toDoc(row: CanvasRow): CanvasDoc {
  return {
    id: row.id,
    title: row.title,
    revision: row.revision,
    nodes: JSON.parse(row.nodes) as CanvasNode[],
    edges: JSON.parse(row.edges) as CanvasEdge[],
    updatedAt: row.updated_at,
  };
}

export function getCanvas(id = DEMO_ID): CanvasDoc | null {
  const row = db.prepare('SELECT * FROM canvas WHERE id = ?').get(id) as CanvasRow | undefined;
  return row ? toDoc(row) : null;
}

export function snapshot(canvas: CanvasDoc): void {
  const seqRow = db
    .prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM canvas_version WHERE canvas_id = ?')
    .get(canvas.id) as { seq: number };
  db.prepare(
    'INSERT INTO canvas_version (canvas_id, seq, title, nodes, edges, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(
    canvas.id,
    seqRow.seq + 1,
    canvas.title,
    JSON.stringify(canvas.nodes),
    JSON.stringify(canvas.edges),
    now(),
  );
}

export interface SaveInput {
  id: string;
  title: string;
  revision: number;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
}

export type SaveResult =
  | { ok: true; doc: CanvasDoc }
  | { ok: false; current: CanvasDoc };

export function saveCanvas(input: SaveInput): SaveResult {
  const current = getCanvas(input.id);
  if (!current) throw new Error('canvas not found');

  if (current.revision !== input.revision) {
    return { ok: false, current };
  }

  const nextRevision = current.revision + 1;
  const stamp = now();
  db.prepare('UPDATE canvas SET title = ?, revision = ?, nodes = ?, edges = ?, updated_at = ? WHERE id = ?').run(
    input.title,
    nextRevision,
    JSON.stringify(input.nodes),
    JSON.stringify(input.edges),
    stamp,
    input.id,
  );

  const saved: CanvasDoc = {
    id: input.id,
    title: input.title,
    revision: nextRevision,
    nodes: input.nodes,
    edges: input.edges,
    updatedAt: stamp,
  };

  // keep a rolling history window so the demo db does not grow forever
  snapshot(saved);
  db.prepare(
    `DELETE FROM canvas_version
      WHERE canvas_id = ?
        AND seq NOT IN (SELECT seq FROM canvas_version WHERE canvas_id = ? ORDER BY seq DESC LIMIT 50)`,
  ).run(input.id, input.id);

  return { ok: true, doc: saved };
}

export function listVersions(canvasId = DEMO_ID): Array<{ seq: number; title: string; createdAt: string; nodeCount: number }> {
  const rows = db
    .prepare('SELECT seq, title, nodes, created_at FROM canvas_version WHERE canvas_id = ? ORDER BY seq DESC LIMIT 50')
    .all(canvasId) as Array<{ seq: number; title: string; nodes: string; created_at: string }>;
  return rows.map((r) => ({
    seq: r.seq,
    title: r.title,
    createdAt: r.created_at,
    nodeCount: (JSON.parse(r.nodes) as CanvasNode[]).length,
  }));
}

export function restoreVersion(canvasId: string, seq: number): CanvasDoc | null {
  const v = db
    .prepare('SELECT * FROM canvas_version WHERE canvas_id = ? AND seq = ?')
    .get(canvasId, seq) as
    | { id: number; canvas_id: string; seq: number; title: string; nodes: string; edges: string; created_at: string }
    | undefined;
  if (!v) return null;

  const current = getCanvas(canvasId);
  if (!current) return null;

  const nextRevision = current.revision + 1;
  const stamp = now();
  db.prepare('UPDATE canvas SET title = ?, revision = ?, nodes = ?, edges = ?, updated_at = ? WHERE id = ?').run(
    v.title,
    nextRevision,
    v.nodes,
    v.edges,
    stamp,
    canvasId,
  );
  snapshot({
    id: canvasId,
    title: v.title,
    revision: nextRevision,
    nodes: JSON.parse(v.nodes) as CanvasNode[],
    edges: JSON.parse(v.edges) as CanvasEdge[],
    updatedAt: stamp,
  });
  return getCanvas(canvasId);
}
