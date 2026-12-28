import { useCallback, useEffect, useMemo } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  useReactFlow,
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
  const { screenToFlowPosition, fitView } = useReactFlow();

  // panel collapse/expand changes the canvas width — refit so the graph stays readable
  useEffect(() => {
    const id = window.setTimeout(() => void fitView({ padding: 0.18 }), 60);
    return () => window.clearTimeout(id);
  }, [refitKey, fitView]);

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
      fitView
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
  );
}
