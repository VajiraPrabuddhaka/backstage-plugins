import type {
  A2AJsonRpcError,
  A2AJsonRpcResponse,
} from '../../api/OpenChoreoClientApi';
import { asArray, asRecord, asString } from './a2aProtocol';

/**
 * The state of an A2A task, the same for both versions: A2A 1.0 sends
 * TASK_STATE_WORKING where A2A 0.3 sends working.
 */
export type A2ATaskState =
  | 'submitted'
  | 'working'
  | 'input-required'
  | 'auth-required'
  | 'completed'
  | 'failed'
  | 'canceled'
  | 'rejected'
  | 'unknown';

const TERMINAL_STATES: A2ATaskState[] = [
  'completed',
  'failed',
  'canceled',
  'rejected',
];
const PAUSED_STATES: A2ATaskState[] = ['input-required', 'auth-required'];

/** Maps a state of either version, such as TASK_STATE_INPUT_REQUIRED, to one. */
export function normalizeTaskState(raw: unknown): A2ATaskState {
  const state = String(raw ?? '')
    .toLowerCase()
    .replace(/^task_state_/, '')
    .replace(/_/g, '-');
  switch (state) {
    case 'submitted':
    case 'working':
    case 'input-required':
    case 'auth-required':
    case 'completed':
    case 'failed':
    case 'rejected':
      return state;
    case 'canceled':
    case 'cancelled':
      return 'canceled';
    default:
      return 'unknown';
  }
}

/** The task has ended and changes no more. */
export const isTerminalState = (state: A2ATaskState) =>
  TERMINAL_STATES.includes(state);

/** The task waits on the user: for input, or to authenticate. */
export const isPausedState = (state: A2ATaskState) =>
  PAUSED_STATES.includes(state);

/** Nothing more happens until the user acts, so polling can stop. */
export const isSettledState = (state: A2ATaskState) =>
  isTerminalState(state) || isPausedState(state);

const STATE_LABELS: Record<A2ATaskState, string> = {
  submitted: 'Submitted',
  working: 'Working',
  'input-required': 'Input required',
  'auth-required': 'Auth required',
  completed: 'Completed',
  failed: 'Failed',
  canceled: 'Canceled',
  rejected: 'Rejected',
  unknown: 'Unknown',
};

export const taskStateLabel = (state: A2ATaskState) => STATE_LABELS[state];

/**
 * The text of the parts of a message or an artifact, and how many parts are
 * not text. A text part is { text } in A2A 1.0, and { kind: "text", text }
 * in A2A 0.3.
 */
export function partsText(parts: unknown): {
  text: string;
  otherParts: number;
} {
  const texts: string[] = [];
  let otherParts = 0;
  for (const raw of asArray(parts)) {
    const part = asRecord(raw);
    const text = part && typeof part.text === 'string' ? part.text : undefined;
    if (text !== undefined && (!part?.kind || part.kind === 'text')) {
      texts.push(text);
    } else {
      otherParts += 1;
    }
  }
  return { text: texts.join('\n\n'), otherParts };
}

/** A task as the views show it. */
export interface A2ATaskView {
  id: string;
  contextId?: string;
  state: A2ATaskState;
  /** The state as the agent sent it, such as TASK_STATE_WORKING. */
  rawState?: string;
  /** The text of the latest status message of the agent. */
  statusText?: string;
  /** The text of the artifacts, which hold the answer of a completed task. */
  artifactText?: string;
  /** Parts of the artifacts and the status message that are not text. */
  otherParts: number;
}

/** Reads a task of either version, or undefined for anything else. */
export function parseTask(raw: unknown): A2ATaskView | undefined {
  const task = asRecord(raw);
  const id = asString(task?.id);
  const status = asRecord(task?.status);
  if (!task || !id || !status) return undefined;

  const statusParts = partsText(asRecord(status.message)?.parts);
  const artifactTexts: string[] = [];
  let otherParts = statusParts.otherParts;
  for (const artifact of asArray(task.artifacts)) {
    const parts = partsText(asRecord(artifact)?.parts);
    if (parts.text) artifactTexts.push(parts.text);
    otherParts += parts.otherParts;
  }
  return {
    id,
    contextId: asString(task.contextId),
    state: normalizeTaskState(status.state),
    rawState: asString(status.state),
    statusText: statusParts.text || undefined,
    artifactText: artifactTexts.join('\n\n') || undefined,
    otherParts,
  };
}

/**
 * The reply of the agent in a task: the text of its artifacts, or else the
 * text of its latest status message, which is where an agent asks for input
 * or says why it failed.
 */
export function taskReply(task: A2ATaskView): string | undefined {
  return task.artifactText ?? task.statusText;
}

/** A message of the agent, sent instead of a task. */
export interface A2AMessageView {
  contextId?: string;
  taskId?: string;
  text: string;
  otherParts: number;
}

function parseMessage(raw: unknown): A2AMessageView | undefined {
  const message = asRecord(raw);
  if (!message || !Array.isArray(message.parts)) return undefined;
  return {
    contextId: asString(message.contextId),
    taskId: asString(message.taskId),
    ...partsText(message.parts),
  };
}

/** What a JSON-RPC call to the agent came back with. */
export type A2ACallOutcome =
  | { kind: 'task'; task: A2ATaskView }
  | { kind: 'message'; message: A2AMessageView }
  | { kind: 'error'; error: A2AJsonRpcError }
  | { kind: 'invalid'; reason: string };

/**
 * Reads the response to a send. An A2A 1.0 agent answers with
 * { task } or { message }, and an A2A 0.3 agent with the task or the
 * message itself, told apart by kind. A JSON-RPC error comes as it is.
 */
export function parseSendResponse(
  response: A2AJsonRpcResponse,
): A2ACallOutcome {
  if (response.error) return { kind: 'error', error: response.error };
  const result = asRecord(response.result);
  if (result) {
    const task = parseTask(result.task);
    if (task) return { kind: 'task', task };
    const message = parseMessage(result.message);
    if (message) return { kind: 'message', message };
    if (result.kind === 'message') {
      const direct = parseMessage(result);
      if (direct) return { kind: 'message', message: direct };
    }
    const directTask = parseTask(result);
    if (directTask) return { kind: 'task', task: directTask };
  }
  return {
    kind: 'invalid',
    reason: 'The agent answered with neither a task nor a message.',
  };
}

/**
 * Reads the response to reading or canceling a task, which is the task
 * itself in both versions, or a JSON-RPC error.
 */
export function parseTaskResponse(
  response: A2AJsonRpcResponse,
): A2ACallOutcome {
  if (response.error) return { kind: 'error', error: response.error };
  const task = parseTask(response.result);
  return task
    ? { kind: 'task', task }
    : { kind: 'invalid', reason: 'The agent did not answer with a task.' };
}

/** Names of the JSON-RPC and A2A error codes. */
const JSON_RPC_ERROR_NAMES: Record<number, string> = {
  [-32700]: 'Parse error',
  [-32600]: 'Invalid request',
  [-32601]: 'Method not found',
  [-32602]: 'Invalid params',
  [-32603]: 'Internal error',
  [-32001]: 'Task not found',
  [-32002]: 'Task cannot be canceled',
  [-32003]: 'Push notifications not supported',
  [-32004]: 'Operation not supported',
  [-32005]: 'Content type not supported',
  [-32006]: 'Invalid agent response',
  [-32007]: 'Extended card not configured',
  [-32008]: 'Extension support required',
  [-32009]: 'Version not supported',
};

/** A JSON-RPC error of the agent, named by its code when it is a known one. */
export function describeJsonRpcError(error: A2AJsonRpcError): string {
  const name = JSON_RPC_ERROR_NAMES[error.code] ?? 'JSON-RPC error';
  return error.message
    ? `${name} (${error.code}): ${error.message}`
    : `${name} (${error.code})`;
}
