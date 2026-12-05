import {
  describeJsonRpcError,
  isPausedState,
  isSettledState,
  isTerminalState,
  normalizeTaskState,
  parseSendResponse,
  parseTask,
  parseTaskResponse,
  partsText,
  taskReply,
  taskStateLabel,
} from './a2aTask';
import { taskV1 } from './testFixtures';

describe('task states', () => {
  it('reads the states of both versions as one', () => {
    expect(normalizeTaskState('TASK_STATE_WORKING')).toBe('working');
    expect(normalizeTaskState('TASK_STATE_INPUT_REQUIRED')).toBe(
      'input-required',
    );
    expect(normalizeTaskState('input-required')).toBe('input-required');
    expect(normalizeTaskState('TASK_STATE_CANCELED')).toBe('canceled');
    expect(normalizeTaskState('TASK_STATE_CANCELLED')).toBe('canceled');
    expect(normalizeTaskState('TASK_STATE_UNSPECIFIED')).toBe('unknown');
    expect(normalizeTaskState(undefined)).toBe('unknown');
  });

  it('tells the states that end or pause a task', () => {
    expect(
      ['completed', 'failed', 'canceled', 'rejected'].every(s =>
        isTerminalState(normalizeTaskState(s)),
      ),
    ).toBe(true);
    expect(isTerminalState('working')).toBe(false);
    expect(isPausedState('input-required')).toBe(true);
    expect(isPausedState('auth-required')).toBe(true);
    expect(isSettledState('auth-required')).toBe(true);
    expect(isSettledState('submitted')).toBe(false);
    expect(taskStateLabel('input-required')).toBe('Input required');
  });
});

describe('parseTask', () => {
  it('reads an A2A 1.0 task with its answer in the artifacts', () => {
    const task = parseTask(
      taskV1('TASK_STATE_COMPLETED', {
        answer: 'I help with GeoGrid billing.',
        status: 'Done.',
      }),
    );
    expect(task).toEqual({
      id: 'task-1',
      contextId: 'ctx-1',
      state: 'completed',
      rawState: 'TASK_STATE_COMPLETED',
      statusText: 'Done.',
      artifactText: 'I help with GeoGrid billing.',
      otherParts: 0,
    });
    expect(taskReply(task!)).toBe('I help with GeoGrid billing.');
  });

  it('reads an A2A 0.3 task, and counts the parts that are not text', () => {
    const task = parseTask({
      kind: 'task',
      id: 't-03',
      contextId: 'c-03',
      status: {
        state: 'input-required',
        message: {
          kind: 'message',
          role: 'agent',
          parts: [{ kind: 'text', text: 'Which account?' }],
        },
      },
      artifacts: [
        {
          artifactId: 'a',
          parts: [
            { kind: 'data', data: { account: 42 } },
            { kind: 'file', file: { uri: 'https://x/report.pdf' } },
          ],
        },
      ],
    });
    expect(task).toMatchObject({
      id: 't-03',
      state: 'input-required',
      statusText: 'Which account?',
      otherParts: 2,
    });
    // No text in the artifacts, so the status message is the reply.
    expect(taskReply(task!)).toBe('Which account?');
  });

  it('is undefined for something that is not a task', () => {
    expect(parseTask({ id: 'x' })).toBeUndefined();
    expect(parseTask('task')).toBeUndefined();
    expect(partsText(undefined)).toEqual({ text: '', otherParts: 0 });
  });
});

describe('parseSendResponse', () => {
  it('reads the task of an A2A 1.0 send', () => {
    const outcome = parseSendResponse({
      jsonrpc: '2.0',
      id: '1',
      result: { task: taskV1('TASK_STATE_SUBMITTED') },
    });
    expect(outcome.kind).toBe('task');
    expect(outcome.kind === 'task' && outcome.task.state).toBe('submitted');
  });

  it('reads a message the agent answers with instead of a task', () => {
    expect(
      parseSendResponse({
        jsonrpc: '2.0',
        id: '1',
        result: {
          message: {
            messageId: 'm',
            contextId: 'ctx-9',
            role: 'ROLE_AGENT',
            parts: [{ text: 'Hi!' }],
          },
        },
      }),
    ).toEqual({
      kind: 'message',
      message: {
        contextId: 'ctx-9',
        taskId: undefined,
        text: 'Hi!',
        otherParts: 0,
      },
    });
  });

  it('reads the task or message of an A2A 0.3 send', () => {
    const task = parseSendResponse({
      jsonrpc: '2.0',
      id: '1',
      result: {
        kind: 'task',
        id: 't',
        contextId: 'c',
        status: { state: 'working' },
      },
    });
    expect(task.kind === 'task' && task.task.state).toBe('working');
    const message = parseSendResponse({
      jsonrpc: '2.0',
      id: '1',
      result: {
        kind: 'message',
        role: 'agent',
        parts: [{ kind: 'text', text: 'Hi' }],
      },
    });
    expect(message.kind === 'message' && message.message.text).toBe('Hi');
  });

  it('passes a JSON-RPC error on, and flags an answer it cannot read', () => {
    const error = { code: -32602, message: 'invalid params' };
    expect(parseSendResponse({ jsonrpc: '2.0', id: '1', error })).toEqual({
      kind: 'error',
      error,
    });
    expect(
      parseSendResponse({ jsonrpc: '2.0', id: '1', result: { ok: true } }).kind,
    ).toBe('invalid');
  });
});

describe('parseTaskResponse and describeJsonRpcError', () => {
  it('reads the task a GetTask or CancelTask returns', () => {
    const outcome = parseTaskResponse({
      jsonrpc: '2.0',
      id: '1',
      result: taskV1('TASK_STATE_CANCELED'),
    });
    expect(outcome.kind === 'task' && outcome.task.state).toBe('canceled');
  });

  it('names the error of an unknown task', () => {
    const outcome = parseTaskResponse({
      jsonrpc: '2.0',
      id: 'probe-1',
      error: { code: -32001, message: 'failed to get task: task not found' },
    });
    expect(outcome.kind).toBe('error');
    expect(
      outcome.kind === 'error' && describeJsonRpcError(outcome.error),
    ).toBe('Task not found (-32001): failed to get task: task not found');
    expect(describeJsonRpcError({ code: -1, message: '' })).toBe(
      'JSON-RPC error (-1)',
    );
  });
});
