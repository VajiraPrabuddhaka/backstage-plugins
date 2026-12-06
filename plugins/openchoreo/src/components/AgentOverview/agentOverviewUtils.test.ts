import {
  agentBuildSource,
  buildAgentWiring,
  orderAgentEnvironments,
  readinessOf,
  systemPromptSource,
} from './agentOverviewUtils';
import { agentFixture, bindingFixture, releaseFixture } from './testFixtures';

describe('buildAgentWiring', () => {
  it('pairs each target of the release with how the binding resolved it', () => {
    const wiring = buildAgentWiring(releaseFixture(), bindingFixture());

    expect(wiring.models).toEqual([
      {
        key: 'resource:openrouter',
        name: 'openrouter',
        entityRef: {
          kind: 'resource',
          namespace: 'default',
          name: 'openrouter',
        },
        detail: 'llm-model',
        envVars: ['OPENROUTER_API_KEY', 'OPENROUTER_MODEL'],
        state: 'resolved',
        reason: undefined,
      },
    ]);
    expect(wiring.mcp).toEqual([
      expect.objectContaining({
        name: 'gitea-mcp',
        entityRef: {
          kind: 'component',
          namespace: 'default',
          name: 'gitea-mcp',
        },
        detail: 'mcp',
        tools: [
          'list_issues',
          'issue_read',
          'issue_write',
          'search_issues',
          'label_read',
        ],
        envVars: ['GITEA_MCP_URL'],
        state: 'resolved',
        url: 'http://gitea-mcp.dp-dev.svc.cluster.local:8080/mcp',
      }),
    ]);
    expect(wiring.a2a).toEqual([
      expect.objectContaining({
        name: 'billing-agent',
        entityRef: {
          kind: 'agent',
          namespace: 'default',
          name: 'billing-agent',
        },
        detail: 'a2a',
        state: 'resolved',
        url: 'http://billing-agent.dp-dev.svc.cluster.local:8002',
      }),
    ]);
  });

  it('reports the reason of a pending connection and model', () => {
    const wiring = buildAgentWiring(
      releaseFixture(),
      bindingFixture({
        resolvedConnections: [],
        resourceDependencyTargets: [],
        pendingConnections: [
          {
            namespace: 'default',
            project: 'support-desk',
            agent: 'billing-agent',
            endpoint: 'a2a',
            reason: 'billing-agent is not deployed in development',
          },
        ],
        pendingResourceDependencies: [
          {
            namespace: 'default',
            project: 'support-desk',
            resourceName: 'openrouter',
            reason: 'no ResourceReleaseBinding in development',
          },
        ],
      }),
    );

    expect(wiring.a2a[0]).toMatchObject({
      state: 'pending',
      reason: 'billing-agent is not deployed in development',
    });
    expect(wiring.models[0]).toMatchObject({
      state: 'pending',
      reason: 'no ResourceReleaseBinding in development',
    });
    // Nothing is reported about the MCP server yet.
    expect(wiring.mcp[0]).toMatchObject({ state: 'unresolved' });
    expect(wiring.mcp[0].url).toBeUndefined();
  });

  it('links a model endpoint that names an agent to the agent', () => {
    const wiring = buildAgentWiring(
      releaseFixture({
        models: {
          endpoints: [
            {
              agent: 'billing-agent',
              name: 'a2a',
              visibility: 'project',
              envBindings: { address: 'BILLING_AGENT_URL' },
            },
          ],
        },
      }),
      bindingFixture(),
    );

    expect(wiring.models).toEqual([
      expect.objectContaining({
        name: 'billing-agent',
        entityRef: {
          kind: 'agent',
          namespace: 'default',
          name: 'billing-agent',
        },
        detail: 'a2a',
        envVars: ['BILLING_AGENT_URL'],
        state: 'resolved',
        url: 'http://billing-agent.dp-dev.svc.cluster.local:8002',
      }),
    ]);
  });

  it('does not match a connection to another release line or project', () => {
    const wiring = buildAgentWiring(
      releaseFixture({
        tools: {
          mcp: [
            {
              component: {
                name: 'gitea-mcp',
                endpoint: 'mcp',
                releaseLine: 'next',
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
      bindingFixture(),
    );

    expect(wiring.mcp[0]).toMatchObject({
      detail: 'mcp @ next',
      state: 'unresolved',
    });
    expect(wiring.a2a[0].state).toBe('unresolved');
  });

  it('lists Endpoint targets as not resolved yet, and an MCP server without an allowlist', () => {
    const wiring = buildAgentWiring(
      releaseFixture({
        tools: {
          mcp: [
            {
              endpoint: { name: 'mcp-gateway', visibility: 'namespace' },
              envBindings: { address: 'MCP_URL' },
            },
          ],
        },
      }),
      bindingFixture(),
    );

    expect(wiring.mcp).toEqual([
      expect.objectContaining({
        name: 'mcp-gateway',
        entityRef: {
          kind: 'endpoint',
          namespace: 'default',
          name: 'mcp-gateway',
        },
        detail: 'Endpoint, namespace',
        tools: undefined,
        envVars: ['MCP_URL'],
        state: 'unresolved',
        reason: 'An Endpoint target is not resolved yet',
      }),
    ]);
    expect(wiring.a2a).toEqual([]);
  });

  it('is empty without a release', () => {
    expect(buildAgentWiring(undefined, bindingFixture())).toEqual({
      models: [],
      mcp: [],
      a2a: [],
    });
  });
});

describe('orderAgentEnvironments', () => {
  it('follows the pipeline, then lists bindings to other environments by name', () => {
    const ordered = orderAgentEnvironments(
      [
        bindingFixture({}, 'sandbox'),
        bindingFixture({}, 'production'),
        bindingFixture({}, 'development'),
        bindingFixture({}, 'qa'),
      ],
      [
        { name: 'development', displayName: 'Development' },
        { name: 'staging', displayName: 'Staging' },
        { name: 'production' },
      ],
    );

    expect(ordered.map(e => [e.name, e.displayName])).toEqual([
      ['development', 'Development'],
      ['production', 'production'],
      ['qa', 'qa'],
      ['sandbox', 'sandbox'],
    ]);
  });
});

describe('agent summary helpers', () => {
  it('reads readiness from the Ready condition', () => {
    expect(readinessOf(agentFixture()).state).toBe('ready');
    expect(
      readinessOf(
        agentFixture(
          {},
          {
            conditions: [
              {
                type: 'Ready',
                status: 'False',
                reason: 'ReleasePending',
                message: 'waiting for a build',
                lastTransitionTime: '2026-12-05T07:21:43Z',
              },
            ],
          },
        ),
      ),
    ).toEqual({
      state: 'not-ready',
      reason: 'ReleasePending',
      message: 'waiting for a build',
    });
    expect(readinessOf(undefined).state).toBe('unknown');
  });

  it('reads the build workflow and repository', () => {
    expect(agentBuildSource(agentFixture())).toEqual({
      workflowKind: 'ClusterWorkflow',
      workflowName: 'dockerfile-builder',
      repositoryUrl: 'https://github.com/acme/support-desk',
      branch: 'main',
      appPath: '/agents/support-triage',
    });
    expect(
      agentBuildSource(agentFixture({ workflow: undefined })),
    ).toBeUndefined();
  });

  it('says where the system prompt comes from', () => {
    expect(systemPromptSource(agentFixture())).toBe('Workload file prompt.md');
    expect(
      systemPromptSource(agentFixture({ systemPrompt: { value: 'Hi' } })),
    ).toBe('Inline');
    expect(
      systemPromptSource(agentFixture({ systemPrompt: undefined })),
    ).toBeUndefined();
  });
});
