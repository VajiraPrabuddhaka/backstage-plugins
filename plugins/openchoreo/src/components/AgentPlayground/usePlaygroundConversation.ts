import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { Entity } from '@backstage/catalog-model';
import { ResponseError } from '@backstage/errors';
import type {
  A2AJsonRpcRequest,
  A2AJsonRpcResponse,
  OpenChoreoClientApi,
} from '../../api/OpenChoreoClientApi';
import { getErrorMessage } from '../../utils/errorUtils';
import {
  buildCancelTaskRequest,
  buildGetTaskRequest,
  buildSendMessageRequest,
  type A2AProtocolVersion,
} from '../AgentA2A/a2aProtocol';
import {
  describeJsonRpcError,
  isSettledState,
  parseSendResponse,
  parseTaskResponse,
  type A2ACallOutcome,
} from '../AgentA2A/a2aTask';
import { describeA2AError } from '../AgentA2A/a2aErrors';
import {
  conversationReducer,
  initialConversation,
  isActivePhase,
  pollTask,
  type ConversationState,
  type Turn,
  type TurnError,
} from './conversation';

/** How often a task is read while the agent works on it. */
export const POLL_INTERVAL_MS = 1500;
/** How long the Playground waits for a task before it stops polling. */
export const POLL_TIMEOUT_MS = 3 * 60_000;
/** The inspector keeps this many exchanges, the latest ones. */
const MAX_EXCHANGES = 200;

/** One JSON-RPC request to the agent and what came back, for the inspector. */
export interface InspectorExchange {
  id: string;
  method: string;
  request: A2AJsonRpcRequest;
  startedAt: number;
  durationMs?: number;
  response?: A2AJsonRpcResponse;
  /** The call failed before the agent answered, such as with a 502. */
  failure?: { status?: number; message: string };
}

/** A random id for a message or a request. */
export function newA2AId(): string {
  const cryptoApi = globalThis.crypto as Crypto | undefined;
  if (cryptoApi?.randomUUID) return cryptoApi.randomUUID();
  return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;
}

/** A failed read that may pass: the agent restarting, or the network. */
function isTransient(error: unknown): boolean {
  return error instanceof ResponseError ? error.statusCode >= 500 : true;
}

function outcomeError(
  outcome: Exclude<A2ACallOutcome, { kind: 'task' }>,
): TurnError {
  if (outcome.kind === 'error') {
    return {
      title: 'The agent answered with an error',
      message: describeJsonRpcError(outcome.error),
    };
  }
  return {
    title: 'The agent answered in an unexpected way',
    message: outcome.kind === 'invalid' ? outcome.reason : '',
  };
}

const lastTurn = (state: ConversationState): Turn | undefined =>
  state.turns[state.turns.length - 1];

export interface UsePlaygroundConversationOptions {
  client: Pick<OpenChoreoClientApi, 'invokeAgent'>;
  entity: Entity;
  /** The binding of the agent in the environment to talk to. */
  bindingName: string;
  /** The display name of the environment, for messages. */
  environment: string;
  /** The A2A version of the agent, from its card. */
  version: A2AProtocolVersion;
  pollIntervalMs?: number;
  timeoutMs?: number;
  newId?: () => string;
}

export interface PlaygroundConversation {
  state: ConversationState;
  exchanges: InspectorExchange[];
  /** A turn is in progress, so the composer waits. */
  busy: boolean;
  send: (text: string) => Promise<void>;
  cancel: () => Promise<void>;
  /** Polls the task of the last turn again, after it stopped or failed. */
  checkAgain: () => Promise<void>;
  /** Starts a new conversation: forgets the turns and the context. */
  reset: () => void;
  /** Reads a task by id, outside the conversation, for the inspector. */
  lookupTask: (
    taskId: string,
  ) => Promise<A2ACallOutcome | { kind: 'failed'; error: TurnError }>;
}

/**
 * Talks to an agent in one environment over A2A through the proxy of the
 * API: sends the user's message, polls the task the agent answers with until
 * it ends or pauses, and cancels it on request. Every JSON-RPC request and
 * response is kept for the inspector. Nothing is stored: a new conversation,
 * or leaving the page, forgets it.
 */
export function usePlaygroundConversation(
  options: UsePlaygroundConversationOptions,
): PlaygroundConversation {
  const {
    client,
    entity,
    bindingName,
    environment,
    version,
    pollIntervalMs = POLL_INTERVAL_MS,
    timeoutMs = POLL_TIMEOUT_MS,
    newId = newA2AId,
  } = options;
  const [state, dispatch] = useReducer(
    conversationReducer,
    initialConversation,
  );
  const [exchanges, setExchanges] = useState<InspectorExchange[]>([]);
  const stateRef = useRef(state);
  stateRef.current = state;
  // The turn that holds the composer. Set before the first await, so a second
  // click cannot send the same message twice.
  const busyRef = useRef<string | null>(null);
  // The poll that runs, if any; a new poll, a cancel or a reset aborts it.
  const runRef = useRef({ aborted: true });
  // Bumped by a reset, so a call that returns afterwards is dropped.
  const generationRef = useRef(0);

  useEffect(
    () => () => {
      runRef.current.aborted = true;
      generationRef.current += 1;
    },
    [],
  );

  const call = useCallback(
    async (request: A2AJsonRpcRequest): Promise<A2AJsonRpcResponse> => {
      const id = newId();
      const startedAt = Date.now();
      setExchanges(list =>
        [...list, { id, method: request.method, request, startedAt }].slice(
          -MAX_EXCHANGES,
        ),
      );
      const settle = (patch: Partial<InspectorExchange>) =>
        setExchanges(list =>
          list.map(e =>
            e.id === id
              ? { ...e, ...patch, durationMs: Date.now() - startedAt }
              : e,
          ),
        );
      try {
        const response = await client.invokeAgent(entity, bindingName, request);
        settle({ response });
        return response;
      } catch (error) {
        settle({
          failure: {
            status:
              error instanceof ResponseError ? error.statusCode : undefined,
            message: getErrorMessage(error),
          },
        });
        throw error;
      }
    },
    [client, entity, bindingName, newId],
  );

  const errorOf = useCallback(
    (error: unknown): TurnError => {
      const view = describeA2AError(error, environment);
      return { title: view.title, message: view.message };
    },
    [environment],
  );

  const fail = useCallback((turnId: string, error: TurnError) => {
    dispatch({ type: 'failed', turnId, error, at: Date.now() });
  }, []);

  /** Polls the task of a turn until it settles, stops or is aborted. */
  const follow = useCallback(
    async (turnId: string, taskId: string, immediate: boolean) => {
      runRef.current.aborted = true;
      const run = { aborted: false };
      runRef.current = run;
      const result = await pollTask({
        getTask: () => call(buildGetTaskRequest(version, newId(), taskId)),
        onTask: task =>
          dispatch({ type: 'task', turnId, task, at: Date.now() }),
        intervalMs: pollIntervalMs,
        timeoutMs,
        isAborted: () => run.aborted,
        immediate,
        isTransient,
      });
      if (run.aborted) return;
      if (result.kind === 'timeout') {
        dispatch({ type: 'stopped', turnId, at: Date.now() });
      } else if (result.kind === 'error') {
        fail(turnId, outcomeError(result.outcome));
      } else if (result.kind === 'failed') {
        fail(turnId, errorOf(result.error));
      }
    },
    [call, version, newId, pollIntervalMs, timeoutMs, fail, errorOf],
  );

  const send = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || busyRef.current) return;
      const turnId = newId();
      busyRef.current = turnId;
      const generation = generationRef.current;
      const { contextId, taskId } = stateRef.current;
      dispatch({ type: 'sent', turnId, text, at: Date.now() });
      try {
        let response: A2AJsonRpcResponse;
        try {
          response = await call(
            buildSendMessageRequest(version, newId(), {
              text,
              messageId: newId(),
              contextId,
              taskId,
            }),
          );
        } catch (error) {
          if (generation === generationRef.current)
            fail(turnId, errorOf(error));
          return;
        }
        if (generation !== generationRef.current) return;

        const outcome = parseSendResponse(response);
        if (outcome.kind === 'message') {
          dispatch({
            type: 'message',
            turnId,
            message: outcome.message,
            at: Date.now(),
          });
          return;
        }
        if (outcome.kind !== 'task') {
          fail(turnId, outcomeError(outcome));
          return;
        }
        dispatch({ type: 'task', turnId, task: outcome.task, at: Date.now() });
        if (!isSettledState(outcome.task.state)) {
          await follow(turnId, outcome.task.id, false);
        }
      } finally {
        if (busyRef.current === turnId) busyRef.current = null;
      }
    },
    [call, version, newId, fail, errorOf, follow],
  );

  const cancel = useCallback(async () => {
    const turn = lastTurn(stateRef.current);
    if (!turn?.task || (turn.phase !== 'waiting' && turn.phase !== 'stopped')) {
      return;
    }
    dispatch({ type: 'canceling', turnId: turn.id });
    const generation = generationRef.current;
    const notice = (message: string) =>
      dispatch({
        type: 'notice',
        turnId: turn.id,
        notice: `The task could not be canceled: ${message}`,
      });
    let response: A2AJsonRpcResponse;
    try {
      response = await call(
        buildCancelTaskRequest(version, newId(), turn.task.id),
      );
    } catch (error) {
      if (generation === generationRef.current) notice(errorOf(error).message);
      return;
    }
    if (generation !== generationRef.current) return;
    const outcome = parseTaskResponse(response);
    if (outcome.kind !== 'task') {
      notice(outcomeError(outcome).message);
      return;
    }
    dispatch({
      type: 'task',
      turnId: turn.id,
      task: outcome.task,
      at: Date.now(),
    });
    if (isSettledState(outcome.task.state)) {
      // The task is over; stop polling it and free the composer.
      runRef.current.aborted = true;
      if (busyRef.current === turn.id) busyRef.current = null;
    }
  }, [call, version, newId, errorOf]);

  const checkAgain = useCallback(async () => {
    const turn = lastTurn(stateRef.current);
    if (!turn?.task || isActivePhase(turn.phase) || busyRef.current) return;
    busyRef.current = turn.id;
    dispatch({ type: 'resumed', turnId: turn.id });
    try {
      await follow(turn.id, turn.task.id, true);
    } finally {
      if (busyRef.current === turn.id) busyRef.current = null;
    }
  }, [follow]);

  const reset = useCallback(() => {
    runRef.current.aborted = true;
    generationRef.current += 1;
    busyRef.current = null;
    dispatch({ type: 'reset' });
    setExchanges([]);
  }, []);

  const lookupTask = useCallback(
    async (taskId: string) => {
      try {
        const response = await call(
          buildGetTaskRequest(version, newId(), taskId.trim()),
        );
        return parseTaskResponse(response);
      } catch (error) {
        return { kind: 'failed' as const, error: errorOf(error) };
      }
    },
    [call, version, newId, errorOf],
  );

  const last = lastTurn(state);
  return {
    state,
    exchanges,
    busy: !!last && isActivePhase(last.phase),
    send,
    cancel,
    checkAgain,
    reset,
    lookupTask,
  };
}
