import { BaseEdge, EdgeLabelRenderer, getBezierPath, type EdgeProps } from '@xyflow/react';
import { NODE_SPECS, PORT_COLORS, parseHandle, type NodeType } from '../../../shared/types';
import { useCanvas } from '../store';

export function KindEdge({
  id,
  source,
  sourceHandleId,
  targetHandleId,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  selected,
}: EdgeProps) {
  const sourceNode = useCanvas((s) => s.nodes.find((n) => n.id === source));
  const [path, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  const parsed = parseHandle(sourceHandleId ? `out:${sourceHandleId}` : null);
  const sourcePort = sourceNode
    ? NODE_SPECS[sourceNode.type as NodeType]?.outputs.find((p) => p.id === parsed?.port)
    : undefined;
  const color = sourcePort ? PORT_COLORS[sourcePort.kind] : '#64748b';

  const removeEdge = () => {
    const store = useCanvas.getState();
    store.beginEdit('remove:edge');
    useCanvas.setState((state) => ({ edges: state.edges.filter((e) => e.id !== id) }));
    void store.flushSave();
  };

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        style={{
          stroke: color,
          strokeWidth: selected ? 2.6 : 1.8,
          opacity: selected ? 1 : 0.8,
        }}
        markerEnd="url(#mc-arrow)"
      />
      {selected ? (
        <EdgeLabelRenderer>
          <button
            className="mc-edge-del"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
            onClick={removeEdge}
            title="删除这条连线"
            data-target={targetHandleId}
          >
            ×
          </button>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
}
