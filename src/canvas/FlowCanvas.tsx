import { useCallback, useEffect, useMemo, useRef } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  useReactFlow,
  useStoreApi,
  type NodeTypes,
  type EdgeTypes,
  type NodeMouseHandler,
} from '@xyflow/react';
import { NODE_SPECS, NODE_TYPES, type NodeType } from '../../shared/types';
import { NodeCard } from './nodes/NodeCard';
import { KindEdge } from './edges/KindEdge';
import { useCanvas, type FlowNode } from './store';

const nodeTypes = Object.fromEntries(NODE_TYPES.map((t) => [t, NodeCard])) as unknown as NodeTypes;
const edgeTypes: EdgeTypes = { kindEdge: KindEdge };

export function FlowCanvas({ refitKey }: { refitKey: number }) {
  const nodes = useCanvas((s) => s.nodes);
  const edges = useCanvas((s) => s.edges);
  const onNodesChange = useCanvas((s) => s.onNodesChange);
  const onEdgesChange = useCanvas((s) => s.onEdgesChange);
  const connect = useCanvas((s) => s.connect);
  const addNode = useCanvas((s) => s.addNode);
  const renameNode = useCanvas((s) => s.renameNode);
  const { screenToFlowPosition, setViewport } = useReactFlow();
  const shellRef = useRef<HTMLDivElement>(null);
  const store = useStoreApi();

  // panel collapse/expand changes the canvas width, and the graph arrives after the first paint —
  // refit in both cases so nodes never sit half off-screen.
  const nodeCount = nodes.length;
  const sizedCount = nodes.filter((n) => n.width && n.height).length;

  // Fit the graph ourselves: React Flow's fitView needs the container size, which it only learns
  // through a ResizeObserver + rAF. Both are unavailable in some embedded renderers, so compute
  // the viewport from what the DOM reports right now and set it directly.
  useEffect(() => {
    if (!nodeCount || sizedCount !== nodeCount) return;
    const el = shellRef.current;
    if (!el) return;
    const width = el.clientWidth;
    const height = el.clientHeight;
    if (!width || !height) return;

    const pad = 0.14;
    const minX = Math.min(...nodes.map((n) => n.position.x));
    const minY = Math.min(...nodes.map((n) => n.position.y));
    const maxX = Math.max(...nodes.map((n) => n.position.x + (n.width ?? 0)));
    const maxY = Math.max(...nodes.map((n) => n.position.y + (n.height ?? 0)));
    const boxW = Math.max(maxX - minX, 1);
    const boxH = Math.max(maxY - minY, 1);
    const availW = width * (1 - 2 * pad);
    const availH = height * (1 - 2 * pad);
    // never shrink below this — a graph that technically "fits" at 0.3 zoom is unreadable
    const zoom = Math.max(0.62, Math.min(1.1, availW / boxW, availH / boxH));
    const x =
      boxW * zoom <= availW ? (width - boxW * zoom) / 2 - minX * zoom : width * pad - minX * zoom;
    const y = (height - boxH * zoom) / 2 - minY * zoom;

    const id = window.setTimeout(() => {
      void setViewport({ x, y, zoom });
    }, 40);
    return () => window.clearTimeout(id);
  }, [refitKey, nodeCount, sizedCount, nodes, setViewport]);

  // Handle bounds (what the edges are drawn from) are only computed inside React Flow's own
  // measurement pass. Push them explicitly once the cards have reported their sizes.
  useEffect(() => {
    if (!nodeCount || sizedCount !== nodeCount) return;
    const root = shellRef.current;
    if (!root) return;
    const updates = new Map<string, { id: string; nodeElement: HTMLElement; force: boolean }>();
    for (const node of nodes) {
      const nodeElement = root.querySelector<HTMLElement>(`.react-flow__node[data-id="${node.id}"]`);
      if (nodeElement) updates.set(node.id, { id: node.id, nodeElement, force: true });
    }
    if (!updates.size) return;
    store.getState().updateNodeInternals(updates as never);
  }, [nodeCount, sizedCount, nodes, store]);

  const onPaneClick = useCallback(
    (event: React.MouseEvent) => {
      if (event.detail !== 2) return;
      const position = screenToFlowPosition({ x: event.clientX, y: event.clientY });
      addNode('text', position);
    },
    [addNode, screenToFlowPosition],
  );

  const onNodeDoubleClick: NodeMouseHandler<FlowNode> = useCallback(
    (_event, node) => {
      const next = window.prompt('节点名称', String(node.data.label ?? ''));
      if (next !== null && next.trim()) renameNode(node.id, next.trim());
    },
    [renameNode],
  );

  const minimapColor = useMemo(
    () => (node: FlowNode) => NODE_SPECS[node.type as NodeType]?.accent ?? '#64748b',
    [],
  );

  return (
    <div ref={shellRef} style={{ width: '100%', height: '100%' }}>
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onConnect={connect}
      onPaneClick={onPaneClick}
      onNodeDoubleClick={onNodeDoubleClick}
      onNodeDragStart={(_event, node) => useCanvas.getState().beginEdit(`drag:${node.id}:${Date.now()}`)}
      onNodeDragStop={() => void useCanvas.getState().flushSave()}
      selectionKeyCode="Shift"
      multiSelectionKeyCode={['Meta', 'Control']}
      deleteKeyCode={['Backspace', 'Delete']}
      snapToGrid
      snapGrid={[16, 16]}
      minZoom={0.2}
      maxZoom={2}
      proOptions={{ hideAttribution: true }}
    >
      <svg style={{ position: 'absolute', width: 0, height: 0 }} aria-hidden>
        <defs>
          <marker
            id="mc-arrow"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" fill="#64748b" />
          </marker>
        </defs>
      </svg>
      <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="#1e293b" />
      <Controls showInteractive={false} />
      <MiniMap nodeColor={minimapColor} maskColor="rgba(2,6,23,.72)" pannable zoomable />
    </ReactFlow>
    </div>
  );
}
