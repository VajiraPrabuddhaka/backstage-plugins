import type { A2AJsonRpcResponse } from '../../api/OpenChoreoClientApi';
import {
  isPausedState,
  isSettledState,
  parseTaskResponse,
  taskReply,
  type A2ACallOutcome,
  type A2AMessageView,
  type A2ATaskView,
} from '../AgentA2A/a2aTask';

/**
 * Where a turn of the conversation is:
 * - sending: the message is on its way to the agent;
 * - waiting: the agent works on the task, which is polled;
 * - canceling: a cancel of the task is on its way;
 * - done: the task ended or paused, or the agent replied with a message;
 * - failed: the call failed or the agent answered with an error;
 * - stopped: the task took longer than the Playground waits, and may still
 *   be running.
 */
export type TurnPhase =
  | 'sending'
  | 'waiting'
  | 'canceling'
  | 'done'
  | 'failed'
  | 'stopped';

/** What went wrong in a turn, worded for the user. */
export interface TurnError {
  title: string;
  message: string;
}

/** One message of the user and what the agent made of it. */
export interface Turn {
  id: string;
  /** What the user sent. */
  text: string;
  startedAt: number;
  endedAt?: number;
  phase: TurnPhase;
  task?: A2ATaskView;
  /** The reply of the agent, as Markdown. */
  reply?: string;
  /** Parts of the reply that are not text, such as files. */
  otherParts?: number;
  error?: TurnError;
  /** A cancel that did not go through, while the task goes on. */
  notice?: string;
  /** The phase a cancel started from, to go back to if it fails. */
  cancelFrom?: TurnPhase;
}

export interface ConversationState {
  turns: Turn[];
  /** The conversation the next message continues, as the agent named it. */
  contextId?: string;
  /** The task the next message continues, when the task paused for input. */
  taskId?: string;
}

export const initialConversation: ConversationState = { turns: [] };

export type ConversationAction =
  | { type: 'sent'; turnId: string; text: string; at: number }
  | { type: 'task'; turnId: string; task: A2ATaskView; at: number }
  | { type: 'message'; turnId: string; message: A2AMessageView; at: number }
  | { type: 'canceling'; turnId: string }
  | { type: 'notice'; turnId: string; notice: string }
  | { type: 'failed'; turnId: string; error: TurnError; at: number }
  | { type: 'stopped'; turnId: string; at: number }
  | { type: 'resumed'; turnId: string }
  | { type: 'reset' };

/** The turn is still going: the composer waits for it. */
export const isActivePhase = (phase: TurnPhase) =>
  phase === 'sending' || phase === 'waiting' || phase === 'canceling';

function updateTurn(
  state: ConversationState,
  turnId: string,
  update: (turn: Turn) => Turn,
): ConversationState {
  return {
    ...state,
    turns: state.turns.map(turn => (turn.id === turnId ? update(turn) : turn)),
  };
}

/**
 * The conversation of the Playground. Each send adds a turn, and the task the
 * agent answers with moves it on until the task ends or pauses. The next
 * message continues the conversation of the last task (its contextId), and
 * continues the task itself when it paused for input.
 */
export function conversationReducer(
  state: ConversationState,
  action: ConversationAction,
): ConversationState {
  switch (action.type) {
    case 'sent':
      return {
        ...state,
        turns: [
          ...state.turns,
          {
            id: action.turnId,
            text: action.text,
            startedAt: action.at,
            phase: 'sending',
          },
        ],
      };
    case 'task': {
      const { task } = action;
      const turn = state.turns.find(t => t.id === action.turnId);
      // A poll that was in flight when the task ended says nothing new.
      if (!turn || (turn.phase === 'done' && !isSettledState(task.state))) {
        return state;
      }
      const settled = isSettledState(task.state);
      const reply = taskReply(task);
      let phase: TurnPhase = settled ? 'done' : 'waiting';
      if (!settled && turn.phase === 'canceling') phase = 'canceling';
      const next = updateTurn(state, action.turnId, t => ({
        ...t,
        task,
        phase,
        reply: reply ?? t.reply,
        otherParts: task.otherParts,
        endedAt: settled ? action.at : undefined,
      }));
      const isLast = state.turns[state.turns.length - 1]?.id === action.turnId;
      return isLast
        ? {
            ...next,
            contextId: task.contextId ?? state.contextId,
            taskId: isPausedState(task.state) ? task.id : undefined,
          }
        : next;
    }
    case 'message': {
      const { message } = action;
      if (!state.turns.some(t => t.id === action.turnId)) return state;
      return {
        ...updateTurn(state, action.turnId, t => ({
          ...t,
          phase: 'done',
          reply: message.text,
          otherParts: message.otherParts,
          endedAt: action.at,
        })),
        contextId: message.contextId ?? state.contextId,
        taskId: undefined,
      };
    }
    case 'canceling':
      return updateTurn(state, action.turnId, t =>
        t.phase === 'waiting' || t.phase === 'stopped'
          ? { ...t, phase: 'canceling', cancelFrom: t.phase, notice: undefined }
          : t,
      );
    case 'notice':
      return updateTurn(state, action.turnId, t => ({
        ...t,
        notice: action.notice,
        phase: t.phase === 'canceling' ? t.cancelFrom ?? 'waiting' : t.phase,
      }));
    case 'failed':
      return updateTurn(state, action.turnId, t => ({
        ...t,
        phase: 'failed',
        error: action.error,
        endedAt: action.at,
      }));
    case 'stopped':
      return updateTurn(state, action.turnId, t =>
        isActivePhase(t.phase)
          ? { ...t, phase: 'stopped', endedAt: action.at }
          : t,
      );
    case 'resumed':
      return updateTurn(state, action.turnId, t => ({
        ...t,
        phase: 'waiting',
        error: undefined,
        notice: undefined,
        endedAt: undefined,
      }));
    case 'reset':
      return initialConversation;
    default:
      return state;
  }
}

/** How a poll of a task ended. */
export type PollResult =
  | { kind: 'settled'; task: A2ATaskView }
  | { kind: 'timeout' }
  | { kind: 'aborted' }
  | { kind: 'error'; outcome: Exclude<A2ACallOutcome, { kind: 'task' }> }
  | { kind: 'failed'; error: unknown };

export interface PollTaskOptions {
  /** Reads the task once: a GetTask or tasks/get call. */
  getTask: () => Promise<A2AJsonRpcResponse>;
  /** Called with the task each time it is read. */
  onTask: (task: A2ATaskView) => void;
  intervalMs: number;
  /** How long to poll before giving up, from the first read. */
  timeoutMs: number;
  isAborted: () => boolean;
  /** Read the task once at the start, before the first wait. */
  immediate?: boolean;
  /** Failed reads in a row that are taken as a hiccup and tried again. */
  maxTransientFailures?: number;
  /** Whether a failed read may pass, such as a 502 of an agent restarting. */
  isTransient?: (error: unknown) => boolean;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

const defaultSleep = (ms: number) =>
  new Promise<void>(resolve => setTimeout(resolve, ms));

/**
 * Polls a task until it ends or pauses, the time runs out, or the caller
 * aborts. The proxy of the API cannot hold a request open while the agent
 * works, so a send returns at once and the task is read again every
 * interval. A JSON-RPC error, such as a task the agent does not know, ends
 * the poll, and so do failed reads, unless they are transient and fewer than
 * maxTransientFailures in a row.
 */
export async function pollTask(options: PollTaskOptions): Promise<PollResult> {
  const {
    getTask,
    onTask,
    intervalMs,
    timeoutMs,
    isAborted,
    immediate = false,
    maxTransientFailures = 2,
    isTransient = () => false,
    sleep = defaultSleep,
    now = Date.now,
  } = options;
  const deadline = now() + timeoutMs;
  let failures = 0;
  let first = true;

  for (;;) {
    if (!(first && immediate)) {
      await sleep(intervalMs);
    }
    first = false;
    if (isAborted()) return { kind: 'aborted' };
    if (now() > deadline) return { kind: 'timeout' };

    let response: A2AJsonRpcResponse;
    try {
      response = await getTask();
    } catch (error) {
      if (isAborted()) return { kind: 'aborted' };
      failures += 1;
      if (isTransient(error) && failures <= maxTransientFailures) continue;
      return { kind: 'failed', error };
    }
    if (isAborted()) return { kind: 'aborted' };
    failures = 0;

    const outcome = parseTaskResponse(response);
    if (outcome.kind !== 'task') return { kind: 'error', outcome };
    onTask(outcome.task);
    if (isSettledState(outcome.task.state)) {
      return { kind: 'settled', task: outcome.task };
    }
  }
}

/** Elapsed time, as the turns show it: 4.2 s, or 1 min 05 s. */
export function formatElapsed(ms: number): string {
  const seconds = Math.max(0, ms) / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.floor(seconds % 60);
  return `${minutes} min ${String(rest).padStart(2, '0')} s`;
}
