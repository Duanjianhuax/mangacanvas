import { useCallback, useEffect, useState } from 'react';
import { ReactFlowProvider, useReactFlow } from '@xyflow/react';
import { NODE_SPECS, NODE_TYPES, type NodeType } from '../shared/types';
import { FlowCanvas } from './canvas/FlowCanvas';
import { Inspector } from './canvas/Inspector';
import { useCanvas } from './canvas/store';
import { fetchVersions, restoreVersion, type VersionSummary } from './canvas/api';

function Palette() {
  const addNode = useCanvas((s) => s.addNode);
  const { screenToFlowPosition } = useReactFlow();

  const insert = useCallback(
    (type: NodeType) => {
      const rect = document.querySelector('.mc-canvas')?.getBoundingClientRect();
      const cx = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
      const cy = rect ? rect.top + rect.height / 2 : window.innerHeight / 2;
      const jitter = () => Math.round((Math.random() - 0.5) * 160);
      addNode(type, screenToFlowPosition({ x: cx + jitter(), y: cy + jitter() }));
    },
    [addNode, screenToFlowPosition],
  );

  return (
    <div className="mc-palette">
      {NODE_TYPES.filter((type) => type !== 'group').map((type) => {
        const spec = NODE_SPECS[type];
        return (
          <button
            key={type}
            className="mc-palette__btn"
            style={{ ['--accent' as string]: spec.accent }}
            onClick={() => insert(type)}
            title={`新增 ${spec.label} 节点`}
          >
            <i />
            {spec.label}
          </button>
        );
      })}
    </div>
  );
}

function Versions() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<VersionSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const load = useCanvas((s) => s.load);
  const notify = useCanvas((s) => s.notify);

  const refresh = useCallback(async () => {
    try {
      setItems(await fetchVersions());
    } catch (error) {
      notify(`版本列表读取失败：${(error as Error).message}`, 'error');
    }
  }, [notify]);

  useEffect(() => {
    if (open) void refresh();
  }, [open, refresh]);

  const onRestore = async (seq: number) => {
    setBusy(true);
    try {
      await restoreVersion(seq);
      await load();
      notify(`已回滚到 v${seq}`);
      setOpen(false);
    } catch (error) {
      notify(`回滚失败：${(error as Error).message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mc-versions">
      <button className="mc-btn" onClick={() => setOpen((v) => !v)}>
        版本快照
      </button>
      {open ? (
        <div className="mc-versions__pop">
          <header>
            <span>最近 50 个快照</span>
            <button className="mc-btn mc-btn--ghost" onClick={() => void refresh()}>
              刷新
            </button>
          </header>
          {items.length === 0 ? <p className="mc-muted">暂无快照，保存一次就会出现</p> : null}
          <ul>
            {items.map((item) => (
              <li key={item.seq}>
                <div>
                  <b>v{item.seq}</b>
                  <span className="mc-muted"> · {item.nodeCount} 节点</span>
                  <time>{new Date(item.createdAt).toLocaleString('zh-CN')}</time>
                </div>
                <button className="mc-btn mc-btn--ghost" disabled={busy} onClick={() => void onRestore(item.seq)}>
                  回滚
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function Header({ panelOpen, onTogglePanel }: { panelOpen: boolean; onTogglePanel: () => void }) {
  const run = useCanvas((s) => s.run);
  const runBusy = useCanvas((s) => s.runBusy);
  const startRun = useCanvas((s) => s.startRun);
  const selectedIds = useCanvas((s) => s.nodes.filter((n) => n.selected && n.type !== 'group').map((n) => n.id));
  const title = useCanvas((s) => s.title);
  const revision = useCanvas((s) => s.revision);
  const dirty = useCanvas((s) => s.dirty);
  const saveState = useCanvas((s) => s.saveState);
  const saveMessage = useCanvas((s) => s.saveMessage);
  const undo = useCanvas((s) => s.undo);
  const redo = useCanvas((s) => s.redo);
  const history = useCanvas((s) => s.history.length);
  const future = useCanvas((s) => s.future.length);

  return (
    <header className="mc-header">
      <div className="mc-brand">
        <span className="mc-brand__mark">MC</span>
        <div>
          <h1>{title}</h1>
          <p>
            rev {revision}
            {dirty ? <em> · 有未保存改动</em> : null}
          </p>
        </div>
      </div>

      <div className="mc-actions">
        <button
          className="mc-btn mc-btn--primary"
          disabled={runBusy || run?.status === 'running'}
          onClick={() => void startRun(selectedIds.length ? selectedIds : undefined)}
          title={selectedIds.length ? '只运行选中的节点（按拓扑序）' : '按拓扑序运行整张画布'}
        >
          {run?.status === 'running' ? '运行中…' : selectedIds.length ? `运行所选 ${selectedIds.length}` : '运行画布'}
        </button>
        {run ? (
          <span className={`mc-run mc-run--${run.status}`}>
            {run.status === 'running'
              ? '● 运行中'
              : run.status === 'failed'
                ? `✕ ${run.failed}/${run.total} 失败`
                : `✓ ${run.total} 节点完成`}
          </span>
        ) : null}
        <button className="mc-btn" onClick={undo} disabled={!history} title="⌘/Ctrl + Z">
          撤销 <kbd>{history}</kbd>
        </button>
        <button className="mc-btn" onClick={redo} disabled={!future} title="⌘/Ctrl + Shift + Z">
          重做 <kbd>{future}</kbd>
        </button>
        <Versions />
        <button className="mc-btn" onClick={onTogglePanel} title="显示/隐藏右侧面板">
          {panelOpen ? '收起面板' : '展开面板'}
        </button>
        <span className={`mc-save mc-save--${saveState}`}>{saveMessage || '已就绪'}</span>
      </div>
    </header>
  );
}

function Toast() {
  const toast = useCanvas((s) => s.toast);
  if (!toast) return null;
  return <div className={`mc-toast mc-toast--${toast.kind}`}>{toast.text}</div>;
}

export function App() {
  const load = useCanvas((s) => s.load);
  const [panelOpen, setPanelOpen] = useState(true);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const meta = event.metaKey || event.ctrlKey;
      if (!meta) return;
      if (event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) useCanvas.getState().redo();
        else useCanvas.getState().undo();
      }
      if (event.key.toLowerCase() === 's') {
        event.preventDefault();
        void useCanvas.getState().flushSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <ReactFlowProvider>
      <div className="mc-shell">
        <Header panelOpen={panelOpen} onTogglePanel={() => setPanelOpen((v) => !v)} />
        <div className="mc-body">
          <main className="mc-canvas">
            <FlowCanvas refitKey={panelOpen ? 1 : 0} />
            <Palette />
          </main>
          {panelOpen ? <Inspector /> : null}
        </div>
        <Toast />
      </div>
    </ReactFlowProvider>
  );
}
