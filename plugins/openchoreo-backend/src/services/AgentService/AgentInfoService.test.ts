import { mockServices } from '@backstage/backend-test-utils';
import { createOkResponse, createErrorResponse } from '@openchoreo/test-utils';
import { AgentInfoService } from './AgentInfoService';

const mockGET = jest.fn();
const mockPUT = jest.fn();

jest.mock('@openchoreo/openchoreo-client-node', () => ({
  ...jest.requireActual('@openchoreo/openchoreo-client-node'),
  createOpenChoreoApiClient: jest.fn(() => ({ GET: mockGET, PUT: mockPUT })),
}));

const ref = { namespaceName: 'default', agentName: 'support-triage' };

function createService() {
  return new AgentInfoService(
    mockServices.logger.mock(),
    'http://openchoreo-api:8080',
  );
}

describe('AgentInfoService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('reads the Agent by namespace and name', async () => {
    const agent = { metadata: { name: 'support-triage' } };
    mockGET.mockResolvedValueOnce(createOkResponse(agent));

    await expect(createService().fetchAgent(ref, 'token')).resolves.toEqual(
      agent,
    );
    expect(mockGET).toHaveBeenCalledWith(
      '/api/v1/namespaces/{namespaceName}/agents/{agentName}',
      {
        params: {
          path: { namespaceName: 'default', agentName: 'support-triage' },
        },
      },
    );
  });

  it('turns auto deploy off, sending the rest of the Agent back as it is', async () => {
    const agent = {
      metadata: {
        name: 'support-triage',
        namespace: 'default',
        labels: { team: 'support' },
        annotations: { 'example.com/owner': 'support-team' },
      },
      spec: {
        owner: { projectName: 'support-desk' },
        agentType: { kind: 'AgentType', name: 'support-desk-agent' },
        autoDeploy: true,
        systemPrompt: { valueFrom: { workloadFile: 'prompt.md' } },
      },
      status: { latestRelease: { name: 'support-triage-8bbc496dd' } },
    };
    mockGET.mockResolvedValueOnce(createOkResponse(agent));
    mockPUT.mockResolvedValueOnce(createOkResponse({ ok: true }));

    await expect(
      createService().setAutoDeploy(ref, false, 'token'),
    ).resolves.toEqual({ ok: true });
    expect(mockPUT).toHaveBeenCalledWith(
      '/api/v1/namespaces/{namespaceName}/agents/{agentName}',
      {
        params: {
          path: { namespaceName: 'default', agentName: 'support-triage' },
        },
        body: { ...agent, spec: { ...agent.spec, autoDeploy: false } },
      },
    );
  });

  it('lists the releases of the agent only, newest first', async () => {
    mockGET.mockResolvedValueOnce(
      createOkResponse({
        items: [
          {
            metadata: {
              name: 'support-triage-6ccfbfc7cb',
              creationTimestamp: '2026-12-05T07:11:42Z',
            },
          },
          {
            metadata: {
              name: 'support-triage-bcff8f7d8',
              creationTimestamp: '2026-12-05T07:32:11Z',
            },
          },
        ],
        pagination: {},
      }),
    );

    const releases = await createService().fetchAgentReleases(ref);

    expect(releases.map(r => r.metadata.name)).toEqual([
      'support-triage-bcff8f7d8',
      'support-triage-6ccfbfc7cb',
    ]);
    expect(mockGET).toHaveBeenCalledWith(
      '/api/v1/namespaces/{namespaceName}/agentreleases',
      {
        params: {
          path: { namespaceName: 'default' },
          query: { agent: 'support-triage', limit: 100, cursor: undefined },
        },
      },
    );
  });

  it('follows the cursor across pages of bindings', async () => {
    mockGET
      .mockResolvedValueOnce(
        createOkResponse({
          items: [{ metadata: { name: 'support-triage-development' } }],
          pagination: { nextCursor: 'next' },
        }),
      )
      .mockResolvedValueOnce(
        createOkResponse({
          items: [{ metadata: { name: 'support-triage-staging' } }],
          pagination: {},
        }),
      );

    const bindings = await createService().fetchAgentReleaseBindings(ref);

    expect(bindings.map(b => b.metadata.name)).toEqual([
      'support-triage-development',
      'support-triage-staging',
    ]);
    expect(mockGET.mock.calls[1][1].params.query).toEqual({
      agent: 'support-triage',
      limit: 100,
      cursor: 'next',
    });
  });

  it('surfaces a missing release as a not-found error', async () => {
    mockGET.mockResolvedValueOnce(createErrorResponse(404, 'not found'));

    await expect(
      createService().fetchAgentRelease('default', 'gone'),
    ).rejects.toMatchObject({ name: 'NotFoundError' });
  });
});
