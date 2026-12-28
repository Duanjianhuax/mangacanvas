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
} from '../../shared/types';
import { fetchCanvas, saveCanvas, type SaveResponse } from './api';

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
