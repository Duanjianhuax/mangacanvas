import { create } from 'zustand';
import {
  applyEdgeChanges,
  applyNodeChanges,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
  type Connection,
} from '@xyflow/react';
import {
  NODE_SPECS,
  validateConnection,
  type CanvasEdge,
  type CanvasDoc,
  type CanvasNode,
  type CanvasNodeData,
  type NodeType,
  type RunEventPayload,
  type RunEventType,
  type RunStatus,
} from '../../shared/types';
import { fetchCanvas, retryNode, runEventsUrl, saveCanvas, startCanvasRun, type SaveResponse } from './api';

export type FlowNode = Node<CanvasNodeData, NodeType>;

interface Snapshot {
  nodes: FlowNode[];
  edges: Edge[];
}

export interface CanvasState {
  canvasId: string;
  title: string;
  revision: number;
  nodes: FlowNode[];
  edges: Edge[];
  loading: boolean;
  saving: boolean;
  dirty: boolean;
  saveState: 'idle' | 'saving' | 'saved' | 'conflict' | 'error';
  saveMessage: string;
  toast: { id: number; text: string; kind: 'info' | 'error' } | null;

  run: { id: string; status: RunStatus; total: number; failed: number } | null;
  runBusy: boolean;
  startRun: (nodeIds?: string[]) => Promise<void>;
  applyRunEvent: (type: RunEventType, payload: RunEventPayload) => void;
  retryOne: (nodeId: string) => Promise<void>;
  stopWatching: () => void;

  history: Snapshot[];
  future: Snapshot[];
  lastKey: string | null;
  lastTs: number;

  load: () => Promise<void>;
  beginEdit: (key?: string) => void;
  undo: () => void;
  redo: () => void;
  addNode: (type: NodeType, position: { x: number; y: number }) => void;
  onNodesChange: (changes: NodeChange<FlowNode>[]) => void;
  onEdgesChange: (changes: EdgeChange[]) => void;
  connect: (connection: Connection) => void;
  updateParam: (nodeId: string, key: string, value: string | number) => void;
  renameNode: (nodeId: string, label: string) => void;
  setNodeSize: (nodeId: string, width: number, height: number) => void;
  deleteSelection: () => void;
  notify: (text: string, kind?: 'info' | 'error') => void;
  clearToast: () => void;
  flushSave: () => Promise<void>;
}

const HISTORY_LIMIT = 100;
const COALESCE_MS = 400;

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let toastSeq = 0;

function toFlowNode(n: CanvasNode): FlowNode {
  return {
    id: n.id,
    type: n.type,
    position: n.position,
    data: { label: n.data.label ?? NODE_SPECS[n.type].label, params: { ...n.data.params } },
    ...(n.parentId ? { parentId: n.parentId } : {}),
  } as FlowNode;
}

function toFlowEdge(e: CanvasEdge): Edge {
  return {
    id: e.id,
    source: e.source,
    sourceHandle: e.sourceHandle,
    target: e.target,
    targetHandle: e.targetHandle,
    type: 'kindEdge',
  };
}

function persistable(nodes: FlowNode[]): CanvasNode[] {
  return nodes.map((n) => ({
    id: n.id,
    type: n.type as NodeType,
    position: { x: Math.round(n.position.x), y: Math.round(n.position.y) },
    data: { label: n.data.label, params: n.data.params },
    ...(n.parentId ? { parentId: n.parentId } : {}),
  }));
}

export function persistableEdges(edges: Edge[]): CanvasEdge[] {
  return edges.map((e) => ({
    id: e.id,
    source: e.source,
    sourceHandle: e.sourceHandle ?? '',
    target: e.target,
    targetHandle: e.targetHandle ?? '',
  }));
}

export const useCanvas = create<CanvasState>((set, get) => ({
  canvasId: 'demo',
  title: '未命名画布',
  revision: 0,
  nodes: [],
  edges: [],
  loading: true,
  saving: false,
  dirty: false,
  saveState: 'idle',
  saveMessage: '',
  toast: null,

  run: null,
  runBusy: false,

  history: [],
  future: [],
  lastKey: null,
  lastTs: 0,

  load: async () => {
    set({ loading: true });
    try {
      const doc: CanvasDoc = await fetchCanvas();
      set({
        canvasId: doc.id,
        title: doc.title,
        revision: doc.revision,
        nodes: doc.nodes.map(toFlowNode),
        edges: doc.edges.map(toFlowEdge),
        loading: false,
        dirty: false,
        saveState: 'saved',
        saveMessage: `rev ${doc.revision}`,
        history: [],
        future: [],
      });
    } catch (error) {
      set({
        loading: false,
        saveState: 'error',
        saveMessage: (error as Error).message,
      });
      get().notify(`加载失败：${(error as Error).message}`, 'error');
    }
  },

  beginEdit: (key) => {
    const { nodes, edges, history, lastKey, lastTs } = get();
    const now = Date.now();
    if (key && key === lastKey && now - lastTs < COALESCE_MS) {
      set({ lastTs: now });
      return;
    }
    const next = [...history, { nodes, edges }];
    if (next.length > HISTORY_LIMIT) next.shift();
    set({ history: next, future: [], lastKey: key ?? null, lastTs: now, dirty: true });
  },

  undo: () => {
    const { history, future, nodes, edges } = get();
    if (!history.length) {
      get().notify('没有可撤销的操作', 'info');
      return;
    }
    const prev = history[history.length - 1];
    set({
      nodes: prev.nodes,
      edges: prev.edges,
      history: history.slice(0, -1),
      future: [...future, { nodes, edges }],
      lastKey: null,
      dirty: true,
    });
    scheduleSave(get);
  },

  redo: () => {
    const { history, future, nodes, edges } = get();
    if (!future.length) {
      get().notify('没有可重做的操作', 'info');
      return;
    }
    const next = future[future.length - 1];
    set({
      nodes: next.nodes,
      edges: next.edges,
      future: future.slice(0, -1),
      history: [...history, { nodes, edges }],
      lastKey: null,
      dirty: true,
    });
    scheduleSave(get);
  },

  addNode: (type, position) => {
    get().beginEdit(`add:${type}`);
    const spec = NODE_SPECS[type];
    const params: Record<string, string | number> = {};
    for (const p of spec.params) params[p.key] = p.default;
    const node: FlowNode = {
      id: `${type}_${Math.random().toString(36).slice(2, 8)}`,
      type,
      position,
      selected: true,
      data: { label: spec.label, params },
    };
    set((state) => ({
      nodes: [...state.nodes.map((n) => (n.selected ? { ...n, selected: false } : n)), node],
      future: [],
    }));
    scheduleSave(get);
  },

  // React Flow discovers node sizes through ResizeObserver + requestAnimationFrame. Both are
  // unavailable in some embedded/headless renderers, which leaves nodes `visibility: hidden`
  // and makes fitView a no-op. The card measures itself synchronously instead.
  setNodeSize: (nodeId, width, height) =>
    set((state) => {
      const node = state.nodes.find((n) => n.id === nodeId);
      if (!node || (node.width === width && node.height === height)) return state;
      return { nodes: state.nodes.map((n) => (n.id === nodeId ? { ...n, width, height } : n)) };
    }),

  onNodesChange: (changes) => {
    const removal = changes.some((c) => c.type === 'remove');
    if (removal) get().beginEdit('remove:nodes');
    set((state) => ({ nodes: applyNodeChanges(changes, state.nodes) }));
    // `dimensions` fires on mount/layout — only real removals should dirty the document
    if (changes.some((c) => c.type === 'remove')) scheduleSave(get);
  },

  onEdgesChange: (changes) => {
    const removal = changes.some((c) => c.type === 'remove');
    if (removal) get().beginEdit('remove:edges');
    set((state) => ({ edges: applyEdgeChanges(changes, state.edges) }));
    if (removal) scheduleSave(get);
  },

  connect: (connection) => {
    const { nodes, edges } = get();
    const result = validateConnection(
      persistable(nodes),
      persistableEdges(edges),
      {
        source: connection.source,
        sourceHandle: connection.sourceHandle ?? '',
        target: connection.target,
        targetHandle: connection.targetHandle ?? '',
      },
    );
    if (!result.ok) {
      get().notify(result.message, 'error');
      return;
    }
    get().beginEdit('connect');
    const edge: Edge = {
      id: `e_${Math.random().toString(36).slice(2, 8)}`,
      source: connection.source,
      sourceHandle: connection.sourceHandle,
      target: connection.target,
      targetHandle: connection.targetHandle,
      type: 'kindEdge',
    };
    set((state) => ({ edges: [...state.edges, edge] }));
    scheduleSave(get);
  },

  updateParam: (nodeId, key, value) => {
    get().beginEdit(`param:${nodeId}:${key}`);
    set((state) => ({
      nodes: state.nodes.map((n) =>
        n.id === nodeId ? { ...n, data: { ...n.data, params: { ...n.data.params, [key]: value } } } : n,
      ),
    }));
    scheduleSave(get);
  },

  renameNode: (nodeId, label) => {
    get().beginEdit(`label:${nodeId}`);
    set((state) => ({
      nodes: state.nodes.map((n) => (n.id === nodeId ? { ...n, data: { ...n.data, label } } : n)),
    }));
    scheduleSave(get);
  },

  deleteSelection: () => {
    const { nodes, edges } = get();
    const selectedNodes = new Set(nodes.filter((n) => n.selected).map((n) => n.id));
    const selectedEdges = new Set(edges.filter((e) => e.selected).map((e) => e.id));
    if (!selectedNodes.size && !selectedEdges.size) {
      get().notify('先选中节点或连线', 'info');
      return;
    }
    get().beginEdit('delete');
    set({
      nodes: nodes.filter((n) => !selectedNodes.has(n.id)),
      edges: edges.filter(
        (e) => !selectedEdges.has(e.id) && !selectedNodes.has(e.source) && !selectedNodes.has(e.target),
      ),
    });
    scheduleSave(get);
  },

  notify: (text, kind = 'info') => {
    if (toastTimer) clearTimeout(toastTimer);
    set({ toast: { id: ++toastSeq, text, kind } });
    toastTimer = setTimeout(() => set({ toast: null }), 3200);
  },

  clearToast: () => set({ toast: null }),

  startRun: async (nodeIds) => {
    if (get().runBusy) return;
    set({ runBusy: true });
    try {
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      await get().flushSave();

      // reset runtime visuals so a re-run does not show stale progress
      set((state) => ({
        nodes: state.nodes.map((n) => ({
          ...n,
          data: { ...n.data, run: undefined, previewUrl: undefined, resultText: undefined },
        })),
      }));

      const info = await startCanvasRun(nodeIds);
      set({
        run: { id: info.id, status: 'running', total: info.nodeIds.length, failed: 0 },
        runBusy: false,
      });
      openRunStream(get, info.id);
    } catch (error) {
      set({ runBusy: false });
      get().notify(`启动运行失败：${(error as Error).message}`, 'error');
    }
  },

  applyRunEvent: (type, payload) => {
    const nodeId = payload.nodeId;
    const patchNode = (updater: (data: CanvasNodeData) => CanvasNodeData) =>
      set((state) => ({
        nodes: state.nodes.map((n) => (n.id === nodeId ? { ...n, data: updater(n.data) } : n)),
      }));

    switch (type) {
      case 'run.started':
        set((state) => ({
          run: {
            id: payload.runId,
            status: 'running',
            total: payload.nodeIds?.length ?? state.run?.total ?? 0,
            failed: 0,
          },
        }));
        break;
      case 'node.queued':
        patchNode((data) => ({ ...data, run: { status: 'queued', taskId: String(payload.taskId) } }));
        break;
      case 'node.progress':
        patchNode((data) => ({
          ...data,
          run: { status: 'running', taskId: String(payload.taskId), progress: Number(payload.progress ?? 0) },
        }));
        break;
      case 'node.succeeded':
        patchNode((data) => ({
          ...data,
          run: { status: 'succeeded', taskId: String(payload.taskId), assetId: String(payload.assetId) },
          previewUrl: payload.previewUrl,
          resultText: payload.text,
        }));
        break;
      case 'node.failed':
        patchNode((data) => ({
          ...data,
          run: {
            status: 'failed',
            taskId: String(payload.taskId),
            reason: String(payload.reason ?? '未知错误'),
            retryable: Boolean(payload.retryable),
          },
        }));
        break;
      case 'run.finished':
        set((state) => ({
          run: state.run
            ? {
                ...state.run,
                status: payload.status ?? 'succeeded',
                failed: Number(payload.failed ?? 0),
                total: Number(payload.total ?? state.run.total),
              }
            : null,
        }));
        if (runSource) {
          runSource.close();
          runSource = null;
        }
        if ((payload.failed ?? 0) > 0) get().notify(`运行结束：${payload.failed} 个节点失败`, 'error');
        else get().notify('运行完成', 'info');
        break;
      default:
        break;
    }
  },

  retryOne: async (nodeId) => {
    const runId = get().run?.id;
    if (!runId) {
      get().notify('还没有可重试的运行', 'error');
      return;
    }
    try {
      await retryNode(runId, nodeId);
      openRunStream(get, runId);
    } catch (error) {
      get().notify(`重试失败：${(error as Error).message}`, 'error');
    }
  },

  stopWatching: () => {
    if (runSource) {
      runSource.close();
      runSource = null;
    }
  },

  flushSave: async () => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    const { title, revision, nodes, edges, saving } = get();
    if (saving) return;
    set({ saving: true, saveState: 'saving', saveMessage: '保存中…' });
    try {
      let res: SaveResponse = await saveCanvas({
        revision,
        title,
        nodes: persistable(nodes),
        edges: persistableEdges(edges),
      });

      if (!res.ok && res.code === 'revision_conflict') {
        // last-write-wins: adopt the remote revision counter, keep our local content,
        // then retry once. Documented tradeoff for P0; real merging lands with CRDT (P2).
        const remote = await fetchCanvas();
        res = await saveCanvas({
          revision: remote.revision,
          title,
          nodes: persistable(nodes),
          edges: persistableEdges(edges),
        });
      }

      if (!res.ok || !res.doc) {
        set({ saving: false, saveState: 'conflict', saveMessage: res.message ?? '版本冲突，需手动处理' });
        get().notify(`保存失败：${res.message ?? '未知原因'}`, 'error');
        return;
      }

      const saved = res.doc;
      set({
        saving: false,
        revision: saved.revision,
        dirty: false,
        saveState: 'saved',
        saveMessage: `rev ${saved.revision} · ${new Date(saved.updatedAt).toLocaleTimeString('zh-CN')}`,
      });
    } catch (error) {
      set({ saving: false, saveState: 'error', saveMessage: (error as Error).message });
      get().notify(`保存失败：${(error as Error).message}`, 'error');
    }
  },
}));

let runSource: EventSource | null = null;

function openRunStream(get: () => CanvasState, runId: string): void {
  if (runSource) runSource.close();
  const source = new EventSource(runEventsUrl(runId));
  runSource = source;

  const types: RunEventType[] = [
    'run.started',
    'node.queued',
    'node.progress',
    'node.succeeded',
    'node.failed',
    'run.finished',
  ];

  for (const type of types) {
    source.addEventListener(type, (event) => {
      try {
        const payload = JSON.parse((event as MessageEvent).data) as RunEventPayload;
        get().applyRunEvent(type, payload);
      } catch {
        // malformed frame — ignore, the stream stays open
      }
    });
  }

  source.onerror = () => {
    // EventSource reconnects on its own and sends Last-Event-ID; only surface a hint.
    get().notify('进度连接中断，正在自动重连…', 'error');
  };
}

function scheduleSave(get: () => CanvasState): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void get().flushSave();
  }, 800);
}

/** Used by the canvas while dragging: one history entry per drag gesture. */
export function beginDrag(key: string): void {
  useCanvas.getState().beginEdit(key);
}
