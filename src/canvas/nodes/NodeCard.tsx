import { useCallback, useEffect, useRef } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { NODE_SPECS, PORT_COLORS, type NodeType } from '../../../shared/types';
import { useCanvas, type FlowNode } from '../store';

const STATUS_TEXT: Record<string, string> = {
  idle: '未运行',
  queued: '排队中',
  running: '生成中',
  succeeded: '已完成',
  failed: '失败',
};

export function NodeCard({ id, data, type, selected }: NodeProps<FlowNode>) {
  const cardRef = useRef<HTMLDivElement>(null);
  const setNodeSize = useCanvas((s) => s.setNodeSize);
  const spec = NODE_SPECS[type as NodeType];
  if (!spec) return null;

  const run = data.run;
  const previewUrl = data.previewUrl;
  const resultText = data.resultText;

  // Report our own size on every layout-affecting change, so the canvas never depends on
  // ResizeObserver / rAF to know how big this node is.
  const measure = useCallback(() => {
    const el = cardRef.current;
    if (el) setNodeSize(id, el.offsetWidth, el.offsetHeight);
  }, [id, setNodeSize]);

  useEffect(() => {
    measure();
    const el = cardRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure, previewUrl, resultText, run?.status, selected]);

  const status = STATUS_TEXT[run?.status ?? 'idle'];
  const progress = run?.status === 'running' ? run.progress : null;

  return (
    <div
      ref={cardRef}
      className={`mc-node${selected ? ' mc-node--selected' : ''}`}
      style={{ ['--accent' as string]: spec.accent }}
    >
      <header className="mc-node__head">
        <span className="mc-node__dot" />
        <span className="mc-node__title">{data.label || spec.label}</span>
        <span className="mc-node__type">{spec.label}</span>
      </header>

      <div className="mc-node__rows">
        <div className="mc-node__col">
          {spec.inputs.map((p) => (
            <div className="mc-node__row" key={p.id}>
              <Handle
                type="target"
                position={Position.Left}
                id={`in:${p.id}`}
                className="mc-handle"
                style={{ background: PORT_COLORS[p.kind] }}
              />
              <span className="mc-node__port">
                {p.label}
                {p.required ? <b className="mc-req">*</b> : null}
              </span>
            </div>
          ))}
        </div>
        <div className="mc-node__col mc-node__col--out">
          {spec.outputs.map((p) => (
            <div className="mc-node__row" key={p.id}>
              <span className="mc-node__port">{p.label}</span>
              <Handle
                type="source"
                position={Position.Right}
                id={`out:${p.id}`}
                className="mc-handle"
                style={{ background: PORT_COLORS[p.kind] }}
              />
            </div>
          ))}
        </div>
      </div>

      {data.previewUrl ? (
        <div className="mc-node__media">
          <img src={String(data.previewUrl)} alt="生成结果预览" onLoad={measure} />
        </div>
      ) : null}

      {!data.previewUrl && data.resultText ? (
        <div className="mc-node__text" title={String(data.resultText)}>
          {String(data.resultText).slice(0, 110)}
        </div>
      ) : null}

      {run?.status === 'failed' ? (
        <div className="mc-node__error" title={run.reason}>
          {run.reason}
        </div>
      ) : null}

      <footer className="mc-node__foot">
        <span className={`mc-status mc-status--${run?.status ?? 'idle'}`}>{status}</span>
        {progress !== null ? (
          <span className="mc-bar">
            <i style={{ width: `${progress}%` }} />
          </span>
        ) : (
          <span className="mc-node__hint">待机</span>
        )}
      </footer>
    </div>
  );
}
