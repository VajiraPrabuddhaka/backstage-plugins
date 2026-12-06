import { mockServices } from '@backstage/backend-test-utils';
import { createOkResponse, createErrorResponse } from '@openchoreo/test-utils';
import { AgentInfoService } from './AgentInfoService';

const mockGET = jest.fn();
const mockPUT = jest.fn();
const mockPOST = jest.fn();

jest.mock('@openchoreo/openchoreo-client-node', () => ({
  ...jest.requireActual('@openchoreo/openchoreo-client-node'),
  createOpenChoreoApiClient: jest.fn(() => ({
    GET: mockGET,
    PUT: mockPUT,
    POST: mockPOST,
  })),
}));

/** An error response of the API's A2A proxy, with its error code. */
function proxyError(status: number, code: string, error: string) {
  return {
    data: undefined,
    error: { error, code },
    response: { ok: false as const, status, statusText: 'Bad Gateway' },
  };
}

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

  describe('fetchAgentWorkload', () => {
    const a2a = { a2a: { port: 8001, protocol: 'A2A', type: 'A2A' } };

    it('returns the inline workload of the Agent when it has one', async () => {
      const workload = { container: { image: 'triage:1' }, endpoints: a2a };
      mockGET.mockResolvedValueOnce(
        createOkResponse({
          metadata: { name: 'support-triage' },
          spec: { workload },
        }),
      );

      await expect(
        createService().fetchAgentWorkload(ref, 'token'),
      ).resolves.toEqual(workload);
      expect(mockGET).toHaveBeenCalledTimes(1);
    });

    it('returns the Workload that the build of the agent writes', async () => {
      mockGET
        .mockResolvedValueOnce(
          createOkResponse({ metadata: { name: 'support-triage' }, spec: {} }),
        )
        .mockResolvedValueOnce(
          createOkResponse({
            items: [
              {
                metadata: { name: 'other-workload' },
                spec: { owner: { projectName: 'p', agentName: 'other' } },
              },
              {
                metadata: { name: 'support-triage-workload' },
                spec: {
                  owner: {
                    projectName: 'support-desk',
                    agentName: 'support-triage',
                  },
                  endpoints: a2a,
                },
              },
            ],
            pagination: {},
          }),
        );

      const workload = await createService().fetchAgentWorkload(ref, 'token');

      expect(workload.endpoints).toEqual(a2a);
      expect(mockGET).toHaveBeenLastCalledWith(
        '/api/v1/namespaces/{namespaceName}/workloads',
        {
          params: {
            path: { namespaceName: 'default' },
            query: {
              labelSelector: 'openchoreo.dev/agent=support-triage',
              limit: 100,
              cursor: undefined,
            },
          },
        },
      );
    });

    it('is a not-found error before the first build of the agent', async () => {
      mockGET
        .mockResolvedValueOnce(
          createOkResponse({ metadata: { name: 'support-triage' }, spec: {} }),
        )
        .mockResolvedValueOnce(createOkResponse({ items: [], pagination: {} }));

      await expect(
        createService().fetchAgentWorkload(ref, 'token'),
      ).rejects.toMatchObject({ name: 'NotFoundError' });
    });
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

  describe('fetchAgentReleaseSchema', () => {
    const replicas = { type: 'integer', default: 1 };
    const agentRelease = (agentName: string) => ({
      metadata: { name: 'support-triage-8bbc496dd', namespace: 'default' },
      spec: {
        owner: { projectName: 'support-desk', agentName },
        agentType: {
          kind: 'AgentType',
          name: 'support-desk-agent',
          spec: {
            environmentConfigs: {
              openAPIV3Schema: {
                type: 'object',
                properties: { replicas },
              },
            },
          },
        },
      },
    });

    it('builds the schemas from the release the agent cut', async () => {
      mockGET.mockResolvedValueOnce(
        createOkResponse(agentRelease('support-triage')),
      );

      const schema = await createService().fetchAgentReleaseSchema(
        ref,
        'support-triage-8bbc496dd',
        'token',
      );

      expect(schema).toEqual({
        type: 'object',
        properties: {
          agentTypeEnvironmentConfigs: {
            type: 'object',
            properties: { replicas },
          },
        },
      });
      expect(mockGET).toHaveBeenCalledWith(
        '/api/v1/namespaces/{namespaceName}/agentreleases/{agentReleaseName}',
        {
          params: {
            path: {
              namespaceName: 'default',
              agentReleaseName: 'support-triage-8bbc496dd',
            },
          },
        },
      );
    });

    it("refuses another agent's release", async () => {
      mockGET.mockResolvedValueOnce(
        createOkResponse(agentRelease('billing-agent')),
      );

      await expect(
        createService().fetchAgentReleaseSchema(
          ref,
          'support-triage-8bbc496dd',
          'token',
        ),
      ).rejects.toMatchObject({ name: 'NotFoundError' });
    });
  });

  describe('A2A proxy', () => {
    const binding = {
      namespaceName: 'default',
      bindingName: 'billing-agent-development',
    };
    const path = {
      namespaceName: 'default',
      agentReleaseBindingName: 'billing-agent-development',
    };

    it('reads the agent card of a binding', async () => {
      const card = { name: 'billing_agent', version: '1.0.0' };
      mockGET.mockResolvedValueOnce(createOkResponse(card));

      await expect(
        createService().fetchAgentCard(binding, 'token'),
      ).resolves.toEqual(card);
      expect(mockGET).toHaveBeenCalledWith(
        '/api/v1/namespaces/{namespaceName}/agentreleasebindings/{agentReleaseBindingName}/a2a/agent-card',
        { params: { path } },
      );
    });

    it('sends a JSON-RPC request and returns the response as it is', async () => {
      const request = {
        jsonrpc: '2.0',
        id: 'probe-1',
        method: 'GetTask',
        params: { id: 'unknown' },
      };
      // A JSON-RPC error comes back with HTTP 200.
      const response = {
        jsonrpc: '2.0',
        id: 'probe-1',
        error: { code: -32001, message: 'failed to get task: task not found' },
      };
      mockPOST.mockResolvedValueOnce(createOkResponse(response));

      await expect(
        createService().invokeAgent(binding, request, 'token'),
      ).resolves.toEqual(response);
      expect(mockPOST).toHaveBeenCalledWith(
        '/api/v1/namespaces/{namespaceName}/agentreleasebindings/{agentReleaseBindingName}/a2a',
        { params: { path }, body: request },
      );
    });

    it('says the agent is unreachable on a BAD_GATEWAY', async () => {
      mockGET.mockResolvedValueOnce(
        proxyError(
          502,
          'BAD_GATEWAY',
          'the agent card could not be read: HTTP 503: no endpoints available for service "billing-agent"',
        ),
      );

      await expect(
        createService().fetchAgentCard(binding, 'token'),
      ).rejects.toMatchObject({
        name: 'AgentUnreachableError',
        statusCode: 502,
        message:
          'The agent is unreachable: the agent card could not be read: HTTP 503: no endpoints available for service "billing-agent"',
      });
    });

    it('keeps a 502 that is not about the agent a plain failure', async () => {
      mockPOST.mockResolvedValueOnce(createErrorResponse(502, 'bad gateway'));

      const error = await createService()
        .invokeAgent(binding, { jsonrpc: '2.0' }, 'token')
        .catch(e => e);

      expect(error.name).toBe('Error');
      expect(error.statusCode).toBeUndefined();
    });

    it('maps a missing permission and a missing A2A endpoint', async () => {
      mockGET.mockResolvedValueOnce(createErrorResponse(403, 'forbidden'));
      mockPOST.mockResolvedValueOnce(
        createErrorResponse(404, 'A2A endpoint not found'),
      );

      await expect(
        createService().fetchAgentCard(binding, 'token'),
      ).rejects.toMatchObject({ name: 'NotAllowedError' });
      await expect(
        createService().invokeAgent(binding, { jsonrpc: '2.0' }, 'token'),
      ).rejects.toMatchObject({
        name: 'NotFoundError',
        message: 'A2A endpoint not found',
      });
    });
  });
});
