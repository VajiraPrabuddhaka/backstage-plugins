import { OpenChoreoCiClient } from './OpenChoreoCiClient';

const BASE_URL = 'http://localhost/api/openchoreo-ci-backend';

function jsonResponse(body: unknown) {
  return { ok: true, status: 200, json: async () => body } as Response;
}

describe('OpenChoreoCiClient', () => {
  const fetchMock = jest.fn();
  const client = new OpenChoreoCiClient(
    { getBaseUrl: jest.fn().mockResolvedValue(BASE_URL) },
    { fetch: fetchMock },
  );

  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => jsonResponse([]));
  });

  const agentBuild = {
    name: 'billing-agent-build-01',
    uuid: 'uuid-1',
    componentName: '',
    agentName: 'billing-agent',
    projectName: 'support-desk',
    namespaceName: 'default',
    createdAt: '2026-12-05T07:12:00Z',
  };

  it("names the agent of an agent's build run in place of a component", async () => {
    await client.fetchWorkflowRunStatus(agentBuild);
    await client.fetchWorkflowRunLogs(
      'default',
      'support-desk',
      '',
      agentBuild.name,
      true,
      { step: 'build-image', agentName: 'billing-agent' },
    );
    await client.fetchWorkflowRunEvents(
      'default',
      'support-desk',
      '',
      agentBuild.name,
      'build-image',
      true,
      { agentName: 'billing-agent' },
    );

    const urls = fetchMock.mock.calls.map(([url]) => new URL(url));
    for (const url of urls) {
      expect(url.searchParams.get('agentName')).toBe('billing-agent');
      expect(url.searchParams.has('componentName')).toBe(false);
    }
    expect(urls.map(url => url.pathname)).toEqual([
      '/api/openchoreo-ci-backend/workflow-run-status',
      '/api/openchoreo-ci-backend/workflow-run-logs',
      '/api/openchoreo-ci-backend/workflow-run-events',
    ]);
  });

  it("names the component of a component's build run", async () => {
    await client.fetchWorkflowRunStatus({
      ...agentBuild,
      agentName: undefined,
      componentName: 'lago-mcp',
    });

    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.searchParams.get('componentName')).toBe('lago-mcp');
    expect(url.searchParams.has('agentName')).toBe(false);
  });

  it('needs a component or an agent to read a run', async () => {
    await expect(
      client.fetchWorkflowRunLogs('default', 'support-desk', '', 'run', true),
    ).rejects.toThrow('componentName or agentName');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
