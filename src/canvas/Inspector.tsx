import { NODE_SPECS, missingRequiredPorts, type NodeType } from '../../shared/types';
import { useCanvas, persistableEdges } from './store';

export function Inspector() {
  const selected = useCanvas((s) => s.nodes.find((n) => n.selected));
  const edges = useCanvas((s) => s.edges);
  const nodes = useCanvas((s) => s.nodes);
  const updateParam = useCanvas((s) => s.updateParam);
  const renameNode = useCanvas((s) => s.renameNode);
  const deleteSelection = useCanvas((s) => s.deleteSelection);
  const startRun = useCanvas((s) => s.startRun);
  const retryOne = useCanvas((s) => s.retryOne);
  const run = useCanvas((s) => s.run);

  if (!selected) {
    return (
      <aside className="mc-side">
        <div className="mc-side__empty">
          <p>未选中节点</p>
          <ul>
            <li>双击空白处 → 新建文本节点</li>
            <li>拖右侧端口到左侧端口 → 连线</li>
            <li>拖拽框选（按住 Shift 可多选）</li>
            <li>⌘/Ctrl + Z 撤销，⇧ + Z 重做</li>
            <li>Delete 删除选中</li>
          </ul>
        </div>
      </aside>
    );
  }

  const spec = NODE_SPECS[selected.type as NodeType];
  const missing = missingRequiredPorts(
    {
      id: selected.id,
      type: selected.type as NodeType,
      position: selected.position,
      data: { params: selected.data.params },
    },
    persistableEdges(edges),
  );

  return (
    <aside className="mc-side">
      <header className="mc-side__head">
        <span className="mc-side__dot" style={{ background: spec?.accent }} />
        <input
          className="mc-side__title"
          value={String(selected.data.label ?? '')}
          onChange={(event) => renameNode(selected.id, event.target.value)}
        />
        <button className="mc-btn mc-btn--danger" onClick={deleteSelection} title="删除选中">
          删除
        </button>
      </header>

      <div className="mc-side__body">
        <div className="mc-field">
          <label>节点 ID</label>
          <code>{selected.id}</code>
        </div>
        <div className="mc-field">
          <label>类型</label>
          <code>
            {spec?.label} · {selected.type}
          </code>
        </div>

        {spec?.params.map((param) => {
          const value = selected.data.params[param.key] ?? param.default;
          return (
            <div className="mc-field" key={param.key}>
              <label htmlFor={`${selected.id}-${param.key}`}>{param.label}</label>
              {param.type === 'textarea' ? (
                <textarea
                  id={`${selected.id}-${param.key}`}
                  rows={4}
                  value={String(value)}
                  onChange={(event) => updateParam(selected.id, param.key, event.target.value)}
                />
              ) : param.type === 'select' ? (
                <select
                  id={`${selected.id}-${param.key}`}
                  value={String(value)}
                  onChange={(event) => updateParam(selected.id, param.key, event.target.value)}
                >
                  {param.options?.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              ) : param.type === 'number' ? (
                <input
                  id={`${selected.id}-${param.key}`}
                  type="number"
                  value={Number(value)}
                  onChange={(event) => updateParam(selected.id, param.key, Number(event.target.value))}
                />
              ) : (
                <input
                  id={`${selected.id}-${param.key}`}
                  value={String(value)}
                  onChange={(event) => updateParam(selected.id, param.key, event.target.value)}
                />
              )}
              {param.hint ? <small>{param.hint}</small> : null}
            </div>
          );
        })}

        <div className="mc-field">
          <label>必填端口</label>
          {missing.length ? (
            <ul className="mc-warn">
              {missing.map((port) => (
                <li key={port.id}>{port.label} 未连线</li>
              ))}
            </ul>
          ) : (
            <small className="mc-ok">全部已连线</small>
          )}
        </div>

        <div className="mc-field">
          <label>运行</label>
          <div className="mc-row">
            <button
              className="mc-btn mc-btn--primary"
              disabled={run?.status === 'running'}
              onClick={() => void startRun([selected.id])}
            >
              运行此节点
            </button>
            {selected.data.run?.status === 'failed' ? (
              <button
                className="mc-btn"
                disabled={!run || selected.data.run.status !== 'failed'}
                onClick={() => void retryOne(selected.id)}
              >
                重试
              </button>
            ) : null}
          </div>
          <small>
            单节点运行会校验必填输入；失败原因与进度通过一条 SSE 连接回写到节点。
          </small>
        </div>

        {selected.data.run ? (
          <div className="mc-field">
            <label>运行状态</label>
            <code>
              {selected.data.run.status}
              {selected.data.run.status === 'running' ? ` · ${selected.data.run.progress}%` : ''}
              {selected.data.run.status === 'failed' ? ` · ${selected.data.run.reason}` : ''}
            </code>
          </div>
        ) : null}

        {selected.data.resultText ? (
          <div className="mc-field">
            <label>输出预览</label>
            <pre className="mc-pre">{String(selected.data.resultText).slice(0, 600)}</pre>
          </div>
        ) : null}
      </div>

      <footer className="mc-side__foot">
        节点 {nodes.length} · 连线 {edges.length}
      </footer>
    </aside>
  );
}
