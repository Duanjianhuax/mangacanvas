import type { CanvasDoc, RunInfo } from '../../shared/types';

export interface SaveResponse {
  ok: boolean;
  code?: string;
  message?: string;
  doc?: CanvasDoc;
}

const BASE = '/api';

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`${res.status} ${text.slice(0, 200)}`);
  }
  return (await res.json()) as T;
}

export async function fetchCanvas(): Promise<CanvasDoc> {
  return json<CanvasDoc>(await fetch(`${BASE}/canvas`));
}

export async function saveCanvas(payload: {
  revision: number;
  title: string;
  nodes: unknown[];
  edges: unknown[];
}): Promise<SaveResponse> {
  const res = await fetch(`${BASE}/canvas`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (res.ok) {
    return { ok: true, doc: (await res.json()) as CanvasDoc };
  }
  if (res.status === 409) {
    const body = (await res.json()) as { code?: string; message?: string };
    return { ok: false, code: body.code ?? 'revision_conflict', message: body.message };
  }
  const text = await res.text();
  return { ok: false, code: `http_${res.status}`, message: text.slice(0, 200) };
}

export interface VersionSummary {
  seq: number;
  title: string;
  createdAt: string;
  nodeCount: number;
}

export async function fetchVersions(): Promise<VersionSummary[]> {
  return json<VersionSummary[]>(await fetch(`${BASE}/canvas/versions`));
}

export async function restoreVersion(seq: number): Promise<CanvasDoc> {
  return json<CanvasDoc>(
    await fetch(`${BASE}/canvas/versions/${seq}/restore`, { method: 'POST' }),
  );
}

/** Kicks off a run. `nodeIds` undefined = whole canvas in topological order. */
export async function startCanvasRun(nodeIds?: string[]): Promise<RunInfo> {
  const res = await fetch(`${BASE}/canvas/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(nodeIds ? { nodeIds } : {}),
  });
  return json<RunInfo>(res);
}

export async function retryNode(runId: string, nodeId: string): Promise<void> {
  const res = await fetch(`${BASE}/runs/${runId}/retry/${nodeId}`, { method: 'POST' });
  if (!res.ok) throw new Error(await res.text());
}

export function runEventsUrl(runId: string): string {
  return `${BASE}/runs/${runId}/events`;
}
