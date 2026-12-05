import { ResponseError } from '@backstage/errors';
import { parseTask, type A2ATaskView } from '../AgentA2A/a2aTask';
import { responseError, taskV1 } from '../AgentA2A/testFixtures';
import {
  conversationReducer,
  formatElapsed,
  initialConversation,
  isActivePhase,
  pollTask,
  type ConversationAction,
  type ConversationState,
} from './conversation';

const task = (state: string, options?: Parameters<typeof taskV1>[1]) =>
  parseTask(taskV1(state, options)) as A2ATaskView;

function run(...actions: ConversationAction[]): ConversationState {
  return actions.reduce(conversationReducer, initialConversation);
}

const sent: ConversationAction = {
  type: 'sent',
  turnId: 't1',
  text: 'In one sentence, what can you help with?',
  at: 1000,
};

describe('conversationReducer', () => {
  it('follows a task from submitted to completed', () => {
    const working = run(
      sent,
      {
        type: 'task',
        turnId: 't1',
        task: task('TASK_STATE_SUBMITTED'),
        at: 1100,
      },
      {
        type: 'task',
        turnId: 't1',
        task: task('TASK_STATE_WORKING'),
        at: 2600,
      },
    );
    expect(working.turns[0]).toMatchObject({
      phase: 'waiting',
      endedAt: undefined,
      reply: undefined,
    });
    expect(isActivePhase(working.turns[0].phase)).toBe(true);

    const done = conversationReducer(working, {
      type: 'task',
      turnId: 't1',
      task: task('TASK_STATE_COMPLETED', { answer: 'I help with billing.' }),
      at: 9100,
    });
    expect(done.turns[0]).toMatchObject({
      phase: 'done',
      reply: 'I help with billing.',
      startedAt: 1000,
      endedAt: 9100,
    });
    // The next message continues the conversation, not the ended task.
    expect(done.contextId).toBe('ctx-1');
    expect(done.taskId).toBeUndefined();
  });

  it('continues a task that paused for input', () => {
    const state = run(sent, {
      type: 'task',
      turnId: 't1',
      task: task('TASK_STATE_INPUT_REQUIRED', { status: 'Which account?' }),
      at: 3000,
    });
    expect(state.turns[0]).toMatchObject({
      phase: 'done',
      reply: 'Which account?',
    });
    expect(state.taskId).toBe('task-1');
    expect(state.contextId).toBe('ctx-1');
  });

  it('ignores a poll that lands after the task ended', () => {
    const done = run(sent, {
      type: 'task',
      turnId: 't1',
      task: task('TASK_STATE_CANCELED'),
      at: 2000,
    });
    const late = conversationReducer(done, {
      type: 'task',
      turnId: 't1',
      task: task('TASK_STATE_WORKING'),
      at: 2100,
    });
    expect(late).toBe(done);
  });

  it('takes a message the agent answers with instead of a task', () => {
    const state = run(sent, {
      type: 'message',
      turnId: 't1',
      message: { text: 'Hello!', contextId: 'ctx-2', otherParts: 0 },
      at: 1500,
    });
    expect(state.turns[0]).toMatchObject({ phase: 'done', reply: 'Hello!' });
    expect(state.contextId).toBe('ctx-2');
  });

  it('records a failure, a timeout and a resume', () => {
    const failed = run(sent, {
      type: 'failed',
      turnId: 't1',
      error: { title: 'The agent is unreachable', message: 'down' },
      at: 1200,
    });
    expect(failed.turns[0]).toMatchObject({ phase: 'failed', endedAt: 1200 });

    const stopped = run(
      sent,
      {
        type: 'task',
        turnId: 't1',
        task: task('TASK_STATE_WORKING'),
        at: 1100,
      },
      { type: 'stopped', turnId: 't1', at: 181_000 },
    );
    expect(stopped.turns[0].phase).toBe('stopped');

    const resumed = conversationReducer(stopped, {
      type: 'resumed',
      turnId: 't1',
    });
    expect(resumed.turns[0]).toMatchObject({
      phase: 'waiting',
      endedAt: undefined,
    });
  });

  it('cancels a task, and goes back when the cancel fails', () => {
    const waiting = run(sent, {
      type: 'task',
      turnId: 't1',
      task: task('TASK_STATE_WORKING'),
      at: 1100,
    });
    const canceling = conversationReducer(waiting, {
      type: 'canceling',
      turnId: 't1',
    });
    expect(canceling.turns[0].phase).toBe('canceling');
    // A poll in the meantime keeps it canceling.
    const polled = conversationReducer(canceling, {
      type: 'task',
      turnId: 't1',
      task: task('TASK_STATE_WORKING'),
      at: 1200,
    });
    expect(polled.turns[0].phase).toBe('canceling');

    const refused = conversationReducer(polled, {
      type: 'notice',
      turnId: 't1',
      notice: 'The task could not be canceled: Task cannot be canceled',
    });
    expect(refused.turns[0]).toMatchObject({
      phase: 'waiting',
      notice: 'The task could not be canceled: Task cannot be canceled',
    });

    const canceled = conversationReducer(canceling, {
      type: 'task',
      turnId: 't1',
      task: task('TASK_STATE_CANCELED'),
      at: 1300,
    });
    expect(canceled.turns[0]).toMatchObject({ phase: 'done', endedAt: 1300 });
  });

  it('starts over on a reset, and ignores turns it no longer has', () => {
    const state = run(sent, { type: 'reset' });
    expect(state).toEqual(initialConversation);
    expect(
      conversationReducer(state, {
        type: 'message',
        turnId: 't1',
        message: { text: 'late', contextId: 'ctx-late', otherParts: 0 },
        at: 1,
      }),
    ).toBe(state);
  });
});

describe('pollTask', () => {
  /** A clock that sleep moves forward, so no real time passes. */
  function clock() {
    let time = 0;
    return {
      now: () => time,
      sleep: jest.fn(async (ms: number) => {
        time += ms;
      }),
    };
  }

  const response = (state: string, answer?: string) => ({
    jsonrpc: '2.0' as const,
    id: 'r',
    result: taskV1(state, { answer }),
  });

  it('reads the task every interval until it completes', async () => {
    const c = clock();
    const getTask = jest
      .fn()
      .mockResolvedValueOnce(response('TASK_STATE_WORKING'))
      .mockResolvedValueOnce(response('TASK_STATE_WORKING'))
      .mockResolvedValueOnce(response('TASK_STATE_COMPLETED', 'Done'));
    const onTask = jest.fn();

    const result = await pollTask({
      getTask,
      onTask,
      intervalMs: 1500,
      timeoutMs: 180_000,
      isAborted: () => false,
      ...c,
    });

    expect(result.kind).toBe('settled');
    expect(getTask).toHaveBeenCalledTimes(3);
    expect(c.sleep).toHaveBeenCalledTimes(3);
    expect(c.sleep).toHaveBeenCalledWith(1500);
    expect(onTask.mock.calls.map(([t]) => t.state)).toEqual([
      'working',
      'working',
      'completed',
    ]);
  });

  it('stops when the task pauses for input', async () => {
    const getTask = jest
      .fn()
      .mockResolvedValue(response('TASK_STATE_INPUT_REQUIRED'));
    const result = await pollTask({
      getTask,
      onTask: jest.fn(),
      intervalMs: 1500,
      timeoutMs: 180_000,
      isAborted: () => false,
      immediate: true,
      ...clock(),
    });
    expect(result.kind).toBe('settled');
    expect(getTask).toHaveBeenCalledTimes(1);
  });

  it('gives up when the time runs out', async () => {
    const c = clock();
    const getTask = jest.fn().mockResolvedValue(response('TASK_STATE_WORKING'));
    const result = await pollTask({
      getTask,
      onTask: jest.fn(),
      intervalMs: 1500,
      timeoutMs: 6000,
      isAborted: () => false,
      ...c,
    });
    expect(result).toEqual({ kind: 'timeout' });
    expect(getTask).toHaveBeenCalledTimes(4);
  });

  it('stops at once when aborted', async () => {
    let aborted = false;
    const getTask = jest.fn().mockImplementation(async () => {
      aborted = true;
      return response('TASK_STATE_WORKING');
    });
    const onTask = jest.fn();
    const result = await pollTask({
      getTask,
      onTask,
      intervalMs: 1500,
      timeoutMs: 180_000,
      isAborted: () => aborted,
      ...clock(),
    });
    expect(result).toEqual({ kind: 'aborted' });
    expect(onTask).not.toHaveBeenCalled();
  });

  it('ends on a JSON-RPC error, such as an unknown task', async () => {
    const getTask = jest.fn().mockResolvedValue({
      jsonrpc: '2.0',
      id: 'probe-1',
      error: { code: -32001, message: 'failed to get task: task not found' },
    });
    const result = await pollTask({
      getTask,
      onTask: jest.fn(),
      intervalMs: 1500,
      timeoutMs: 180_000,
      isAborted: () => false,
      ...clock(),
    });
    expect(result).toEqual({
      kind: 'error',
      outcome: {
        kind: 'error',
        error: { code: -32001, message: 'failed to get task: task not found' },
      },
    });
  });

  it('rides out a transient failure, but not a lasting one', async () => {
    const down = await responseError(502, 'The agent is unreachable');
    const isTransient = (e: unknown) =>
      e instanceof ResponseError && e.statusCode >= 500;

    const recovers = jest
      .fn()
      .mockRejectedValueOnce(down)
      .mockResolvedValueOnce(response('TASK_STATE_COMPLETED', 'ok'));
    await expect(
      pollTask({
        getTask: recovers,
        onTask: jest.fn(),
        intervalMs: 1500,
        timeoutMs: 180_000,
        isAborted: () => false,
        isTransient,
        ...clock(),
      }),
    ).resolves.toMatchObject({ kind: 'settled' });

    const staysDown = jest.fn().mockRejectedValue(down);
    await expect(
      pollTask({
        getTask: staysDown,
        onTask: jest.fn(),
        intervalMs: 1500,
        timeoutMs: 180_000,
        isAborted: () => false,
        isTransient,
        maxTransientFailures: 2,
        ...clock(),
      }),
    ).resolves.toEqual({ kind: 'failed', error: down });
    expect(staysDown).toHaveBeenCalledTimes(3);

    const forbidden = await responseError(403, 'forbidden');
    const denied = jest.fn().mockRejectedValue(forbidden);
    await expect(
      pollTask({
        getTask: denied,
        onTask: jest.fn(),
        intervalMs: 1500,
        timeoutMs: 180_000,
        isAborted: () => false,
        isTransient,
        ...clock(),
      }),
    ).resolves.toEqual({ kind: 'failed', error: forbidden });
    expect(denied).toHaveBeenCalledTimes(1);
  });
});

describe('formatElapsed', () => {
  it('shows seconds, then minutes and seconds', () => {
    expect(formatElapsed(4200)).toBe('4.2 s');
    expect(formatElapsed(65_000)).toBe('1 min 05 s');
    expect(formatElapsed(-5)).toBe('0.0 s');
  });
});
