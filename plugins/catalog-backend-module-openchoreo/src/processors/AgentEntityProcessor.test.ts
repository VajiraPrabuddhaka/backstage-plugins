import { processingResult } from '@backstage/plugin-catalog-node';
import {
  RELATION_DEPENDENCY_OF,
  RELATION_DEPENDS_ON,
  RELATION_HAS_PART,
  RELATION_OWNED_BY,
  RELATION_OWNER_OF,
  RELATION_PART_OF,
} from '@backstage/catalog-model';
import {
  RELATION_HAS_INSTANCE,
  RELATION_INSTANCE_OF,
} from '@openchoreo/backstage-plugin-common';
import { AgentEntityProcessor } from './AgentEntityProcessor';
import { AgentTypeEntityProcessor } from './AgentTypeEntityProcessor';
import { ClusterAgentTypeEntityProcessor } from './ClusterAgentTypeEntityProcessor';

const location = { type: 'url', target: 'http://example.com' };

function agentEntity(
  overrides: Record<string, unknown> = {},
  annotations: Record<string, string> = {
    'openchoreo.io/agent-type': 'support-desk-agent',
    'openchoreo.io/agent-type-kind': 'AgentType',
  },
) {
  return {
    apiVersion: 'backstage.io/v1alpha1',
    kind: 'Agent',
    metadata: { name: 'support-triage', namespace: 'default', annotations },
    spec: {
      type: 'support-desk-agent',
      owner: 'group:default/openchoreo',
      system: 'support-desk',
      dependsOn: [
        'component:default/gitea-mcp',
        'agent:default/billing-agent',
        'resource:default/openrouter',
      ],
      ...overrides,
    },
  } as any;
}

const self = { kind: 'agent', namespace: 'default', name: 'support-triage' };

function relationsOfType(emit: jest.Mock, type: string) {
  return emit.mock.calls
    .map(c => c[0])
    .filter(r => r.type === 'relation' && r.relation.type === type)
    .map(r => r.relation);
}

describe('AgentEntityProcessor', () => {
  const processor = new AgentEntityProcessor();

  it('validates only the Agent kind', async () => {
    expect(await processor.validateEntityKind(agentEntity())).toBe(true);
    expect(
      await processor.validateEntityKind({ kind: 'Component' } as any),
    ).toBe(false);
  });

  it('emits owner and project relations both ways', async () => {
    const emit = jest.fn();
    await processor.postProcessEntity(agentEntity(), location, emit);

    const group = { kind: 'group', namespace: 'default', name: 'openchoreo' };
    const system = {
      kind: 'system',
      namespace: 'default',
      name: 'support-desk',
    };
    expect(relationsOfType(emit, RELATION_OWNED_BY)).toEqual([
      { source: self, target: group, type: RELATION_OWNED_BY },
    ]);
    expect(relationsOfType(emit, RELATION_OWNER_OF)).toEqual([
      { source: group, target: self, type: RELATION_OWNER_OF },
    ]);
    expect(relationsOfType(emit, RELATION_PART_OF)).toEqual([
      { source: self, target: system, type: RELATION_PART_OF },
    ]);
    expect(relationsOfType(emit, RELATION_HAS_PART)).toEqual([
      { source: system, target: self, type: RELATION_HAS_PART },
    ]);
  });

  it('is an instance of its namespaced AgentType', async () => {
    const emit = jest.fn();
    await processor.postProcessEntity(agentEntity(), location, emit);

    const typeRef = {
      kind: 'agenttype',
      namespace: 'default',
      name: 'support-desk-agent',
    };
    expect(emit).toHaveBeenCalledWith(
      processingResult.relation({
        source: self,
        target: typeRef,
        type: RELATION_INSTANCE_OF,
      }),
    );
    expect(emit).toHaveBeenCalledWith(
      processingResult.relation({
        source: typeRef,
        target: self,
        type: RELATION_HAS_INSTANCE,
      }),
    );
  });

  it('is an instance of a ClusterAgentType in the cluster namespace', async () => {
    const emit = jest.fn();
    await processor.postProcessEntity(
      agentEntity(
        {},
        {
          'openchoreo.io/agent-type': 'langgraph',
          'openchoreo.io/agent-type-kind': 'ClusterAgentType',
        },
      ),
      location,
      emit,
    );

    expect(relationsOfType(emit, RELATION_INSTANCE_OF)).toEqual([
      {
        source: self,
        target: {
          kind: 'clusteragenttype',
          namespace: 'openchoreo-cluster',
          name: 'langgraph',
        },
        type: RELATION_INSTANCE_OF,
      },
    ]);
  });

  it('depends on each component, agent and resource it calls', async () => {
    const emit = jest.fn();
    await processor.postProcessEntity(agentEntity(), location, emit);

    expect(
      relationsOfType(emit, RELATION_DEPENDS_ON).map(r => r.target),
    ).toEqual([
      { kind: 'component', namespace: 'default', name: 'gitea-mcp' },
      { kind: 'agent', namespace: 'default', name: 'billing-agent' },
      { kind: 'resource', namespace: 'default', name: 'openrouter' },
    ]);
    expect(
      relationsOfType(emit, RELATION_DEPENDENCY_OF).map(r => r.source.name),
    ).toEqual(['gitea-mcp', 'billing-agent', 'openrouter']);
  });

  it('emits no type or dependency relations it has no data for', async () => {
    const emit = jest.fn();
    await processor.postProcessEntity(
      agentEntity({ dependsOn: undefined }, {}),
      location,
      emit,
    );

    expect(relationsOfType(emit, RELATION_INSTANCE_OF)).toHaveLength(0);
    expect(relationsOfType(emit, RELATION_DEPENDS_ON)).toHaveLength(0);
  });

  it('leaves other kinds alone', async () => {
    const emit = jest.fn();
    await processor.postProcessEntity(
      { kind: 'Component', metadata: { name: 'x' }, spec: {} } as any,
      location,
      emit,
    );
    expect(emit).not.toHaveBeenCalled();
  });
});

describe('AgentTypeEntityProcessor', () => {
  const processor = new AgentTypeEntityProcessor();
  const agentType = {
    apiVersion: 'backstage.io/v1alpha1',
    kind: 'AgentType',
    metadata: { name: 'support-desk-agent', namespace: 'default' },
    spec: { domain: 'default/default' },
  } as any;

  it('validates only the AgentType kind', async () => {
    expect(await processor.validateEntityKind(agentType)).toBe(true);
    expect(
      await processor.validateEntityKind({ kind: 'ClusterAgentType' } as any),
    ).toBe(false);
  });

  it('is part of its namespace domain', async () => {
    const emit = jest.fn();
    await processor.postProcessEntity(agentType, location, emit);

    const typeRef = {
      kind: 'agenttype',
      namespace: 'default',
      name: 'support-desk-agent',
    };
    const domain = { kind: 'domain', namespace: 'default', name: 'default' };
    expect(relationsOfType(emit, RELATION_PART_OF)).toEqual([
      { source: typeRef, target: domain, type: RELATION_PART_OF },
    ]);
    expect(relationsOfType(emit, RELATION_HAS_PART)).toEqual([
      { source: domain, target: typeRef, type: RELATION_HAS_PART },
    ]);
  });
});

describe('ClusterAgentTypeEntityProcessor', () => {
  it('validates only the ClusterAgentType kind', async () => {
    const processor = new ClusterAgentTypeEntityProcessor();
    expect(
      await processor.validateEntityKind({ kind: 'ClusterAgentType' } as any),
    ).toBe(true);
    expect(
      await processor.validateEntityKind({ kind: 'AgentType' } as any),
    ).toBe(false);
  });
});
