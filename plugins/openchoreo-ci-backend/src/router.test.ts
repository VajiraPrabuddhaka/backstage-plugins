import { mockErrorHandler } from '@backstage/backend-test-utils';
import express from 'express';
import request from 'supertest';
import { createRouter } from './router';

jest.mock('@openchoreo/openchoreo-auth', () => ({
  createUserTokenMiddleware: jest.fn(
    () => (_req: any, _res: any, next: any) => next(),
  ),
  getUserTokenFromRequest: jest.fn().mockReturnValue('mock-user-token'),
  createRequireAuthMiddleware: jest.fn(
    () => (_req: any, _res: any, next: any) => next(),
  ),
}));

const workflowService = {
  fetchAgentBuilds: jest.fn(),
  triggerAgentBuild: jest.fn(),
  getWorkflowRun: jest.fn(),
  getWorkflowRunStatus: jest.fn(),
  fetchWorkflowRunLogs: jest.fn(),
  fetchWorkflowRunEvents: jest.fn(),
};

async function createApp() {
  const app = express();
  app.use(
    await createRouter({
      workflowService: workflowService as any,
      tokenService: {} as any,
      authEnabled: true,
    }),
  );
  app.use(mockErrorHandler());
  return app;
}

describe('openchoreo-ci-backend router', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('GET /agent-builds lists the build runs of an agent', async () => {
    workflowService.fetchAgentBuilds.mockResolvedValue([{ name: 'run-1' }]);
    const app = await createApp();

    const response = await request(app)
      .get('/agent-builds')
      .query({ namespaceName: 'default', agentName: 'billing-agent' });

    expect(response.status).toBe(200);
    expect(response.body).toEqual([{ name: 'run-1' }]);
    expect(workflowService.fetchAgentBuilds).toHaveBeenCalledWith(
      'default',
      'billing-agent',
      'mock-user-token',
    );
  });

  it('POST /agent-builds starts a build of an agent', async () => {
    workflowService.triggerAgentBuild.mockResolvedValue({ name: 'run-2' });
    const app = await createApp();

    const response = await request(app)
      .post('/agent-builds')
      .send({ namespaceName: 'default', agentName: 'billing-agent' });
    const missing = await request(app)
      .post('/agent-builds')
      .send({ namespaceName: 'default' });

    expect(response.status).toBe(200);
    expect(missing.status).toBe(400);
    expect(workflowService.triggerAgentBuild).toHaveBeenCalledTimes(1);
    expect(workflowService.triggerAgentBuild).toHaveBeenCalledWith(
      'default',
      'billing-agent',
      'mock-user-token',
    );
  });

  it('GET /workflow-run reads a run of an agent or a component', async () => {
    workflowService.getWorkflowRun.mockResolvedValue({});
    const app = await createApp();
    const run = {
      projectName: 'support-desk',
      namespaceName: 'default',
      runName: 'run-1',
    };

    await request(app)
      .get('/workflow-run')
      .query({ ...run, agentName: 'billing-agent' });
    await request(app)
      .get('/workflow-run')
      .query({ ...run, componentName: 'lago-mcp' });
    const neither = await request(app).get('/workflow-run').query(run);

    expect(workflowService.getWorkflowRun.mock.calls.map(c => c[2])).toEqual([
      { kind: 'agent', name: 'billing-agent' },
      { kind: 'component', name: 'lago-mcp' },
    ]);
    expect(neither.status).toBe(400);
  });

  it('GET /workflow-run-logs and -events take an agent', async () => {
    workflowService.fetchWorkflowRunLogs.mockResolvedValue([]);
    workflowService.fetchWorkflowRunEvents.mockResolvedValue([]);
    const app = await createApp();
    const run = {
      projectName: 'support-desk',
      namespaceName: 'default',
      runName: 'run-1',
      agentName: 'billing-agent',
      hasLiveObservability: 'true',
    };

    const logs = await request(app)
      .get('/workflow-run-logs')
      .query({ ...run, step: 'build-image' });
    const events = await request(app)
      .get('/workflow-run-events')
      .query({ ...run, step: 'build-image' });

    expect(logs.status).toBe(200);
    expect(events.status).toBe(200);
    expect(workflowService.fetchWorkflowRunLogs.mock.calls[0][2]).toBe(
      'billing-agent',
    );
    expect(workflowService.fetchWorkflowRunEvents.mock.calls[0][2]).toBe(
      'billing-agent',
    );
  });
});
