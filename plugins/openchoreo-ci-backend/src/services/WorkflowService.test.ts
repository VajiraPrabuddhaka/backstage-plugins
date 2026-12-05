import { mockServices } from '@backstage/backend-test-utils';
import { InputError } from '@backstage/errors';
import { WorkflowService } from './WorkflowService';

const mockGET = jest.fn();
const mockPOST = jest.fn();

jest.mock('@openchoreo/openchoreo-client-node', () => ({
  ...jest.requireActual('@openchoreo/openchoreo-client-node'),
  createOpenChoreoApiClient: jest.fn(() => ({ GET: mockGET, POST: mockPOST })),
  fetchAllPages: jest.fn((fetchPage: (cursor?: string) => Promise<any>) =>
    fetchPage(undefined).then((page: any) => page.items),
  ),
}));

function ok(data: unknown, status = 200) {
  return {
    data,
    error: undefined,
    response: { ok: true, status, statusText: 'OK' },
  };
}

function failed(status: number, message: string) {
  return {
    data: undefined,
    error: { error: message },
    response: { ok: false, status, statusText: message },
  };
}

/** A build run of the billing agent, as the API returns it. */
function agentRun(name: string) {
  return {
    metadata: {
      name,
      namespace: 'default',
      uid: `${name}-uid`,
      creationTimestamp: '2026-12-05T07:12:00Z',
      labels: {
        'openchoreo.dev/agent': 'billing-agent',
        'openchoreo.dev/project': 'support-desk',
      },
    },
    spec: {
      workflow: {
        kind: 'ClusterWorkflow',
        name: 'dockerfile-builder',
        parameters: { repository: { url: 'https://github.com/acme/desk' } },
      },
    },
    status: {
      startedAt: '2026-12-05T07:12:05Z',
      completedAt: '2026-12-05T07:20:00Z',
      conditions: [{ type: 'Ready', status: 'True', reason: 'Succeeded' }],
    },
  };
}

function createService() {
  return new WorkflowService(mockServices.logger.mock(), 'http://test:8080');
}

describe('WorkflowService agent builds', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('lists the build runs of an agent with the agent they build', async () => {
    mockGET.mockResolvedValue(
      ok({ items: [agentRun('billing-agent-build-01')], pagination: {} }),
    );

    const builds = await createService().fetchAgentBuilds(
      'default',
      'billing-agent',
      'token',
    );

    expect(mockGET).toHaveBeenCalledWith(
      '/api/v1/namespaces/{namespaceName}/agents/{agentName}/workflowruns',
      {
        params: {
          path: { namespaceName: 'default', agentName: 'billing-agent' },
          query: { limit: 100, cursor: undefined },
        },
      },
    );
    expect(builds).toEqual([
      expect.objectContaining({
        name: 'billing-agent-build-01',
        componentName: '',
        agentName: 'billing-agent',
        projectName: 'support-desk',
        namespaceName: 'default',
        status: 'Succeeded',
        workflow: {
          name: 'dockerfile-builder',
          parameters: { repository: { url: 'https://github.com/acme/desk' } },
        },
      }),
    ]);
  });

  it('starts a build of an agent', async () => {
    mockPOST.mockResolvedValue(ok(agentRun('billing-agent-run-1a2b'), 201));

    const build = await createService().triggerAgentBuild(
      'default',
      'billing-agent',
      'token',
    );

    expect(mockPOST).toHaveBeenCalledWith(
      '/api/v1/namespaces/{namespaceName}/agents/{agentName}/workflowruns',
      {
        params: {
          path: { namespaceName: 'default', agentName: 'billing-agent' },
        },
      },
    );
    expect(build).toMatchObject({
      name: 'billing-agent-run-1a2b',
      agentName: 'billing-agent',
    });
  });

  it('reports an agent without a workflow as a bad request', async () => {
    mockPOST.mockResolvedValue(failed(422, 'agent has no spec.workflow'));

    await expect(
      createService().triggerAgentBuild('default', 'billing-agent', 'token'),
    ).rejects.toBeInstanceOf(InputError);
  });

  it("reads an agent's run only for that agent", async () => {
    mockGET.mockResolvedValue(ok(agentRun('billing-agent-build-01')));
    const service = createService();

    await expect(
      service.getWorkflowRun(
        'default',
        'support-desk',
        { kind: 'agent', name: 'billing-agent' },
        'billing-agent-build-01',
        'token',
      ),
    ).resolves.toMatchObject({ agentName: 'billing-agent' });
    await expect(
      service.getWorkflowRun(
        'default',
        'support-desk',
        { kind: 'component', name: 'billing-agent' },
        'billing-agent-build-01',
        'token',
      ),
    ).rejects.toThrow('does not belong to component billing-agent');
  });
});
