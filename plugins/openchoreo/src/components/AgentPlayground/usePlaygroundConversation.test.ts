import { act, renderHook, waitFor } from '@testing-library/react';
import type { Entity } from '@backstage/catalog-model';
import { responseError, taskV1 } from '../AgentA2A/testFixtures';
import { usePlaygroundConversation } from './usePlaygroundConversation';

const ENTITY: Entity = {
  apiVersion: 'backstage.io/v1alpha1',
  kind: 'Agent',
  metadata: {
    name: 'billing-agent',
    namespace: 'default',
    annotations: {
      'openchoreo.io/namespace': 'default',
      'openchoreo.io/agent': 'billing-agent',
    },
  },
};

const ok = (result: unknown) => ({ jsonrpc: '2.0' as const, id: 'r', result });

function setup(invokeAgent: jest.Mock, version: '1.0' | '0.3' = '1.0') {
  let n = 0;
  return renderHook(() =>
    usePlaygroundConversation({
      client: { invokeAgent },
      entity: ENTITY,
      bindingName: 'billing-agent-development',
      environment: 'development',
      version,
      pollIntervalMs: 5,
      timeoutMs: 5_000,
      newId: () => `id-${++n}`,
    }),
  );
}

const methods = (invokeAgent: jest.Mock) =>
  invokeAgent.mock.calls.map(([, , request]) => request.method);

describe('usePlaygroundConversation', () => {
  it('sends a message, polls the task and shows the answer', async () => {
    const invokeAgent = jest
      .fn()
      .mockResolvedValueOnce(ok({ task: taskV1('TASK_STATE_SUBMITTED') }))
      .mockResolvedValueOnce(ok(taskV1('TASK_STATE_WORKING')))
      .mockResolvedValueOnce(
        ok(taskV1('TASK_STATE_COMPLETED', { answer: 'I help with billing.' })),
      );
    const { result } = setup(invokeAgent);

    await act(() =>
      result.current.send('In one sentence, what can you help with?'),
    );

    const [entity, binding, request] = invokeAgent.mock.calls[0];
    expect(entity).toBe(ENTITY);
    expect(binding).toBe('billing-agent-development');
    expect(request).toEqual({
      jsonrpc: '2.0',
      id: 'id-2',
      method: 'SendMessage',
      params: {
        message: {
          messageId: 'id-3',
          role: 'ROLE_USER',
          parts: [{ text: 'In one sentence, what can you help with?' }],
        },
      },
    });
    expect(methods(invokeAgent)).toEqual(['SendMessage', 'GetTask', 'GetTask']);
    expect(invokeAgent.mock.calls[1][2].params).toEqual({ id: 'task-1' });

    const turn = result.current.state.turns[0];
    expect(turn).toMatchObject({
      phase: 'done',
      reply: 'I help with billing.',
    });
    expect(result.current.busy).toBe(false);
    expect(result.current.state.contextId).toBe('ctx-1');
    // Each call is kept for the inspector, with what came back.
    expect(result.current.exchanges.map(e => e.method)).toEqual([
      'SendMessage',
      'GetTask',
      'GetTask',
    ]);
    expect(result.current.exchanges[2].response?.result).toMatchObject({
      status: { state: 'TASK_STATE_COMPLETED' },
    });
  });

  it('continues the conversation with the contextId of the last task', async () => {
    const invokeAgent = jest
      .fn()
      .mockResolvedValueOnce(
        ok({ task: taskV1('TASK_STATE_COMPLETED', { answer: 'One.' }) }),
      )
      .mockResolvedValueOnce(
        ok({
          task: taskV1('TASK_STATE_COMPLETED', {
            answer: 'Two.',
            id: 'task-2',
          }),
        }),
      );
    const { result } = setup(invokeAgent);

    await act(() => result.current.send('First'));
    await act(() => result.current.send('Second'));

    expect(
      invokeAgent.mock.calls[0][2].params.message.contextId,
    ).toBeUndefined();
    expect(invokeAgent.mock.calls[1][2].params.message).toMatchObject({
      contextId: 'ctx-1',
      parts: [{ text: 'Second' }],
    });
    // A completed task is not continued, only its conversation.
    expect(invokeAgent.mock.calls[1][2].params.message.taskId).toBeUndefined();
    expect(result.current.state.turns.map(t => t.reply)).toEqual([
      'One.',
      'Two.',
    ]);
  });

  it('sends a message once, however often it is asked to', async () => {
    let release: (value: unknown) => void = () => {};
    const invokeAgent = jest.fn().mockReturnValueOnce(
      new Promise(resolve => {
        release = resolve;
      }),
    );
    const { result } = setup(invokeAgent);

    let first: Promise<void> = Promise.resolve();
    act(() => {
      first = result.current.send('Hello');
      void result.current.send('Hello');
    });
    await act(() => result.current.send('Hello again'));
    expect(invokeAgent).toHaveBeenCalledTimes(1);
    expect(result.current.busy).toBe(true);

    release(ok({ task: taskV1('TASK_STATE_COMPLETED', { answer: 'Hi' }) }));
    await act(() => first);
    expect(result.current.busy).toBe(false);
    expect(result.current.state.turns).toHaveLength(1);
  });

  it('speaks A2A 0.3 to a 0.3 agent', async () => {
    const invokeAgent = jest.fn().mockResolvedValueOnce(
      ok({
        kind: 'message',
        role: 'agent',
        contextId: 'c-03',
        parts: [{ kind: 'text', text: 'Hello from 0.3' }],
      }),
    );
    const { result } = setup(invokeAgent, '0.3');

    await act(() => result.current.send('Hi'));

    expect(methods(invokeAgent)).toEqual(['message/send']);
    expect(result.current.state.turns[0]).toMatchObject({
      phase: 'done',
      reply: 'Hello from 0.3',
    });
    expect(result.current.state.contextId).toBe('c-03');
  });

  it('shows a JSON-RPC error of the agent', async () => {
    const invokeAgent = jest
      .fn()
      .mockResolvedValueOnce(ok({ task: taskV1('TASK_STATE_WORKING') }))
      .mockResolvedValueOnce({
        jsonrpc: '2.0',
        id: 'r',
        error: { code: -32001, message: 'failed to get task: task not found' },
      });
    const { result } = setup(invokeAgent);

    await act(() => result.current.send('Hi'));

    expect(result.current.state.turns[0]).toMatchObject({
      phase: 'failed',
      error: {
        title: 'The agent answered with an error',
        message: 'Task not found (-32001): failed to get task: task not found',
      },
    });
  });

  it('says why a send failed: permission, endpoint or an agent that is down', async () => {
    const invokeAgent = jest
      .fn()
      .mockRejectedValueOnce(await responseError(403, 'forbidden'))
      .mockRejectedValueOnce(await responseError(404, 'A2A endpoint not found'))
      .mockRejectedValueOnce(
        await responseError(
          502,
          'The agent is unreachable: the agent could not be reached',
        ),
      );
    const { result } = setup(invokeAgent);

    await act(() => result.current.send('One'));
    await act(() => result.current.send('Two'));
    await act(() => result.current.send('Three'));

    expect(result.current.state.turns.map(t => t.error?.title)).toEqual([
      'No permission to invoke the agent',
      'No A2A endpoint in development',
      'The agent is unreachable',
    ]);
    expect(result.current.exchanges.map(e => e.failure?.status)).toEqual([
      403, 404, 502,
    ]);
  });

  it('cancels the task of the last turn', async () => {
    const invokeAgent = jest.fn(async (_e, _b, request) => {
      if (request.method === 'SendMessage') {
        return ok({ task: taskV1('TASK_STATE_WORKING') });
      }
      if (request.method === 'CancelTask') {
        return ok(taskV1('TASK_STATE_CANCELED'));
      }
      return ok(taskV1('TASK_STATE_WORKING'));
    });
    const { result } = setup(invokeAgent);

    let sending: Promise<void> = Promise.resolve();
    act(() => {
      sending = result.current.send('Long task');
    });
    await waitFor(() =>
      expect(result.current.state.turns[0]?.phase).toBe('waiting'),
    );
    await act(() => result.current.cancel());
    await act(() => sending);

    expect(methods(invokeAgent)).toContain('CancelTask');
    expect(result.current.state.turns[0]).toMatchObject({
      phase: 'done',
      task: { state: 'canceled' },
    });
    expect(result.current.busy).toBe(false);
  });

  it('starts a new conversation on reset', async () => {
    const invokeAgent = jest
      .fn()
      .mockResolvedValue(
        ok({ task: taskV1('TASK_STATE_COMPLETED', { answer: 'Hi' }) }),
      );
    const { result } = setup(invokeAgent);

    await act(() => result.current.send('Hello'));
    act(() => result.current.reset());
    await act(() => result.current.send('Hello again'));

    expect(result.current.state.turns).toHaveLength(1);
    expect(
      invokeAgent.mock.calls[1][2].params.message.contextId,
    ).toBeUndefined();
    expect(result.current.exchanges).toHaveLength(1);
  });

  it('reads a task by id for the inspector', async () => {
    const invokeAgent = jest.fn().mockResolvedValueOnce({
      jsonrpc: '2.0',
      id: 'probe-1',
      error: { code: -32001, message: 'failed to get task: task not found' },
    });
    const { result } = setup(invokeAgent);

    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.lookupTask(' unknown ');
    });

    expect(invokeAgent.mock.calls[0][2]).toMatchObject({
      method: 'GetTask',
      params: { id: 'unknown' },
    });
    expect(outcome).toMatchObject({ kind: 'error', error: { code: -32001 } });
    expect(result.current.state.turns).toHaveLength(0);
  });
});
