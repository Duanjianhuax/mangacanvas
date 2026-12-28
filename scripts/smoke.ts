/**
 * API smoke test — run with `npm run smoke` while the api is up.
 * Covers: health, read, optimistic-lock conflict, valid save, illegal edge rejection, versions.
 */
const BASE = process.env.BASE ?? 'http://127.0.0.1:8787/api';

let passed = 0;
let failed = 0;

function check(name: string, ok: boolean, extra = ''): void {
  if (ok) {
    passed += 1;
    console.log(`  ✓ ${name}${extra ? ` — ${extra}` : ''}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${name}${extra ? ` — ${extra}` : ''}`);
  }
}

async function main(): Promise<void> {
  console.log(`smoke -> ${BASE}`);

  const health = await fetch(`${BASE}/health`).then((r) => r.json() as Promise<{ status: string; nodeTypes: number }>);
  check('health UP', health.status === 'UP');
  check('node types registered', health.nodeTypes >= 6, `${health.nodeTypes} types`);

  const doc = await fetch(`${BASE}/canvas`).then(
    (r) => r.json() as Promise<{ revision: number; nodes: Array<{ id: string }>; edges: unknown[] }>,
  );
  check('canvas readable', Array.isArray(doc.nodes) && doc.nodes.length > 0, `${doc.nodes.length} nodes`);
  check('seed has edges', doc.edges.length > 0, `${doc.edges.length} edges`);

  const conflict = await fetch(`${BASE}/canvas`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ revision: doc.revision + 99, title: 'smoke', nodes: doc.nodes, edges: [] }),
  });
  const conflictBody = (await conflict.json()) as { code?: string };
  check('stale revision rejected with 409', conflict.status === 409 && conflictBody.code === 'revision_conflict');

  const saved = await fetch(`${BASE}/canvas`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ revision: doc.revision, title: 'smoke canvas', nodes: doc.nodes, edges: doc.edges }),
  });
  const savedBody = (await saved.json()) as { revision: number };
  check('save bumps revision', saved.status === 200 && savedBody.revision === doc.revision + 1, `rev ${savedBody.revision}`);

  const illegal = await fetch(`${BASE}/canvas`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      revision: savedBody.revision,
      title: 'smoke canvas',
      nodes: doc.nodes,
      edges: [
        { id: 'bad', source: doc.nodes[0].id, sourceHandle: 'out:out', target: doc.nodes[1].id, targetHandle: 'in:in' },
      ],
    }),
  });
  const illegalBody = (await illegal.json()) as { code?: string };
  check(
    'illegal edge rejected server-side',
    illegal.status === 400 && Boolean(illegalBody.code),
    illegalBody.code ?? '',
  );

  const versions = await fetch(`${BASE}/canvas/versions`).then((r) => r.json() as Promise<unknown[]>);
  check('versions recorded', Array.isArray(versions) && versions.length > 0, `${versions.length} snapshots`);

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error('smoke crashed:', error);
  process.exitCode = 1;
});
