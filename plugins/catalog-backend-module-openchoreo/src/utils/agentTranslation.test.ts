import { makeValidator } from '@backstage/catalog-model';
import {
  agentDependsOnRefs,
  translateClusterAgentTypeToEntity,
  translateNewAgentToEntity,
  translateNewAgentTypeToEntity,
  translateNewClusterAgentTypeToEntity,
} from './entityTranslation';
import { resolveAgentOwner } from './helpers';

const ctx = {
  providerName: 'openchoreo-provider',
  defaultOwner: 'group:default/openchoreo',
} as any;

/** An Agent as the API returns it, shaped like the support-desk sample. */
function supportTriage(overrides: Record<string, unknown> = {}) {
  return {
    apiVersion: 'openchoreo.dev/v1alpha1',
    kind: 'Agent',
    metadata: {
      name: 'support-triage',
      namespace: 'default',
      uid: 'agent-uid-1',
      creationTimestamp: '2026-12-05T07:11:42Z',
    },
    spec: {
      owner: { projectName: 'support-desk' },
      agentType: { kind: 'AgentType', name: 'support-desk-agent' },
      autoDeploy: true,
      systemPrompt: { valueFrom: { workloadFile: 'prompt.md' } },
      models: {
        resources: [
          { ref: 'openrouter', envBindings: { apiKey: 'OPENROUTER_API_KEY' } },
        ],
      },
      tools: {
        mcp: [
          {
            component: {
              project: 'support-desk',
              name: 'gitea-mcp',
              endpoint: 'mcp',
            },
            envBindings: { address: 'GITEA_MCP_URL' },
            tools: ['list_issues', 'issue_read'],
          },
        ],
        a2a: [
          {
            agent: {
              project: 'support-desk',
              name: 'billing-agent',
              endpoint: 'a2a',
            },
            envBindings: { address: 'BILLING_AGENT_URL' },
          },
        ],
      },
      workflow: {
        kind: 'ClusterWorkflow',
        name: 'dockerfile-builder',
        parameters: {
          repository: {
            url: 'https://github.com/acme/support-desk',
            revision: { branch: 'main' },
            appPath: '/agents/support-triage',
          },
        },
      },
      workspace: {
        volumes: [
          {
            name: 'triage-rubric',
            type: 'skill',
            parameters: { image: 'registry/skills/triage-rubric:v1' },
          },
        ],
      },
      ...overrides,
    },
    status: {
      conditions: [{ type: 'Ready', status: 'True', reason: 'Ready' }],
    },
  } as any;
}

describe('translateNewAgentToEntity', () => {
  it('maps an Agent to an Agent entity in its project', () => {
    const entity = translateNewAgentToEntity(supportTriage(), 'default', ctx);

    expect(entity.apiVersion).toBe('backstage.io/v1alpha1');
    expect(entity.kind).toBe('Agent');
    expect(entity.metadata).toMatchObject({
      name: 'support-triage',
      namespace: 'default',
      title: 'support-triage',
      description: 'support-triage agent',
      tags: ['openchoreo', 'agent', 'support-desk-agent'],
    });
    expect(entity.metadata.annotations).toMatchObject({
      'backstage.io/managed-by-location': 'provider:openchoreo-provider',
      'backstage.io/managed-by-origin-location': 'provider:openchoreo-provider',
      'openchoreo.io/namespace': 'default',
      'openchoreo.io/project': 'support-desk',
      'openchoreo.io/agent': 'support-triage',
      'openchoreo.io/agent-uid': 'agent-uid-1',
      'openchoreo.io/agent-type': 'support-desk-agent',
      'openchoreo.io/agent-type-kind': 'AgentType',
      'openchoreo.io/created-at': '2026-12-05T07:11:42Z',
      'openchoreo.io/status': 'Ready',
    });
    expect(entity.metadata.labels).toEqual({ 'openchoreo.io/managed': 'true' });
    expect(entity.spec).toEqual({
      type: 'support-desk-agent',
      owner: 'group:default/openchoreo',
      system: 'support-desk',
      dependsOn: [
        'component:default/gitea-mcp',
        'agent:default/billing-agent',
        'resource:default/openrouter',
      ],
    });
  });

  it('sets the source location and branch from the build workflow', () => {
    const entity = translateNewAgentToEntity(supportTriage(), 'default', ctx);

    expect(entity.metadata.annotations).toMatchObject({
      'backstage.io/source-location':
        'url:https://github.com/acme/support-desk/tree/main/agents/support-triage/',
      'openchoreo.io/branch': 'main',
    });
  });

  it('leaves the source out for an agent that is not built', () => {
    const entity = translateNewAgentToEntity(
      supportTriage({ workflow: undefined }),
      'default',
      ctx,
    );

    expect(
      entity.metadata.annotations?.['backstage.io/source-location'],
    ).toBeUndefined();
    expect(
      entity.metadata.annotations?.['openchoreo.io/branch'],
    ).toBeUndefined();
  });

  it('records a ClusterAgentType, a display name and an owner', () => {
    const agent = supportTriage({
      agentType: { kind: 'ClusterAgentType', name: 'langgraph' },
    });
    agent.metadata.annotations = {
      'openchoreo.dev/display-name': 'Support Triage',
      'openchoreo.dev/description': 'Triages support issues',
    };
    agent.status = { conditions: [] };

    const entity = translateNewAgentToEntity(
      agent,
      'default',
      ctx,
      'group:default/support',
    );

    expect(entity.metadata.title).toBe('Support Triage');
    expect(entity.metadata.description).toBe('Triages support issues');
    expect(entity.metadata.annotations).toMatchObject({
      'openchoreo.io/agent-type': 'langgraph',
      'openchoreo.io/agent-type-kind': 'ClusterAgentType',
      'openchoreo.io/status': 'Not Ready',
    });
    expect(entity.spec.owner).toBe('group:default/support');
  });

  it('omits dependsOn for an agent that calls nothing', () => {
    const entity = translateNewAgentToEntity(
      supportTriage({ models: undefined, tools: undefined }),
      'default',
      ctx,
    );

    expect(entity.spec).not.toHaveProperty('dependsOn');
  });

  it('produces a valid entity name and tags', () => {
    const { isValidEntityName, isValidTag } = makeValidator();
    const entity = translateNewAgentToEntity(supportTriage(), 'default', ctx);

    expect(isValidEntityName(entity.metadata.name)).toBe(true);
    for (const tag of entity.metadata.tags ?? []) {
      expect(isValidTag(tag)).toBe(true);
    }
  });
});

describe('agentDependsOnRefs', () => {
  it('names each target once, in the order the Agent declares them', () => {
    const refs = agentDependsOnRefs(
      {
        owner: { projectName: 'support-desk' },
        agentType: { kind: 'AgentType', name: 'support-desk-agent' },
        models: {
          endpoints: [{ ref: 'llm-proxy', visibility: 'project' }],
          resources: [{ ref: 'openrouter' }, { ref: 'openrouter' }],
        },
        tools: {
          mcp: [
            {
              component: { name: 'gitea-mcp', endpoint: 'mcp' },
              envBindings: {},
            },
            {
              component: { name: 'gitea-mcp', endpoint: 'admin' },
              envBindings: {},
            },
            {
              endpoint: { name: 'mcp-gateway', visibility: 'namespace' },
              envBindings: {},
            },
          ],
          a2a: [
            {
              agent: { name: 'billing-agent', endpoint: 'a2a' },
              envBindings: {},
            },
            {
              endpoint: { name: 'llm-proxy', visibility: 'project' },
              envBindings: {},
            },
          ],
        },
      } as any,
      'default',
    );

    expect(refs).toEqual([
      'component:default/gitea-mcp',
      'endpoint:default/mcp-gateway',
      'agent:default/billing-agent',
      'endpoint:default/llm-proxy',
      'resource:default/openrouter',
    ]);
  });

  it('is empty without a spec', () => {
    expect(agentDependsOnRefs(undefined, 'default')).toEqual([]);
  });
});

describe('resolveAgentOwner', () => {
  const project = {
    metadata: {
      name: 'support-desk',
      annotations: { 'backstage.io/owner': 'group:default/desk' },
    },
  } as any;

  it("prefers the agent's own owner annotation", () => {
    const agent = supportTriage();
    agent.metadata.annotations = { 'backstage.io/owner': 'user:default/ana' };
    expect(resolveAgentOwner(agent, project, 'group:default/x')).toBe(
      'user:default/ana',
    );
  });

  it("falls back to the project's owner, then the default", () => {
    expect(resolveAgentOwner(supportTriage(), project, 'group:default/x')).toBe(
      'group:default/desk',
    );
    expect(
      resolveAgentOwner(supportTriage(), undefined, 'group:default/x'),
    ).toBe('group:default/x');
  });
});

describe('agent type translation', () => {
  it('maps a namespaced type with its workload type and resource ids', () => {
    const entity = translateNewAgentTypeToEntity(
      {
        metadata: { name: 'support-desk-agent', namespace: 'default' },
        spec: {
          workloadType: 'deployment',
          resources: [
            { id: 'deployment', targetPlane: 'dataplane', template: {} },
            { id: 'service', targetPlane: 'dataplane', template: {} },
          ],
        },
      } as any,
      'default',
      ctx,
    );

    expect(entity.kind).toBe('AgentType');
    expect(entity.metadata).toMatchObject({
      name: 'support-desk-agent',
      namespace: 'default',
      description: 'support-desk-agent agent type',
    });
    expect(entity.metadata.annotations).toMatchObject({
      'openchoreo.io/namespace': 'default',
    });
    expect(entity.spec).toEqual({
      domain: 'default/default',
      workloadType: 'deployment',
      resources: ['deployment', 'service'],
    });
  });

  it('places cluster types in the openchoreo-cluster namespace', () => {
    const entity = translateNewClusterAgentTypeToEntity(
      {
        metadata: { name: 'langgraph' },
        spec: { workloadType: 'agent-sandbox', resources: [] },
      } as any,
      ctx,
    );

    expect(entity.kind).toBe('ClusterAgentType');
    expect(entity.metadata.namespace).toBe('openchoreo-cluster');
    expect(
      entity.metadata.annotations?.['openchoreo.io/namespace'],
    ).toBeUndefined();
    expect(entity.spec).toEqual({ workloadType: 'agent-sandbox' });
  });

  it('keeps an empty spec for a cluster type without a workload type', () => {
    const entity = translateClusterAgentTypeToEntity(
      { name: 'bare' },
      { locationKey: 'openchoreo-provider' },
    );
    expect(entity.spec).toEqual({});
  });
});
