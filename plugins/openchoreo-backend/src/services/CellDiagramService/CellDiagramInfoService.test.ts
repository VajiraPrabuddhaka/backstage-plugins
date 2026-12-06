import { mockServices } from '@backstage/backend-test-utils';
import { ConfigReader } from '@backstage/config';
import { createOkResponse } from '@openchoreo/test-utils';
import { CellDiagramInfoService } from './CellDiagramInfoService';

const mockGET = jest.fn();
const mockObsPOST = jest.fn();
const mockResolveForEnvironment = jest.fn();

jest.mock('@openchoreo/openchoreo-client-node', () => ({
  ...jest.requireActual('@openchoreo/openchoreo-client-node'),
  createOpenChoreoApiClient: jest.fn(() => ({
    GET: mockGET,
  })),
  createObservabilityClientWithUrl: jest.fn(() => ({
    POST: mockObsPOST,
  })),
  ObservabilityUrlResolver: jest.fn().mockImplementation(() => ({
    resolveForEnvironment: mockResolveForEnvironment,
  })),
  fetchAllPages: jest.fn((fetchPage: (cursor?: string) => Promise<any>) =>
    fetchPage(undefined).then((page: any) => page.items),
  ),
}));

const mockLogger = mockServices.logger.mock();
const config = new ConfigReader({});

function createService() {
  return new CellDiagramInfoService(mockLogger, 'http://test:8080', config);
}

const k8sComponent = (name: string, componentType: string) => ({
  metadata: {
    name,
    namespace: 'test-ns',
    uid: `uid-${name}`,
    creationTimestamp: '2025-01-06T10:00:00Z',
    labels: {},
    annotations: {},
  },
  spec: {
    owner: { projectName: 'my-project' },
    componentType: { kind: 'ComponentType', name: componentType },
  },
  status: { conditions: [] },
});

const k8sWorkload = (
  componentName: string,
  opts?: {
    endpoints?: Record<string, any>;
    dependencies?: any;
  },
) => ({
  metadata: { name: `${componentName}-workload`, namespace: 'test-ns' },
  spec: {
    owner: { projectName: 'my-project', componentName },
    ...(opts?.endpoints && { endpoints: opts.endpoints }),
    ...(opts?.dependencies && { dependencies: opts.dependencies }),
  },
  status: {},
});

describe('CellDiagramInfoService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // A call that a test queues no response for, such as the agents list,
    // gets an empty page.
    mockGET.mockResolvedValue(createOkResponse({ items: [], pagination: {} }));
  });

  describe('fetchProjectInfo', () => {
    it('returns project with components and correct types', async () => {
      // First fetchAllPages call: components
      mockGET.mockResolvedValueOnce(
        createOkResponse({
          items: [
            k8sComponent('api-svc', 'deployment/service'),
            k8sComponent('web-ui', 'deployment/web-app'),
            k8sComponent('cron-job', 'cronjob/cleanup'),
          ],
          pagination: {},
        }),
      );
      // Second fetchAllPages call: workloads
      mockGET.mockResolvedValueOnce(
        createOkResponse({ items: [], pagination: {} }),
      );
      const service = createService();
      const result = await service.fetchProjectInfo(
        { projectName: 'my-project', namespaceName: 'test-ns' },
        'token-123',
      );

      expect(result).toBeDefined();
      expect(result!.id).toBe('my-project');
      expect(result!.components).toHaveLength(3);

      const apiSvc = result!.components.find(c => c.id === 'api-svc');
      expect(apiSvc!.type).toBe('service');

      const webUi = result!.components.find(c => c.id === 'web-ui');
      expect(webUi!.type).toBe('web-app');

      const cronJob = result!.components.find(c => c.id === 'cron-job');
      expect(cronJob!.type).toBe('scheduled-task');
    });

    it('excludes job/* components from diagram', async () => {
      mockGET.mockResolvedValueOnce(
        createOkResponse({
          items: [
            k8sComponent('migration', 'job/db-migrate'),
            k8sComponent('api', 'deployment/service'),
          ],
          pagination: {},
        }),
      );
      mockGET.mockResolvedValueOnce(
        createOkResponse({ items: [], pagination: {} }),
      );

      const service = createService();
      const result = await service.fetchProjectInfo(
        { projectName: 'proj', namespaceName: 'ns' },
        'token',
      );

      expect(result!.components).toHaveLength(1);
      expect(result!.components[0].id).toBe('api');
    });

    it('returns an empty project when no components found (so the UI can render an empty diagram instead of spinning forever)', async () => {
      mockGET.mockResolvedValueOnce(
        createOkResponse({ items: [], pagination: {} }),
      );
      mockGET.mockResolvedValueOnce(
        createOkResponse({ items: [], pagination: {} }),
      );

      const service = createService();
      const result = await service.fetchProjectInfo(
        { projectName: 'proj', namespaceName: 'ns' },
        'token',
      );

      expect(result).toBeDefined();
      expect(result!.id).toBe('proj');
      expect(result!.components).toEqual([]);
      expect(result!.connections).toEqual([]);
    });

    it('returns undefined on API error', async () => {
      // The service uses manual error checking (not assertApiResponse),
      // so the error is thrown inside fetchAllPages. The service's try/catch
      // catches it and returns undefined.
      mockGET.mockResolvedValueOnce({
        data: undefined,
        error: { message: 'fail' },
        response: {
          ok: false,
          status: 500,
          statusText: 'Internal Server Error',
        },
      });
      // Second call for workloads (may or may not be reached due to Promise.all)
      mockGET.mockResolvedValueOnce({
        data: undefined,
        error: { message: 'fail' },
        response: {
          ok: false,
          status: 500,
          statusText: 'Internal Server Error',
        },
      });

      const service = createService();
      const result = await service.fetchProjectInfo(
        { projectName: 'proj', namespaceName: 'ns' },
        'token',
      );

      expect(result).toBeUndefined();
    });

    it('builds connections from workload dependencies', async () => {
      mockGET.mockResolvedValueOnce(
        createOkResponse({
          items: [
            k8sComponent('frontend', 'deployment/web-app'),
            k8sComponent('backend', 'deployment/service'),
          ],
          pagination: {},
        }),
      );
      mockGET.mockResolvedValueOnce(
        createOkResponse({
          items: [
            k8sWorkload('frontend', {
              dependencies: {
                endpoints: [
                  { name: 'api', component: 'backend', project: 'my-project' },
                ],
              },
            }),
          ],
          pagination: {},
        }),
      );

      const service = createService();
      const result = await service.fetchProjectInfo(
        { projectName: 'my-project', namespaceName: 'test-ns' },
        'token',
      );

      const frontend = result!.components.find(c => c.id === 'frontend');
      expect(frontend!.connections).toHaveLength(1);
      expect(frontend!.connections![0].onPlatform).toBe(true);
      expect(frontend!.connections![0].label).toBe('backend/api');
    });

    it('maps workload endpoints to services with gateway visibility', async () => {
      mockGET.mockResolvedValueOnce(
        createOkResponse({
          items: [k8sComponent('api', 'deployment/service')],
          pagination: {},
        }),
      );
      mockGET.mockResolvedValueOnce(
        createOkResponse({
          items: [
            k8sWorkload('api', {
              endpoints: {
                http: {
                  type: 'HTTP',
                  visibility: ['external', 'internal'],
                },
              },
            }),
          ],
          pagination: {},
        }),
      );

      const service = createService();
      const result = await service.fetchProjectInfo(
        { projectName: 'my-project', namespaceName: 'test-ns' },
        'token',
      );

      const api = result!.components.find(c => c.id === 'api');
      const httpService = (api!.services as any).http;
      expect(httpService.type).toBe('HTTP');
      expect(httpService.deploymentMetadata.gateways.internet.isExposed).toBe(
        true,
      );
      expect(httpService.deploymentMetadata.gateways.intranet.isExposed).toBe(
        true,
      );
    });

    it('renders proxy/* components as api-proxy type', async () => {
      mockGET.mockResolvedValueOnce(
        createOkResponse({
          items: [k8sComponent('my-proxy', 'proxy/http')],
          pagination: {},
        }),
      );
      mockGET.mockResolvedValueOnce(
        createOkResponse({ items: [], pagination: {} }),
      );

      const service = createService();
      const result = await service.fetchProjectInfo(
        { projectName: 'my-project', namespaceName: 'test-ns' },
        'token',
      );

      expect(result!.components).toHaveLength(1);
      expect(result!.components[0].type).toBe('api-proxy');
    });

    it('attaches gateway observations when observability is available (Phase 1)', async () => {
      mockGET
        // components
        .mockResolvedValueOnce(
          createOkResponse({
            items: [k8sComponent('api', 'deployment/service')],
            pagination: {},
          }),
        )
        // workloads
        .mockResolvedValueOnce(
          createOkResponse({
            items: [
              k8sWorkload('api', {
                endpoints: {
                  http: { type: 'HTTP', visibility: ['external'] },
                },
              }),
            ],
            pagination: {},
          }),
        );
      // resources

      mockResolveForEnvironment.mockResolvedValueOnce({
        observerUrl: 'http://observer:8080',
      });

      // Phase 1: HTTP metrics query returns traffic
      mockObsPOST.mockResolvedValueOnce(
        createOkResponse({
          requestCount: [{ timestamp: 1, value: 5 }],
          unsuccessfulRequestCount: [{ timestamp: 1, value: 1 }],
          meanLatency: [{ timestamp: 1, value: 0.01 }],
          latencyP50: [{ timestamp: 1, value: 0.005 }],
          latencyP90: [{ timestamp: 1, value: 0.02 }],
          latencyP99: [{ timestamp: 1, value: 0.05 }],
        }),
      );
      // Phase 2: runtime topology returns no edges
      mockObsPOST.mockResolvedValueOnce(createOkResponse({ edges: [] }));

      const service = createService();
      const result = await service.fetchProjectInfo(
        {
          projectName: 'my-project',
          namespaceName: 'test-ns',
          environmentName: 'dev',
          startTime: new Date(Date.now() - 3600_000).toISOString(),
          endTime: new Date().toISOString(),
        },
        'token',
      );

      expect(result).toBeDefined();
      const api = result!.components.find(c => c.id === 'api');
      const httpSvc = (api!.services as any).http;
      expect(
        httpSvc.deploymentMetadata.gateways.internet.observations,
      ).toBeDefined();
      expect(
        httpSvc.deploymentMetadata.gateways.internet.observations[0]
          .requestCount,
      ).toBeGreaterThan(0);
    });

    it('attaches connection observations from runtime topology (Phase 2)', async () => {
      mockGET
        .mockResolvedValueOnce(
          createOkResponse({
            items: [
              k8sComponent('frontend', 'deployment/web-app'),
              k8sComponent('backend', 'deployment/service'),
            ],
            pagination: {},
          }),
        )
        .mockResolvedValueOnce(
          createOkResponse({
            items: [
              k8sWorkload('frontend', {
                dependencies: {
                  endpoints: [
                    {
                      name: 'api',
                      component: 'backend',
                      project: 'my-project',
                    },
                  ],
                },
              }),
            ],
            pagination: {},
          }),
        );

      mockResolveForEnvironment.mockResolvedValueOnce({
        observerUrl: 'http://observer:8080',
      });

      // Phase 1: no traffic for either component
      mockObsPOST
        .mockResolvedValueOnce(createOkResponse({ requestCount: [] }))
        .mockResolvedValueOnce(createOkResponse({ requestCount: [] }));

      // Phase 2: runtime topology returns a component->component edge
      mockObsPOST.mockResolvedValueOnce(
        createOkResponse({
          edges: [
            {
              source: {
                kind: 'component',
                component: 'frontend',
                componentUid: 'uid-frontend',
              },
              target: {
                kind: 'component',
                component: 'backend',
                componentUid: 'uid-backend',
              },
              metrics: {
                requestCount: 42,
                unsuccessfulRequestCount: 2,
                meanLatency: 0.01,
                latencyP50: 0.005,
                latencyP90: 0.02,
                latencyP99: 0.05,
              },
            },
          ],
        }),
      );

      const service = createService();
      const result = await service.fetchProjectInfo(
        {
          projectName: 'my-project',
          namespaceName: 'test-ns',
          environmentName: 'dev',
        },
        'token',
      );

      const frontend = result!.components.find(c => c.id === 'frontend');
      const conn = frontend!.connections?.find(c =>
        (c.id ?? '').includes('backend'),
      );
      expect(conn).toBeDefined();
      expect((conn as any).observations?.[0].requestCount).toBe(42);
    });

    it('adds runtime-only connection when no static connection matches', async () => {
      mockGET
        .mockResolvedValueOnce(
          createOkResponse({
            items: [
              k8sComponent('svc-a', 'deployment/service'),
              k8sComponent('svc-b', 'deployment/service'),
            ],
            pagination: {},
          }),
        )
        // no workload dependencies
        .mockResolvedValueOnce(createOkResponse({ items: [], pagination: {} }));

      mockResolveForEnvironment.mockResolvedValueOnce({
        observerUrl: 'http://observer:8080',
      });

      // Phase 1: no traffic
      mockObsPOST
        .mockResolvedValueOnce(createOkResponse({ requestCount: [] }))
        .mockResolvedValueOnce(createOkResponse({ requestCount: [] }));

      // Phase 2: runtime topology has an edge with no static match
      mockObsPOST.mockResolvedValueOnce(
        createOkResponse({
          edges: [
            {
              source: { kind: 'component', component: 'svc-a' },
              target: { kind: 'component', component: 'svc-b' },
              metrics: {
                requestCount: 10,
                unsuccessfulRequestCount: 0,
                meanLatency: 0.001,
              },
            },
          ],
        }),
      );

      const service = createService();
      const result = await service.fetchProjectInfo(
        {
          projectName: 'my-project',
          namespaceName: 'test-ns',
          environmentName: 'dev',
        },
        'token',
      );

      const svcA = result!.components.find(c => c.id === 'svc-a');
      const runtimeConn = svcA!.connections?.find(
        c => (c as any).observationOnly === true,
      );
      expect(runtimeConn).toBeDefined();
      expect((runtimeConn as any).observations?.[0].requestCount).toBe(10);
    });

    it('skips Phase 2 gracefully when runtime-topology returns 404', async () => {
      mockGET
        .mockResolvedValueOnce(
          createOkResponse({
            items: [k8sComponent('api', 'deployment/service')],
            pagination: {},
          }),
        )
        .mockResolvedValueOnce(createOkResponse({ items: [], pagination: {} }));

      mockResolveForEnvironment.mockResolvedValueOnce({
        observerUrl: 'http://observer:8080',
      });

      // Phase 1: no traffic
      mockObsPOST.mockResolvedValueOnce(createOkResponse({ requestCount: [] }));

      // Phase 2: 404 from older observer
      mockObsPOST.mockResolvedValueOnce({
        data: undefined,
        error: { message: 'not found' },
        response: { ok: false, status: 404, statusText: 'Not Found' },
      });

      const service = createService();
      const result = await service.fetchProjectInfo(
        {
          projectName: 'my-project',
          namespaceName: 'test-ns',
          environmentName: 'dev',
        },
        'token',
      );

      expect(result).toBeDefined();
      expect(result!.components).toHaveLength(1);
    });

    it('skips enrichment when observer URL is not available', async () => {
      mockGET
        .mockResolvedValueOnce(
          createOkResponse({
            items: [k8sComponent('api', 'deployment/service')],
            pagination: {},
          }),
        )
        .mockResolvedValueOnce(createOkResponse({ items: [], pagination: {} }));

      mockResolveForEnvironment.mockResolvedValueOnce({ observerUrl: null });

      const service = createService();
      const result = await service.fetchProjectInfo(
        {
          projectName: 'my-project',
          namespaceName: 'test-ns',
          environmentName: 'dev',
        },
        'token',
      );

      expect(result).toBeDefined();
      expect(mockObsPOST).not.toHaveBeenCalled();
    });

    it('skips non-component edges in runtime topology', async () => {
      mockGET
        .mockResolvedValueOnce(
          createOkResponse({
            items: [k8sComponent('api', 'deployment/service')],
            pagination: {},
          }),
        )
        .mockResolvedValueOnce(createOkResponse({ items: [], pagination: {} }));

      mockResolveForEnvironment.mockResolvedValueOnce({
        observerUrl: 'http://observer:8080',
      });

      // Phase 1
      mockObsPOST.mockResolvedValueOnce(createOkResponse({ requestCount: [] }));

      // Phase 2: edge with gateway kind (should be skipped)
      mockObsPOST.mockResolvedValueOnce(
        createOkResponse({
          edges: [
            {
              source: { kind: 'gateway', component: 'gw' },
              target: { kind: 'component', component: 'api' },
              metrics: { requestCount: 5 },
            },
          ],
        }),
      );

      const service = createService();
      const result = await service.fetchProjectInfo(
        {
          projectName: 'my-project',
          namespaceName: 'test-ns',
          environmentName: 'dev',
        },
        'token',
      );

      expect(result).toBeDefined();
      const api = result!.components.find(c => c.id === 'api');
      expect(api!.connections).toHaveLength(0);
    });

    it('emits Datastore connections from workload.dependencies.resources', async () => {
      mockGET
        .mockResolvedValueOnce(
          createOkResponse({
            items: [k8sComponent('api', 'deployment/service')],
            pagination: {},
          }),
        )
        .mockResolvedValueOnce(
          createOkResponse({
            items: [
              k8sWorkload('api', {
                dependencies: {
                  resources: [
                    { ref: 'orders-db', envBindings: { host: 'DB_HOST' } },
                    { ref: 'orders-cache' },
                  ],
                },
              }),
            ],
            pagination: {},
          }),
        );

      const service = createService();
      const result = await service.fetchProjectInfo(
        { projectName: 'my-project', namespaceName: 'test-ns' },
        'token',
      );

      const api = result!.components.find(c => c.id === 'api');
      expect(api!.connections).toHaveLength(2);

      const dbConn = api!.connections!.find(c => c.label === 'orders-db');
      expect(dbConn).toBeDefined();
      expect(dbConn!.type).toBe('datastore');
      expect(dbConn!.onPlatform).toBe(true);
      // The cell-diagram lib's getConnectionMetadata splits on `:` and
      // requires 3 or 4 tokens; a malformed id silently disables the edge.
      expect(dbConn!.id).toBe('test-ns:my-project:orders-db:resource');
      expect(dbConn!.id.split(':')).toHaveLength(4);

      const cacheConn = api!.connections!.find(c => c.label === 'orders-cache');
      expect(cacheConn).toBeDefined();
      expect(cacheConn!.type).toBe('datastore');
    });

    it('emits endpoint and resource connections side by side', async () => {
      mockGET
        .mockResolvedValueOnce(
          createOkResponse({
            items: [
              k8sComponent('api', 'deployment/service'),
              k8sComponent('reports', 'deployment/service'),
            ],
            pagination: {},
          }),
        )
        .mockResolvedValueOnce(
          createOkResponse({
            items: [
              k8sWorkload('api', {
                dependencies: {
                  endpoints: [
                    {
                      name: 'http',
                      component: 'reports',
                      project: 'my-project',
                    },
                  ],
                  resources: [{ ref: 'orders-db' }],
                },
              }),
            ],
            pagination: {},
          }),
        );

      const service = createService();
      const result = await service.fetchProjectInfo(
        { projectName: 'my-project', namespaceName: 'test-ns' },
        'token',
      );

      const api = result!.components.find(c => c.id === 'api');
      expect(api!.connections).toHaveLength(2);
      expect(api!.connections!.some(c => c.type === 'http')).toBe(true);
      expect(api!.connections!.some(c => c.type === 'datastore')).toBe(true);
    });

    describe('release lines', () => {
      const lineWorkload = (
        componentName: string,
        releaseLine: string,
        opts?: { endpoints?: Record<string, any>; dependencies?: any },
      ) => {
        const workload = k8sWorkload(componentName, opts);
        return {
          ...workload,
          metadata: {
            ...workload.metadata,
            name: `${componentName}-${releaseLine}-workload`,
          },
          spec: {
            ...workload.spec,
            owner: { ...workload.spec.owner, releaseLine },
          },
        };
      };

      it('renders main, then one node per release line', async () => {
        mockGET
          .mockResolvedValueOnce(
            createOkResponse({
              items: [k8sComponent('api', 'deployment/service')],
              pagination: {},
            }),
          )
          .mockResolvedValueOnce(
            createOkResponse({
              items: [
                lineWorkload('api', 'next'),
                k8sWorkload('api'),
                lineWorkload('api', 'canary'),
              ],
              pagination: {},
            }),
          );

        const result = await createService().fetchProjectInfo(
          { projectName: 'my-project', namespaceName: 'test-ns' },
          'token',
        );

        expect(result!.components.map(c => [c.id, c.label, c.badge])).toEqual([
          ['api', 'api', 'main'],
          ['api@canary', 'api', 'canary'],
          ['api@next', 'api', 'next'],
        ]);
      });

      it('renders a component without release lines without a badge', async () => {
        mockGET
          .mockResolvedValueOnce(
            createOkResponse({
              items: [k8sComponent('api', 'deployment/service')],
              pagination: {},
            }),
          )
          .mockResolvedValueOnce(
            createOkResponse({ items: [k8sWorkload('api')], pagination: {} }),
          );

        const result = await createService().fetchProjectInfo(
          { projectName: 'my-project', namespaceName: 'test-ns' },
          'token',
        );

        expect(result!.components.map(c => [c.id, c.badge])).toEqual([
          ['api', undefined],
        ]);
      });

      it.each([
        [{ releaseLine: 'next' }, 'api@next', 'api:next/http'],
        [{}, 'api', 'api:main/http'],
        [{ releaseLine: 'main' }, 'api', 'api:main/http'],
      ])(
        'links a dependency on %j to its line',
        async (line, targetId, label) => {
          mockGET
            .mockResolvedValueOnce(
              createOkResponse({
                items: [
                  k8sComponent('api', 'deployment/service'),
                  k8sComponent('web', 'deployment/service'),
                ],
                pagination: {},
              }),
            )
            .mockResolvedValueOnce(
              createOkResponse({
                items: [
                  k8sWorkload('api'),
                  lineWorkload('api', 'next'),
                  k8sWorkload('web', {
                    dependencies: {
                      endpoints: [{ component: 'api', name: 'http', ...line }],
                    },
                  }),
                ],
                pagination: {},
              }),
            );

          const result = await createService().fetchProjectInfo(
            { projectName: 'my-project', namespaceName: 'test-ns' },
            'token',
          );

          const web = result!.components.find(c => c.id === 'web');
          expect(web!.connections).toEqual([
            expect.objectContaining({
              id: `test-ns:my-project:${targetId}:http`,
              label,
              onPlatform: true,
            }),
          ]);
        },
      );

      it('scopes gateway metrics to each line', async () => {
        mockGET
          .mockResolvedValueOnce(
            createOkResponse({
              items: [k8sComponent('api', 'deployment/service')],
              pagination: {},
            }),
          )
          .mockResolvedValueOnce(
            createOkResponse({
              items: [k8sWorkload('api'), lineWorkload('api', 'next')],
              pagination: {},
            }),
          );
        mockResolveForEnvironment.mockResolvedValueOnce({
          observerUrl: 'http://observer:8080',
        });
        mockObsPOST.mockResolvedValue(createOkResponse({ edges: [] }));

        await createService().fetchProjectInfo(
          {
            projectName: 'my-project',
            namespaceName: 'test-ns',
            environmentName: 'dev',
          },
          'token',
        );

        const scopes = mockObsPOST.mock.calls
          .filter(([path]) => path === '/api/v1/metrics/query')
          .map(([, req]) => req.body.searchScope);
        expect(scopes).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              component: 'api',
              releaseLine: 'main',
            }),
            expect.objectContaining({ component: 'api', releaseLine: 'next' }),
          ]),
        );
      });
    });

    describe('agents', () => {
      const k8sAgent = (name: string, spec: Record<string, any> = {}) => ({
        metadata: { name, namespace: 'test-ns' },
        spec: {
          owner: { projectName: 'my-project' },
          agentType: { kind: 'AgentType', name: 'agent-sandbox' },
          ...spec,
        },
      });

      // The Workload that an agent's build writes.
      const agentWorkload = (agentName: string) => ({
        metadata: { name: `${agentName}-workload`, namespace: 'test-ns' },
        spec: {
          owner: { projectName: 'my-project', agentName },
          endpoints: { a2a: { port: 8000, protocol: 'A2A', type: 'A2A' } },
        },
      });

      const agentEndpoint = (agentName: string, visibility: string[]) => ({
        metadata: { name: `${agentName}-a2a`, namespace: 'test-ns' },
        spec: {
          owner: { projectName: 'my-project', agentName },
          type: { kind: 'EndpointType', name: 'a2a-http' },
          visibility,
          backendRefs: [
            {
              name: agentName,
              kind: 'Agent',
              agent: { name: agentName, endpoint: 'a2a' },
            },
          ],
        },
      });

      // Path-aware mock: the agents are listed beside the components and
      // workloads, and the Endpoints once there are agents.
      const wireProject = (lists: {
        components?: any[];
        workloads?: any[];
        agents?: any[];
        endpoints?: any[];
      }) => {
        mockGET.mockImplementation((path: string) => {
          const kind = path.split('/').pop() as keyof typeof lists;
          return Promise.resolve(
            createOkResponse({ items: lists[kind] ?? [], pagination: {} }),
          );
        });
      };

      const fetchProject = () =>
        createService().fetchProjectInfo(
          { projectName: 'my-project', namespaceName: 'test-ns' },
          'token',
        );

      it('draws an agent with its tools, the agents it calls and its models', async () => {
        wireProject({
          components: [
            k8sComponent('gitea-mcp', 'deployment/service'),
            k8sComponent('lago-mcp', 'deployment/service'),
          ],
          workloads: [
            agentWorkload('billing-agent'),
            agentWorkload('support-triage'),
          ],
          agents: [
            k8sAgent('billing-agent', {
              models: { resources: [{ ref: 'openrouter' }] },
              tools: {
                mcp: [
                  {
                    component: {
                      project: 'my-project',
                      name: 'lago-mcp',
                      endpoint: 'mcp',
                    },
                    envBindings: { address: 'LAGO_MCP_URL' },
                  },
                ],
              },
            }),
            k8sAgent('support-triage', {
              models: { resources: [{ ref: 'openrouter' }] },
              tools: {
                mcp: [
                  {
                    component: { name: 'gitea-mcp', endpoint: 'mcp' },
                    envBindings: { address: 'GITEA_MCP_URL' },
                  },
                ],
                a2a: [
                  {
                    agent: { name: 'billing-agent', endpoint: 'a2a' },
                    envBindings: { address: 'BILLING_AGENT_URL' },
                  },
                ],
              },
            }),
          ],
          endpoints: [
            agentEndpoint('billing-agent', ['project']),
            agentEndpoint('support-triage', ['project']),
          ],
        });

        const result = await fetchProject();

        expect(result!.components.map(c => [c.id, c.type])).toEqual([
          ['gitea-mcp', 'service'],
          ['lago-mcp', 'service'],
          ['billing-agent', 'agent'],
          ['support-triage', 'agent'],
        ]);
        const triage = result!.components.find(c => c.id === 'support-triage')!;
        expect(Object.keys(triage.services)).toEqual(['a2a']);
        expect(triage.services.a2a).toEqual(
          expect.objectContaining({
            type: 'A2A',
            deploymentMetadata: {
              gateways: {
                internet: { isExposed: false },
                intranet: { isExposed: false },
              },
            },
          }),
        );
        expect(triage.connections).toEqual([
          expect.objectContaining({
            id: 'test-ns:my-project:gitea-mcp:mcp',
            label: 'gitea-mcp/mcp',
            type: 'http',
            onPlatform: true,
          }),
          expect.objectContaining({
            id: 'test-ns:my-project:billing-agent:a2a',
            label: 'billing-agent/a2a',
            type: 'http',
            onPlatform: true,
          }),
          // The id a component's dependency on the Resource has, so that
          // every consumer shares the Resource's node.
          expect.objectContaining({
            id: 'test-ns:my-project:openrouter:resource',
            label: 'openrouter',
            type: 'datastore',
            onPlatform: true,
          }),
        ]);
        const billing = result!.components.find(c => c.id === 'billing-agent')!;
        expect(billing.connections.map(c => c.id)).toEqual([
          'test-ns:my-project:lago-mcp:mcp',
          'test-ns:my-project:openrouter:resource',
        ]);
      });

      it('draws an edge from a component to an agent that its workload depends on', async () => {
        wireProject({
          components: [
            k8sComponent('desk-console', 'deployment/web-app'),
            k8sComponent('gitea', 'deployment/service'),
          ],
          workloads: [
            k8sWorkload('desk-console', {
              dependencies: {
                endpoints: [
                  {
                    component: 'gitea',
                    name: 'http',
                    visibility: 'project',
                    envBindings: { address: 'GITEA_URL' },
                  },
                  {
                    agent: 'support-triage',
                    name: 'a2a',
                    visibility: 'project',
                    envBindings: { address: 'TRIAGE_AGENT_URL' },
                  },
                ],
              },
            }),
            agentWorkload('support-triage'),
          ],
          agents: [k8sAgent('support-triage')],
        });

        const result = await fetchProject();

        const deskConsole = result!.components.find(
          c => c.id === 'desk-console',
        )!;
        expect(deskConsole.connections).toEqual([
          expect.objectContaining({
            id: 'test-ns:my-project:gitea:http',
            label: 'gitea/http',
            onPlatform: true,
            tooltip: 'Dependency on gitea in my-project',
          }),
          expect.objectContaining({
            // The id of the agent's node, which is its name.
            id: 'test-ns:my-project:support-triage:a2a',
            label: 'support-triage/a2a',
            type: 'http',
            onPlatform: true,
            tooltip: 'Dependency on agent support-triage in my-project',
          }),
        ]);
        expect(result!.components.map(c => c.id)).toContain('support-triage');
      });

      it('draws an edge from an agent to another agent that its workload depends on', async () => {
        wireProject({
          agents: [
            k8sAgent('support-triage', {
              workload: {
                container: { image: 'triage:1' },
                dependencies: {
                  endpoints: [
                    {
                      agent: 'billing-agent',
                      name: 'a2a',
                      visibility: 'project',
                      envBindings: {},
                    },
                  ],
                },
              },
            }),
            k8sAgent('billing-agent'),
          ],
        });

        const result = await fetchProject();

        const triage = result!.components.find(c => c.id === 'support-triage')!;
        expect(triage.connections).toEqual([
          expect.objectContaining({
            id: 'test-ns:my-project:billing-agent:a2a',
            label: 'billing-agent/a2a',
            onPlatform: true,
          }),
        ]);
      });

      it('marks a dependency on an agent of another project as off the platform', async () => {
        wireProject({
          components: [k8sComponent('desk-console', 'deployment/web-app')],
          workloads: [
            k8sWorkload('desk-console', {
              dependencies: {
                endpoints: [
                  {
                    project: 'billing',
                    agent: 'billing-agent',
                    name: 'a2a',
                    visibility: 'namespace',
                    envBindings: {},
                  },
                ],
              },
            }),
          ],
        });

        const result = await fetchProject();

        expect(result!.components[0].connections).toEqual([
          expect.objectContaining({
            id: 'test-ns:billing:billing-agent:a2a',
            label: 'billing-agent/a2a',
            onPlatform: false,
            tooltip: 'Dependency on agent billing-agent in billing',
          }),
        ]);
      });

      it('exposes an agent on the gateways that the visibility of its Endpoints names', async () => {
        wireProject({
          workloads: [agentWorkload('billing-agent'), agentWorkload('helper')],
          agents: [k8sAgent('billing-agent'), k8sAgent('helper')],
          endpoints: [agentEndpoint('billing-agent', ['external', 'internal'])],
        });

        const result = await fetchProject();

        const gateways = (id: string) =>
          result!.components.find(c => c.id === id)!.services.a2a
            .deploymentMetadata!.gateways;
        expect(gateways('billing-agent').internet.isExposed).toBe(true);
        expect(gateways('billing-agent').intranet.isExposed).toBe(true);
        expect(gateways('helper').internet.isExposed).toBe(false);
        expect(gateways('helper').intranet.isExposed).toBe(false);
      });

      it('marks a tool and an agent of another project as off the platform', async () => {
        wireProject({
          agents: [
            k8sAgent('support-triage', {
              tools: {
                mcp: [
                  {
                    component: {
                      project: 'shared',
                      name: 'search-mcp',
                      endpoint: 'mcp',
                    },
                    envBindings: {},
                  },
                ],
                a2a: [
                  {
                    agent: {
                      project: 'billing',
                      name: 'billing-agent',
                      endpoint: 'a2a',
                    },
                    envBindings: {},
                  },
                ],
              },
            }),
          ],
        });

        const result = await fetchProject();

        expect(result!.components[0].connections).toEqual([
          expect.objectContaining({
            id: 'test-ns:shared:search-mcp:mcp',
            onPlatform: false,
          }),
          expect.objectContaining({
            id: 'test-ns:billing:billing-agent:a2a',
            onPlatform: false,
          }),
        ]);
      });

      it('takes the workload of an agent from the Agent when it has one inline', async () => {
        wireProject({
          workloads: [agentWorkload('support-triage')],
          agents: [
            k8sAgent('support-triage', {
              workload: {
                container: { image: 'triage:1' },
                endpoints: { chat: { port: 9000, type: 'A2A' } },
                dependencies: { resources: [{ ref: 'tickets-db' }] },
              },
            }),
          ],
        });

        const result = await fetchProject();

        const triage = result!.components[0];
        expect(Object.keys(triage.services)).toEqual(['chat']);
        expect(triage.connections.map(c => c.id)).toEqual([
          'test-ns:my-project:tickets-db:resource',
        ]);
      });

      it('draws a project that has agents and no components', async () => {
        wireProject({ agents: [k8sAgent('support-triage')] });

        const result = await fetchProject();

        expect(result!.components.map(c => [c.id, c.type])).toEqual([
          ['support-triage', 'agent'],
        ]);
        // A node without endpoints still renders.
        expect(Object.keys(result!.components[0].services)).toEqual(['main']);
      });

      it('leaves out an agent named like a component, which does not run', async () => {
        wireProject({
          components: [k8sComponent('triage', 'deployment/service')],
          agents: [k8sAgent('triage')],
        });

        const result = await fetchProject();

        expect(result!.components.map(c => [c.id, c.type])).toEqual([
          ['triage', 'service'],
        ]);
      });

      it('still draws the components when the agents cannot be listed', async () => {
        mockGET.mockImplementation((path: string) =>
          Promise.resolve(
            path.endsWith('/agents')
              ? {
                  data: undefined,
                  error: { message: 'forbidden' },
                  response: { ok: false, status: 403, statusText: 'Forbidden' },
                }
              : createOkResponse({
                  items: path.endsWith('/components')
                    ? [k8sComponent('api', 'deployment/service')]
                    : [],
                  pagination: {},
                }),
          ),
        );

        const result = await fetchProject();

        expect(result!.components.map(c => c.id)).toEqual(['api']);
      });

      it('shows the agents as not exposed when the Endpoints cannot be listed', async () => {
        mockGET.mockImplementation((path: string) => {
          if (path.endsWith('/endpoints')) {
            return Promise.resolve({
              data: undefined,
              error: { message: 'fail' },
              response: {
                ok: false,
                status: 500,
                statusText: 'Internal Server Error',
              },
            });
          }
          const items: Record<string, any[]> = {
            workloads: [agentWorkload('billing-agent')],
            agents: [k8sAgent('billing-agent')],
          };
          return Promise.resolve(
            createOkResponse({
              items: items[path.split('/').pop()!] ?? [],
              pagination: {},
            }),
          );
        });

        const result = await fetchProject();

        expect(
          result!.components[0].services.a2a.deploymentMetadata!.gateways
            .internet.isExposed,
        ).toBe(false);
      });

      it('queries no gateway metrics for an agent', async () => {
        wireProject({
          components: [k8sComponent('api', 'deployment/service')],
          workloads: [agentWorkload('billing-agent')],
          agents: [k8sAgent('billing-agent')],
          endpoints: [agentEndpoint('billing-agent', ['external'])],
        });
        mockResolveForEnvironment.mockResolvedValueOnce({
          observerUrl: 'http://observer:8080',
        });
        mockObsPOST.mockResolvedValue(createOkResponse({ edges: [] }));

        await createService().fetchProjectInfo(
          {
            projectName: 'my-project',
            namespaceName: 'test-ns',
            environmentName: 'dev',
          },
          'token',
        );

        const scopes = mockObsPOST.mock.calls
          .filter(([path]) => path === '/api/v1/metrics/query')
          .map(([, req]) => req.body.searchScope.component);
        expect(scopes).toEqual(['api']);
      });
    });
  });

  describe('fetchNamespaceInfo', () => {
    // Path-aware mock: fetchNamespaceInfo fans out per-project component/workload
    // calls concurrently, so a sequential mockResolvedValueOnce would race.
    const wireNamespace = (opts: {
      projects: string[];
      componentsByProject: Record<string, any[]>;
      workloadsByProject: Record<string, any[]>;
      agentsByProject?: Record<string, any[]>;
    }) => {
      mockGET.mockImplementation((path: string, req: any) => {
        if (path.endsWith('/projects')) {
          return Promise.resolve(
            createOkResponse({
              items: opts.projects.map(name => ({ metadata: { name } })),
              pagination: {},
            }),
          );
        }
        const project = req?.params?.query?.project;
        if (path.endsWith('/components')) {
          return Promise.resolve(
            createOkResponse({
              items: opts.componentsByProject[project] ?? [],
              pagination: {},
            }),
          );
        }
        if (path.endsWith('/workloads')) {
          return Promise.resolve(
            createOkResponse({
              items: opts.workloadsByProject[project] ?? [],
              pagination: {},
            }),
          );
        }
        if (path.endsWith('/agents')) {
          return Promise.resolve(
            createOkResponse({
              items: opts.agentsByProject?.[project] ?? [],
              pagination: {},
            }),
          );
        }
        return Promise.resolve(createOkResponse({ items: [], pagination: {} }));
      });
    };

    it('derives a cross-cell OrgConnection from a tool of an agent in another project', async () => {
      wireNamespace({
        projects: ['proj-a', 'proj-b'],
        componentsByProject: {
          'proj-b': [k8sComponent('search-mcp', 'deployment/service')],
        },
        workloadsByProject: {},
        agentsByProject: {
          'proj-a': [
            {
              metadata: { name: 'support-triage', namespace: 'test-ns' },
              spec: {
                owner: { projectName: 'proj-a' },
                agentType: { kind: 'AgentType', name: 'agent-sandbox' },
                tools: {
                  mcp: [
                    {
                      component: {
                        project: 'proj-b',
                        name: 'search-mcp',
                        endpoint: 'mcp',
                      },
                      envBindings: {},
                    },
                  ],
                },
              },
            },
          ],
        },
      });

      const org = await createService().fetchNamespaceInfo(
        { namespaceName: 'test-ns' },
        'token',
      );

      const projA = org!.projects.find(p => p.id === 'proj-a');
      expect(projA!.components.map(c => c.id)).toEqual(['support-triage']);
      expect(projA!.connections).toEqual([
        expect.objectContaining({
          target: { projectId: 'proj-b', boundary: 'wb' },
        }),
      ]);
    });

    it('derives a cross-cell OrgConnection from a dependency on an agent in another project', async () => {
      wireNamespace({
        projects: ['proj-a', 'proj-b'],
        componentsByProject: {
          'proj-a': [k8sComponent('desk-console', 'deployment/web-app')],
        },
        workloadsByProject: {
          'proj-a': [
            k8sWorkload('desk-console', {
              dependencies: {
                endpoints: [
                  {
                    project: 'proj-b',
                    agent: 'billing-agent',
                    name: 'a2a',
                    visibility: 'namespace',
                    envBindings: {},
                  },
                ],
              },
            }),
          ],
        },
      });

      const org = await createService().fetchNamespaceInfo(
        { namespaceName: 'test-ns' },
        'token',
      );

      const projA = org!.projects.find(p => p.id === 'proj-a');
      expect(projA!.connections).toEqual([
        expect.objectContaining({
          id: 'proj-a->proj-b',
          source: { boundary: 'eb' },
          target: { projectId: 'proj-b', boundary: 'wb' },
        }),
      ]);
    });

    it('aggregates all projects in the namespace into an organization', async () => {
      wireNamespace({
        projects: ['proj-a', 'proj-b'],
        componentsByProject: {
          'proj-a': [k8sComponent('a-svc', 'deployment/service')],
          'proj-b': [k8sComponent('b-svc', 'deployment/service')],
        },
        workloadsByProject: { 'proj-a': [], 'proj-b': [] },
      });

      const service = createService();
      const org = await service.fetchNamespaceInfo(
        { namespaceName: 'test-ns' },
        'token',
      );

      expect(org).toBeDefined();
      expect(org!.id).toBe('test-ns');
      expect(org!.name).toBe('test-ns');
      expect(org!.projects.map(p => p.id).sort()).toEqual(['proj-a', 'proj-b']);
    });

    it('derives a cross-cell OrgConnection from a cross-project dependency', async () => {
      wireNamespace({
        projects: ['proj-a', 'proj-b'],
        componentsByProject: {
          'proj-a': [k8sComponent('a-svc', 'deployment/service')],
          'proj-b': [k8sComponent('b-svc', 'deployment/service')],
        },
        workloadsByProject: {
          // a-svc depends on b-svc which lives in proj-b → cross-project edge
          'proj-a': [
            k8sWorkload('a-svc', {
              dependencies: {
                endpoints: [
                  { name: 'api', component: 'b-svc', project: 'proj-b' },
                ],
              },
            }),
          ],
          'proj-b': [],
        },
      });

      const service = createService();
      const org = await service.fetchNamespaceInfo(
        { namespaceName: 'test-ns' },
        'token',
      );

      const projA = org!.projects.find(p => p.id === 'proj-a');
      expect(projA!.connections).toHaveLength(1);
      const link = projA!.connections![0];
      expect(link.source.boundary).toBe('eb');
      expect((link.target as any).projectId).toBe('proj-b');
      expect((link.target as any).boundary).toBe('wb');

      // proj-b has no outbound cross-project deps.
      const projB = org!.projects.find(p => p.id === 'proj-b');
      expect(projB!.connections ?? []).toHaveLength(0);
    });

    it('does not duplicate OrgConnections for multiple deps on the same target project', async () => {
      wireNamespace({
        projects: ['proj-a', 'proj-b'],
        componentsByProject: {
          'proj-a': [
            k8sComponent('a-svc', 'deployment/service'),
            k8sComponent('a-worker', 'deployment/service'),
          ],
          'proj-b': [k8sComponent('b-svc', 'deployment/service')],
        },
        workloadsByProject: {
          'proj-a': [
            k8sWorkload('a-svc', {
              dependencies: {
                endpoints: [
                  { name: 'api', component: 'b-svc', project: 'proj-b' },
                ],
              },
            }),
            k8sWorkload('a-worker', {
              dependencies: {
                endpoints: [
                  { name: 'events', component: 'b-svc', project: 'proj-b' },
                ],
              },
            }),
          ],
          'proj-b': [],
        },
      });

      const service = createService();
      const org = await service.fetchNamespaceInfo(
        { namespaceName: 'test-ns' },
        'token',
      );

      const projA = org!.projects.find(p => p.id === 'proj-a');
      expect(projA!.connections).toHaveLength(1);
    });

    it('returns an empty organization when the namespace has no projects', async () => {
      wireNamespace({
        projects: [],
        componentsByProject: {},
        workloadsByProject: {},
      });

      const service = createService();
      const org = await service.fetchNamespaceInfo(
        { namespaceName: 'empty-ns' },
        'token',
      );

      expect(org).toBeDefined();
      expect(org!.projects).toEqual([]);
    });

    it('returns undefined when listing projects fails', async () => {
      mockGET.mockResolvedValueOnce({
        data: undefined,
        error: { message: 'fail' },
        response: {
          ok: false,
          status: 500,
          statusText: 'Internal Server Error',
        },
      });

      const service = createService();
      const org = await service.fetchNamespaceInfo(
        { namespaceName: 'test-ns' },
        'token',
      );

      expect(org).toBeUndefined();
    });

    it('returns undefined when a project fails to build (no partial namespace)', async () => {
      // proj-a builds fine; proj-b's component fetch fails, so
      // fetchProjectInfo('proj-b') resolves undefined. The namespace must fail
      // rather than return a partial diagram missing proj-b (and its links).
      mockGET.mockImplementation((path: string, req: any) => {
        if (path.endsWith('/projects')) {
          return Promise.resolve(
            createOkResponse({
              items: [
                { metadata: { name: 'proj-a' } },
                { metadata: { name: 'proj-b' } },
              ],
              pagination: {},
            }),
          );
        }
        const project = req?.params?.query?.project;
        if (path.endsWith('/components')) {
          if (project === 'proj-b') {
            return Promise.resolve({
              data: undefined,
              error: { message: 'fail' },
              response: {
                ok: false,
                status: 500,
                statusText: 'Internal Server Error',
              },
            });
          }
          return Promise.resolve(
            createOkResponse({
              items: [k8sComponent('a-svc', 'deployment/service')],
              pagination: {},
            }),
          );
        }
        return Promise.resolve(createOkResponse({ items: [], pagination: {} }));
      });

      const service = createService();
      const org = await service.fetchNamespaceInfo(
        { namespaceName: 'test-ns' },
        'token',
      );

      expect(org).toBeUndefined();
    });
  });
});
