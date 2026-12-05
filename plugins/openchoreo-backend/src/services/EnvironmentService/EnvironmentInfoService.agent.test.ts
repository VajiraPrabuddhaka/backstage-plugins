import { mockServices } from '@backstage/backend-test-utils';
import { ConflictError, NotFoundError } from '@backstage/errors';
import { createOkResponse, createErrorResponse } from '@openchoreo/test-utils';
import {
  EnvironmentInfoService,
  PipelineUnavailableError,
} from './EnvironmentInfoService';

const mockGET = jest.fn();
const mockPOST = jest.fn();
const mockPUT = jest.fn();
const mockDELETE = jest.fn();

jest.mock('@openchoreo/openchoreo-client-node', () => ({
  ...jest.requireActual('@openchoreo/openchoreo-client-node'),
  createOpenChoreoApiClient: jest.fn(() => ({
    GET: mockGET,
    POST: mockPOST,
    PUT: mockPUT,
    DELETE: mockDELETE,
  })),
  fetchAllPages: jest.fn((fetchPage: (cursor?: string) => Promise<any>) =>
    fetchPage(undefined).then((page: any) => page.items),
  ),
}));

const NS = 'default';
const target = {
  agentName: 'billing-agent',
  projectName: 'support-desk',
  namespaceName: NS,
};

const BINDINGS = '/api/v1/namespaces/{namespaceName}/agentreleasebindings';
const BINDING = `${BINDINGS}/{agentReleaseBindingName}`;

function binding(
  name: string,
  environment: string,
  overrides: { projectName?: string; status?: any } = {},
) {
  return {
    metadata: {
      name,
      namespace: NS,
      labels: { 'openchoreo.dev/agent': 'billing-agent', team: 'billing' },
      annotations: { 'example.com/owner': 'billing-team' },
      creationTimestamp: '2026-12-05T07:11:42Z',
    },
    spec: {
      owner: {
        projectName: overrides.projectName ?? 'support-desk',
        agentName: 'billing-agent',
      },
      environment,
      releaseName: 'billing-agent-76bf665467',
      agentTypeEnvironmentConfigs: { replicas: 2 },
      workloadOverrides: {
        container: { env: [{ key: 'LOG', value: 'debug' }] },
      },
      state: 'Active',
    },
    status: overrides.status,
  };
}

function environmentResource(name: string) {
  return {
    metadata: { name, namespace: NS, uid: `${name}-uid` },
    spec: { dataPlaneRef: { kind: 'DataPlane', name: 'default' } },
  };
}

/**
 * Routes GETs by API path so the parallel calls of the env-info join do not
 * depend on call order.
 */
function routeGets(routes: Record<string, unknown>) {
  mockGET.mockImplementation((path: string) => {
    if (!(path in routes)) {
      return Promise.resolve(createErrorResponse(404));
    }
    return Promise.resolve(createOkResponse(routes[path]));
  });
}

function createService() {
  return EnvironmentInfoService.create(
    mockServices.logger.mock(),
    'http://test:8080',
  );
}

describe('EnvironmentInfoService agent bindings', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('updateAgentReleaseBinding', () => {
    it('moves the binding in the environment to the release, keeping every other field', async () => {
      // Named outside the portal's <agent>-<environment> convention.
      const existing = binding('billing-dev-by-gitops', 'development');
      routeGets({ [BINDINGS]: { items: [existing] }, [BINDING]: existing });
      mockPUT.mockResolvedValue(createOkResponse({ ok: true }));

      const result = await createService().updateAgentReleaseBinding(
        {
          ...target,
          environment: 'development',
          releaseName: 'billing-agent-8459f87745',
        },
        'token',
      );

      expect(result).toEqual({ ok: true });
      expect(mockPOST).not.toHaveBeenCalled();
      // The binding is read afresh by name before it is sent back.
      expect(mockGET).toHaveBeenCalledWith(BINDING, {
        params: {
          path: {
            namespaceName: NS,
            agentReleaseBindingName: 'billing-dev-by-gitops',
          },
        },
      });
      const [path, opts] = mockPUT.mock.calls[0];
      expect(path).toBe(BINDING);
      expect(opts.params.path.agentReleaseBindingName).toBe(
        'billing-dev-by-gitops',
      );
      expect(opts.body).toEqual({
        ...existing,
        spec: { ...existing.spec, releaseName: 'billing-agent-8459f87745' },
      });
    });

    it("ignores another project's binding of a same-named agent", async () => {
      routeGets({
        [BINDINGS]: {
          items: [
            binding('billing-agent-development', 'development', {
              projectName: 'other',
            }),
          ],
        },
      });
      mockPOST.mockResolvedValue(createOkResponse({}));

      await createService().updateAgentReleaseBinding(
        {
          ...target,
          environment: 'development',
          releaseName: 'billing-agent-76bf665467',
        },
        'token',
      );

      expect(mockGET).toHaveBeenCalledWith(BINDINGS, {
        params: {
          path: { namespaceName: NS },
          query: { agent: 'billing-agent', limit: 100, cursor: undefined },
        },
      });
      expect(mockPUT).not.toHaveBeenCalled();
      expect(mockPOST).toHaveBeenCalledTimes(1);
    });

    it('creates <agent>-<environment> when the agent does not run there', async () => {
      routeGets({
        [BINDINGS]: {
          items: [binding('billing-agent-development', 'development')],
        },
      });
      mockPOST.mockResolvedValue(createOkResponse({ created: true }));

      const result = await createService().updateAgentReleaseBinding(
        {
          ...target,
          environment: 'staging',
          releaseName: 'billing-agent-76bf665467',
        },
        'token',
      );

      expect(result).toEqual({ created: true });
      expect(mockPUT).not.toHaveBeenCalled();
      expect(mockPOST).toHaveBeenCalledWith(BINDINGS, {
        params: { path: { namespaceName: NS } },
        body: {
          metadata: { name: 'billing-agent-staging', namespace: NS },
          spec: {
            owner: { projectName: 'support-desk', agentName: 'billing-agent' },
            environment: 'staging',
            releaseName: 'billing-agent-76bf665467',
            state: 'Active',
          },
        },
      });
    });

    it('moves the binding a concurrent request created first', async () => {
      const created = binding('billing-agent-staging', 'staging');
      mockGET
        // The first lookup finds nothing.
        .mockResolvedValueOnce(createOkResponse({ items: [] }))
        // After the 409, the lookup finds the other request's binding...
        .mockResolvedValueOnce(createOkResponse({ items: [created] }))
        // ...which is read afresh before the update.
        .mockResolvedValueOnce(createOkResponse(created));
      mockPOST.mockResolvedValue(createErrorResponse(409, 'already exists'));
      mockPUT.mockResolvedValue(createOkResponse({ ok: true }));

      const result = await createService().updateAgentReleaseBinding(
        {
          ...target,
          environment: 'staging',
          releaseName: 'billing-agent-8459f87745',
        },
        'token',
      );

      expect(result).toEqual({ ok: true });
      expect(mockPUT.mock.calls[0][1].body.spec.releaseName).toBe(
        'billing-agent-8459f87745',
      );
    });

    it('creates the binding with the overrides it is deployed with', async () => {
      routeGets({ [BINDINGS]: { items: [] } });
      mockPOST.mockResolvedValue(createOkResponse({ created: true }));

      await createService().updateAgentReleaseBinding(
        {
          ...target,
          environment: 'staging',
          releaseName: 'billing-agent-76bf665467',
          overrides: {
            agentTypeEnvironmentConfigs: { replicas: 3 },
            traitEnvironmentConfigs: {},
            workloadOverrides: { container: { env: [], files: [] } },
          },
          expectedOverrides: {},
        },
        'token',
      );

      // The empty overrides are left out.
      expect(mockPOST.mock.calls[0][1].body.spec).toEqual({
        owner: { projectName: 'support-desk', agentName: 'billing-agent' },
        environment: 'staging',
        releaseName: 'billing-agent-76bf665467',
        state: 'Active',
        agentTypeEnvironmentConfigs: { replicas: 3 },
      });
    });

    it('promotes to an existing binding and replaces its overrides', async () => {
      const existing = binding('billing-agent-staging', 'staging');
      routeGets({ [BINDINGS]: { items: [existing] }, [BINDING]: existing });
      mockPUT.mockResolvedValue(createOkResponse({ ok: true }));

      await createService().updateAgentReleaseBinding(
        {
          ...target,
          environment: 'staging',
          releaseName: 'billing-agent-8459f87745',
          overrides: { agentTypeEnvironmentConfigs: { replicas: 3 } },
          expectedOverrides: {
            agentTypeEnvironmentConfigs:
              existing.spec.agentTypeEnvironmentConfigs,
            workloadOverrides: existing.spec.workloadOverrides,
          },
        },
        'token',
      );

      const { workloadOverrides: _cleared, ...spec } = existing.spec;
      expect(mockPUT.mock.calls[0][1].body).toEqual({
        ...existing,
        spec: {
          ...spec,
          releaseName: 'billing-agent-8459f87745',
          agentTypeEnvironmentConfigs: { replicas: 3 },
        },
      });
    });
  });

  describe('patchAgentReleaseBindingOverrides', () => {
    const loaded = {
      agentTypeEnvironmentConfigs: { replicas: 2 },
      workloadOverrides: {
        container: { env: [{ key: 'LOG', value: 'debug' }] },
      },
    };

    it('replaces the overrides, keeping the release and every other field', async () => {
      // Someone promoted the environment since the overrides were loaded.
      const existing = {
        ...binding('billing-dev-by-gitops', 'development'),
        spec: {
          ...binding('billing-dev-by-gitops', 'development').spec,
          releaseName: 'billing-agent-8459f87745',
        },
      };
      routeGets({ [BINDINGS]: { items: [existing] }, [BINDING]: existing });
      mockPUT.mockResolvedValue(createOkResponse({ ok: true }));

      const result = await createService().patchAgentReleaseBindingOverrides(
        {
          ...target,
          environment: 'development',
          overrides: {
            agentTypeEnvironmentConfigs: { replicas: 2 },
            workloadOverrides: {
              container: {
                env: [
                  { key: 'LOG', value: 'debug' },
                  { key: 'MAX_OUTPUT_TOKENS', value: '8192' },
                ],
                files: [],
              },
            },
          },
          expectedOverrides: loaded,
        },
        'token',
      );

      expect(result).toEqual({ ok: true });
      const [path, opts] = mockPUT.mock.calls[0];
      expect(path).toBe(BINDING);
      expect(opts.params.path.agentReleaseBindingName).toBe(
        'billing-dev-by-gitops',
      );
      expect(opts.body).toEqual({
        ...existing,
        spec: {
          ...existing.spec,
          workloadOverrides: {
            container: {
              env: [
                { key: 'LOG', value: 'debug' },
                { key: 'MAX_OUTPUT_TOKENS', value: '8192' },
              ],
            },
          },
        },
      });
    });

    it('clears every override, leaving none of the fields', async () => {
      const existing = binding('billing-agent-development', 'development');
      routeGets({ [BINDINGS]: { items: [existing] }, [BINDING]: existing });
      mockPUT.mockResolvedValue(createOkResponse({ ok: true }));

      await createService().patchAgentReleaseBindingOverrides(
        {
          ...target,
          environment: 'development',
          overrides: {
            agentTypeEnvironmentConfigs: {},
            traitEnvironmentConfigs: {},
            workloadOverrides: {},
          },
          expectedOverrides: loaded,
        },
        'token',
      );

      const spec = mockPUT.mock.calls[0][1].body.spec;
      expect(Object.keys(spec).sort()).toEqual([
        'environment',
        'owner',
        'releaseName',
        'state',
      ]);
    });

    it('fails with a conflict when the overrides changed since they were loaded', async () => {
      const existing = binding('billing-agent-development', 'development');
      routeGets({ [BINDINGS]: { items: [existing] }, [BINDING]: existing });

      await expect(
        createService().patchAgentReleaseBindingOverrides(
          {
            ...target,
            environment: 'development',
            overrides: { agentTypeEnvironmentConfigs: { replicas: 5 } },
            expectedOverrides: { agentTypeEnvironmentConfigs: { replicas: 1 } },
          },
          'token',
        ),
      ).rejects.toBeInstanceOf(ConflictError);
      expect(mockPUT).not.toHaveBeenCalled();
    });

    it('fails with NotFoundError when the agent does not run there', async () => {
      routeGets({ [BINDINGS]: { items: [] } });

      await expect(
        createService().patchAgentReleaseBindingOverrides(
          {
            ...target,
            environment: 'staging',
            overrides: { agentTypeEnvironmentConfigs: { replicas: 2 } },
          },
          'token',
        ),
      ).rejects.toBeInstanceOf(NotFoundError);
      expect(mockPUT).not.toHaveBeenCalled();
      expect(mockPOST).not.toHaveBeenCalled();
    });
  });

  describe('deleteAgentReleaseBinding', () => {
    it('deletes the binding in the environment', async () => {
      routeGets({
        [BINDINGS]: { items: [binding('billing-agent-staging', 'staging')] },
      });
      mockDELETE.mockResolvedValue(createOkResponse(undefined));

      const result = await createService().deleteAgentReleaseBinding(
        { ...target, environment: 'staging' },
        'token',
      );

      expect(result).toEqual({ success: true });
      expect(mockDELETE).toHaveBeenCalledWith(BINDING, {
        params: {
          path: {
            namespaceName: NS,
            agentReleaseBindingName: 'billing-agent-staging',
          },
        },
      });
    });

    it('fails with NotFoundError when the agent does not run there', async () => {
      routeGets({ [BINDINGS]: { items: [] } });

      await expect(
        createService().deleteAgentReleaseBinding(
          { ...target, environment: 'staging' },
          'token',
        ),
      ).rejects.toBeInstanceOf(NotFoundError);
      expect(mockDELETE).not.toHaveBeenCalled();
    });
  });

  describe('the resource tree of an agent binding', () => {
    const request = {
      namespaceName: NS,
      releaseBindingName: 'billing-agent-development',
    };

    it('reads the tree, events and logs of an AgentReleaseBinding', async () => {
      mockGET.mockResolvedValue(createOkResponse({ renderedReleases: [] }));
      const service = createService();

      await service.fetchResourceTree(
        { ...request, bindingKind: 'AgentReleaseBinding' },
        'token',
      );
      await service.fetchResourceEvents(
        {
          ...request,
          bindingKind: 'AgentReleaseBinding',
          group: '',
          version: 'v1',
          kind: 'Pod',
          name: 'billing-agent-abc',
        },
        'token',
      );
      await service.fetchPodLogs(
        {
          ...request,
          bindingKind: 'AgentReleaseBinding',
          podName: 'billing-agent-abc',
          sinceSeconds: 600,
        },
        'token',
      );

      const path = {
        namespaceName: NS,
        agentReleaseBindingName: 'billing-agent-development',
      };
      expect(mockGET.mock.calls).toEqual([
        [`${BINDING}/k8sresources/tree`, { params: { path } }],
        [
          `${BINDING}/k8sresources/events`,
          {
            params: {
              path,
              query: { version: 'v1', kind: 'Pod', name: 'billing-agent-abc' },
            },
          },
        ],
        [
          `${BINDING}/k8sresources/logs`,
          {
            params: {
              path,
              query: { podName: 'billing-agent-abc', sinceSeconds: 600 },
            },
          },
        ],
      ]);
    });

    it('reads a ReleaseBinding by default', async () => {
      mockGET.mockResolvedValue(createOkResponse({ renderedReleases: [] }));

      await createService().fetchResourceTree(request, 'token');

      expect(mockGET).toHaveBeenCalledWith(
        '/api/v1/namespaces/{namespaceName}/releasebindings/{releaseBindingName}/k8sresources/tree',
        {
          params: {
            path: {
              namespaceName: NS,
              releaseBindingName: 'billing-agent-development',
            },
          },
        },
      );
    });
  });

  describe('fetchAgentEnvironmentInfo', () => {
    const baseRoutes = {
      '/api/v1/namespaces/{namespaceName}/environments': {
        items: [
          environmentResource('production'),
          environmentResource('staging'),
          environmentResource('development'),
        ],
      },
      '/api/v1/namespaces/{namespaceName}/projects/{projectName}': {
        metadata: { name: 'support-desk', namespace: NS },
        spec: { deploymentPipelineRef: { name: 'default' } },
      },
      '/api/v1/namespaces/{namespaceName}/deploymentpipelines/{deploymentPipelineName}':
        {
          metadata: { name: 'default', namespace: NS },
          spec: {
            promotionPaths: [
              {
                sourceEnvironmentRef: 'development',
                targetEnvironmentRefs: [{ name: 'staging' }],
              },
              {
                sourceEnvironmentRef: 'staging',
                targetEnvironmentRefs: [{ name: 'production' }],
              },
            ],
          },
        },
      '/api/v1/namespaces/{namespaceName}/agents/{agentName}': {
        metadata: { name: 'billing-agent', namespace: NS },
        status: {
          latestRelease: { name: 'billing-agent-76bf665467', hash: '76bf' },
        },
      },
    };

    it('lists every pipeline environment with the binding there', async () => {
      const pending = binding('billing-agent-staging', 'staging', {
        status: {
          lastSpecUpdateTime: '2026-12-05T10:20:00Z',
          conditions: [
            {
              type: 'Ready',
              status: 'False',
              reason: 'ConnectionsPending',
              message: '1 connection pending',
              lastTransitionTime: '2026-12-05T10:20:01Z',
            },
          ],
          pendingConnections: [
            {
              namespace: NS,
              project: 'support-desk',
              component: 'lago-mcp',
              endpoint: 'mcp',
              reason: 'lago-mcp is not deployed to staging',
            },
          ],
        },
      });
      routeGets({ ...baseRoutes, [BINDINGS]: { items: [pending] } });

      const result = await createService().fetchAgentEnvironmentInfo(
        target,
        'token',
      );

      expect(result.map(e => e.name)).toEqual([
        'development',
        'staging',
        'production',
      ]);
      const [development, staging, production] = result;
      expect(development.bindingName).toBeUndefined();
      expect(development).toMatchObject({
        latestRelease: 'billing-agent-76bf665467',
        promotionTargets: [{ name: 'staging', resourceName: 'staging' }],
      });
      expect(staging).toMatchObject({
        bindingName: 'billing-agent-staging',
        releaseName: 'billing-agent-76bf665467',
        status: 'NotReady',
        statusReason: 'ConnectionsPending',
        statusMessage: '1 connection pending',
        lastDeployed: '2026-12-05T10:20:00Z',
        promotionTargets: [{ name: 'production', resourceName: 'production' }],
      });
      // The binding is carried whole, for its conditions and connections.
      expect(staging.binding).toEqual(pending);
      expect(production.promotionTargets).toBeUndefined();
    });

    it('fails when the project has no deployment pipeline', async () => {
      routeGets({
        ...baseRoutes,
        '/api/v1/namespaces/{namespaceName}/projects/{projectName}': {
          metadata: { name: 'support-desk', namespace: NS },
          spec: {},
        },
        [BINDINGS]: { items: [] },
      });

      await expect(
        createService().fetchAgentEnvironmentInfo(target, 'token'),
      ).rejects.toBeInstanceOf(PipelineUnavailableError);
    });
  });
});
