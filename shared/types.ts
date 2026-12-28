/**
 * Shared canvas contracts — imported by the web app, the API server and (later) the MCP server.
 * Keeping one source of truth here is the point: ports, specs, errors and validation are
 * identical on every side of the wire.
 */

export type PortKind = 'text' | 'image' | 'video' | 'audio' | 'json';

export type NodeType =
  | 'text'
  | 'llm'
  | 'image-gen'
  | 'video-gen'
  | 'tts'
  | 'output'
  | 'group';

export type ParamType = 'text' | 'textarea' | 'number' | 'select';

export interface PortDef {
  id: string;
  label: string;
  kind: PortKind;
  required?: boolean;
  /** Kinds this port will accept as a source. Defaults to [kind]. */
  accepts?: PortKind[];
}

export interface ParamDef {
  key: string;
  label: string;
  type: ParamType;
  options?: Array<{ value: string; label: string }>;
  default: string | number;
  hint?: string;
}

export interface NodeSpec {
  type: NodeType;
  label: string;
  category: 'input' | 'model' | 'transform' | 'sink' | 'container';
  accent: string;
  inputs: PortDef[];
  outputs: PortDef[];
  params: ParamDef[];
}

export const PORT_COLORS: Record<PortKind, string> = {
  text: '#7dd3fc',
  image: '#c084fc',
  video: '#fb923c',
  audio: '#4ade80',
  json: '#94a3b8',
};

export const NODE_SPECS: Record<NodeType, NodeSpec> = {
  text: {
    type: 'text',
    label: '文本',
    category: 'input',
    accent: '#38bdf8',
    inputs: [],
    outputs: [{ id: 'out', label: '文本', kind: 'text' }],
    params: [
      { key: 'body', label: '内容', type: 'textarea', default: '一个雨夜的旧书店，少女推开木门。' },
    ],
  },
  llm: {
    type: 'llm',
    label: 'LLM',
    category: 'model',
    accent: '#a78bfa',
    inputs: [
      { id: 'prompt', label: '提示词', kind: 'text', required: true },
      { id: 'ref', label: '参考图', kind: 'image' },
    ],
    outputs: [{ id: 'out', label: '文本', kind: 'text' }],
    params: [
      {
        key: 'model',
        label: '模型',
        type: 'select',
        default: 'mock-small',
        options: [
          { value: 'mock-small', label: 'mock-small（快）' },
          { value: 'mock-large', label: 'mock-large（慢）' },
        ],
      },
      { key: 'temperature', label: '温度', type: 'number', default: 0.7 },
      { key: 'system', label: '系统提示', type: 'text', default: '你是漫剧分镜编剧。' },
    ],
  },
  'image-gen': {
    type: 'image-gen',
    label: '文生图',
    category: 'model',
    accent: '#f472b6',
    inputs: [
      { id: 'prompt', label: '提示词', kind: 'text', required: true },
      { id: 'ref', label: '参考图', kind: 'image' },
    ],
    outputs: [{ id: 'out', label: '图片', kind: 'image' }],
    params: [
      {
        key: 'model',
        label: '模型',
        type: 'select',
        default: 'mock-seedream',
        options: [
          { value: 'mock-seedream', label: 'mock-seedream' },
          { value: 'mock-kling', label: 'mock-kling' },
        ],
      },
      {
        key: 'ratio',
        label: '画幅',
        type: 'select',
        default: '16:9',
        options: [
          { value: '1:1', label: '1:1' },
          { value: '4:3', label: '4:3' },
          { value: '16:9', label: '16:9' },
          { value: '9:16', label: '9:16' },
        ],
      },
      { key: 'seed', label: '种子', type: 'number', default: 42 },
    ],
  },
  'video-gen': {
    type: 'video-gen',
    label: '图生视频',
    category: 'model',
    accent: '#fb923c',
    inputs: [
      { id: 'prompt', label: '提示词', kind: 'text' },
      { id: 'ref', label: '首帧', kind: 'image', required: true },
    ],
    outputs: [{ id: 'out', label: '视频', kind: 'video' }],
    params: [
      {
        key: 'model',
        label: '模型',
        type: 'select',
        default: 'mock-seedance',
        options: [
          { value: 'mock-seedance', label: 'mock-seedance' },
          { value: 'mock-minimax', label: 'mock-minimax' },
        ],
      },
      { key: 'duration', label: '时长(秒)', type: 'number', default: 5 },
    ],
  },
  tts: {
    type: 'tts',
    label: 'TTS',
    category: 'model',
    accent: '#4ade80',
    inputs: [{ id: 'text', label: '台词', kind: 'text', required: true }],
    outputs: [{ id: 'out', label: '音频', kind: 'audio' }],
    params: [
      {
        key: 'voice',
        label: '音色',
        type: 'select',
        default: 'mock-female',
        options: [
          { value: 'mock-female', label: '女声' },
          { value: 'mock-male', label: '男声' },
        ],
      },
    ],
  },
  group: {
    type: 'group',
    label: '分组',
    category: 'container',
    accent: '#64748b',
    inputs: [],
    outputs: [],
    params: [{ key: 'label', label: '名称', type: 'text', default: '分组' }],
  },
  output: {
    type: 'output',
    label: '输出',
    category: 'sink',
    accent: '#facc15',
    inputs: [
      {
        id: 'in',
        label: '任意',
        kind: 'json',
        accepts: ['text', 'image', 'video', 'audio', 'json'],
      },
    ],
    outputs: [],
    params: [
      {
        key: 'label',
        label: '命名',
        type: 'text',
        default: '成片素材',
      },
    ],
  },
};

export const NODE_TYPES = Object.keys(NODE_SPECS) as NodeType[];

/* ---------------------------------- doc ---------------------------------- */

export type RunState =
  | { status: 'idle' }
  | { status: 'queued'; taskId: string }
  | { status: 'running'; taskId: string; progress: number }
  | { status: 'succeeded'; taskId: string; assetId: string }
  | { status: 'failed'; taskId: string; reason: string; retryable: boolean };

export interface CanvasNodeData {
  label?: string;
  params: Record<string, string | number>;
  /** runtime only — never persisted into the undo stack */
  run?: RunState;
  previewUrl?: string;
  [key: string]: unknown;
}

export interface CanvasNode {
  id: string;
  type: NodeType;
  position: { x: number; y: number };
  data: CanvasNodeData;
  parentId?: string;
  width?: number;
  height?: number;
}

export interface CanvasEdge {
  id: string;
  source: string;
  sourceHandle: string;
  target: string;
  targetHandle: string;
}

export interface CanvasDoc {
  id: string;
  title: string;
  revision: number;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  updatedAt: string;
}

/* -------------------------------- errors --------------------------------- */

export const ERROR_CODES = {
  revisionConflict: 'revision_conflict',
  portKindMismatch: 'port_kind_mismatch',
  cycleDetected: 'cycle_detected',
  unknownPort: 'unknown_port',
  unknownNode: 'unknown_node',
  selfLoop: 'self_loop',
  badRequest: 'bad_request',
  notFound: 'not_found',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export interface ApiError {
  code: ErrorCode | string;
  message: string;
  detail?: unknown;
}

/* ------------------------------- validation ------------------------------- */

export interface ValidationOk {
  ok: true;
}

export interface ValidationFail {
  ok: false;
  code: ErrorCode;
  message: string;
}

export type ValidationResult = ValidationOk | ValidationFail;

export function parseHandle(handle: string | null | undefined): { side: 'in' | 'out'; port: string } | null {
  if (!handle) return null;
  const [side, port] = handle.split(':');
  if ((side !== 'in' && side !== 'out') || !port) return null;
  return { side, port };
}

export function portDef(node: CanvasNode, side: 'in' | 'out', portId: string): PortDef | undefined {
  const spec = NODE_SPECS[node.type];
  if (!spec) return undefined;
  return (side === 'in' ? spec.inputs : spec.outputs).find((p) => p.id === portId);
}

/** Would adding source->target create a cycle? */
export function createsCycle(edges: CanvasEdge[], source: string, target: string): boolean {
  if (source === target) return true;
  const adjacency = new Map<string, string[]>();
  for (const e of [...edges, { id: '_new', source, sourceHandle: '', target, targetHandle: '' }]) {
    const list = adjacency.get(e.source) ?? [];
    list.push(e.target);
    adjacency.set(e.source, list);
  }
  const stack = [target];
  const seen = new Set<string>();
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === source) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const next of adjacency.get(cur) ?? []) stack.push(next);
  }
  return false;
}

export function canConnectPorts(from: PortDef, to: PortDef): ValidationResult {
  const accepts = to.accepts ?? [to.kind];
  if (!accepts.includes(from.kind)) {
    return {
      ok: false,
      code: ERROR_CODES.portKindMismatch,
      message: `${from.kind} 不能连到 ${to.label}（需要 ${accepts.join(' / ')}）`,
    };
  }
  return { ok: true };
}

export interface ConnectInput {
  source: string;
  sourceHandle: string;
  target: string;
  targetHandle: string;
}

export function validateConnection(
  nodes: CanvasNode[],
  edges: CanvasEdge[],
  input: ConnectInput,
): ValidationResult {
  const sourceNode = nodes.find((n) => n.id === input.source);
  const targetNode = nodes.find((n) => n.id === input.target);
  if (!sourceNode) return { ok: false, code: ERROR_CODES.unknownNode, message: `节点不存在: ${input.source}` };
  if (!targetNode) return { ok: false, code: ERROR_CODES.unknownNode, message: `节点不存在: ${input.target}` };
  if (input.source === input.target) {
    return { ok: false, code: ERROR_CODES.selfLoop, message: '不能连到自己' };
  }
  const sp = parseHandle(input.sourceHandle);
  const tp = parseHandle(input.targetHandle);
  if (!sp || !tp) return { ok: false, code: ERROR_CODES.unknownPort, message: '端口格式错误' };
  const from = portDef(sourceNode, sp.side, sp.port);
  const to = portDef(targetNode, tp.side, tp.port);
  if (!from || !to) return { ok: false, code: ERROR_CODES.unknownPort, message: '端口不存在' };

  const kindCheck = canConnectPorts(from, to);
  if (!kindCheck.ok) return kindCheck;

  if (createsCycle(edges, input.source, input.target)) {
    return { ok: false, code: ERROR_CODES.cycleDetected, message: '会形成环，已拒绝' };
  }
  return { ok: true };
}

/** Has every required input of the node been wired? */
export function missingRequiredPorts(node: CanvasNode, edges: CanvasEdge[]): PortDef[] {
  const spec = NODE_SPECS[node.type];
  if (!spec) return [];
  const wired = new Set(
    edges.filter((e) => e.target === node.id).map((e) => parseHandle(e.targetHandle)?.port ?? ''),
  );
  return spec.inputs.filter((p) => p.required && !wired.has(p.id));
}

/* -------------------------------- runs ----------------------------------- */

export type RunStatus = 'running' | 'succeeded' | 'failed' | 'canceled';

export interface RunInfo {
  id: string;
  canvasId: string;
  status: RunStatus;
  nodeIds: string[];
  createdAt: string;
  finishedAt?: string;
}

export type RunEventType =
  | 'run.started'
  | 'node.queued'
  | 'node.progress'
  | 'node.succeeded'
  | 'node.failed'
  | 'run.finished';

export interface RunEventPayload {
  runId: string;
  nodeIds?: string[];
  nodeId?: string;
  taskId?: string;
  progress?: number;
  assetId?: string;
  previewUrl?: string;
  text?: string;
  reason?: string;
  retryable?: boolean;
  code?: string;
  status?: RunStatus;
  total?: number;
  failed?: number;
  retry?: boolean;
}

export const NODE_FALLBACK_SIZE = { width: 236, height: 92 };
