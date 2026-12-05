import type { AgentReleaseResource } from '@openchoreo/backstage-plugin-common';
import {
  buildAgentReleaseSchema,
  resolveSchemaRefs,
} from './agentReleaseSchema';

const REPLICAS = { type: 'integer', default: 1, minimum: 0 };

function release(spec: Record<string, unknown>): AgentReleaseResource {
  return {
    metadata: { name: 'billing-agent-76bf665467', namespace: 'default' },
    spec: {
      owner: { projectName: 'support-desk', agentName: 'billing-agent' },
      agentType: {
        kind: 'AgentType',
        name: 'support-desk-agent',
        spec: { workloadType: 'deployment', resources: [] },
      },
      workload: { container: { image: 'billing-agent:latest' } },
      ...spec,
    },
  } as unknown as AgentReleaseResource;
}

function traitSpec(environmentConfigs?: Record<string, unknown>) {
  return {
    ...(environmentConfigs
      ? { environmentConfigs: { openAPIV3Schema: environmentConfigs } }
      : {}),
    creates: [],
  };
}

describe('buildAgentReleaseSchema', () => {
  it("takes the AgentType's environmentConfigs from the release", () => {
    const schema = buildAgentReleaseSchema(
      release({
        agentType: {
          kind: 'AgentType',
          name: 'support-desk-agent',
          spec: {
            workloadType: 'deployment',
            resources: [],
            environmentConfigs: {
              openAPIV3Schema: {
                type: 'object',
                properties: { replicas: REPLICAS },
              },
            },
          },
        },
      }),
    );

    expect(schema).toEqual({
      type: 'object',
      properties: {
        agentTypeEnvironmentConfigs: {
          type: 'object',
          properties: { replicas: REPLICAS },
        },
      },
    });
  });

  it('keys the trait schemas by the instances the developer attached', () => {
    const storage = {
      type: 'object',
      required: ['size'],
      properties: { size: { type: 'string' } },
    };
    const schema = buildAgentReleaseSchema(
      release({
        traits: [
          // An embedded trait of the type: no instance of the agent's own.
          { kind: 'Trait', name: 'observability', spec: traitSpec(storage) },
          { kind: 'Trait', name: 'storage', spec: traitSpec(storage) },
          // Same name as a ClusterTrait the agent does not use.
          {
            kind: 'ClusterTrait',
            name: 'storage',
            spec: traitSpec({ type: 'object', properties: {} }),
          },
          { kind: 'Trait', name: 'labels', spec: traitSpec() },
        ],
        agentProfile: {
          traits: [
            { kind: 'Trait', name: 'storage', instanceName: 'cache' },
            { name: 'storage', instanceName: 'scratch' },
            { kind: 'Trait', name: 'labels', instanceName: 'team' },
          ],
        },
      }),
    );

    expect(schema.properties.agentTypeEnvironmentConfigs).toBeUndefined();
    expect(schema.properties.traitEnvironmentConfigs).toEqual({
      type: 'object',
      properties: { cache: storage, scratch: storage },
    });
  });

  it('leaves both sections out when the release has nothing to override', () => {
    expect(buildAgentReleaseSchema(release({}))).toEqual({
      type: 'object',
      properties: {},
    });
  });

  it('inlines $refs to $defs, as the API does for a Component', () => {
    const schema = buildAgentReleaseSchema(
      release({
        agentType: {
          kind: 'AgentType',
          name: 'support-desk-agent',
          spec: {
            workloadType: 'deployment',
            resources: [],
            environmentConfigs: {
              openAPIV3Schema: {
                type: 'object',
                $defs: {
                  Quantity: { type: 'string', pattern: '^[0-9]+(Mi|Gi)$' },
                  Resources: {
                    type: 'object',
                    properties: {
                      memory: { $ref: '#/$defs/Quantity', default: '512Mi' },
                    },
                  },
                },
                properties: { resources: { $ref: '#/$defs/Resources' } },
              },
            },
          },
        },
      }),
    );

    expect(schema.properties.agentTypeEnvironmentConfigs).toEqual({
      type: 'object',
      properties: {
        resources: {
          type: 'object',
          properties: {
            memory: {
              type: 'string',
              pattern: '^[0-9]+(Mi|Gi)$',
              default: '512Mi',
            },
          },
        },
      },
    });
  });

  it('keeps a schema whose $refs cannot be resolved, and says why', () => {
    const circular = {
      type: 'object',
      $defs: {
        Node: {
          type: 'object',
          properties: { next: { $ref: '#/$defs/Node' } },
        },
      },
      properties: { head: { $ref: '#/$defs/Node' } },
    };
    const onUnresolved = jest.fn();

    const schema = buildAgentReleaseSchema(
      release({
        agentType: {
          kind: 'AgentType',
          name: 'support-desk-agent',
          spec: {
            workloadType: 'deployment',
            resources: [],
            environmentConfigs: { openAPIV3Schema: circular },
          },
        },
      }),
      onUnresolved,
    );

    expect(schema.properties.agentTypeEnvironmentConfigs).toEqual(circular);
    expect(onUnresolved).toHaveBeenCalledWith(
      expect.stringContaining('circular $ref: Node → Node'),
    );
  });
});

describe('resolveSchemaRefs', () => {
  it('resolves refs under items, allOf and additionalProperties, without changing its input', () => {
    const input = {
      type: 'object',
      $defs: { Name: { type: 'string', minLength: 1 } },
      properties: {
        names: { type: 'array', items: { $ref: '#/$defs/Name' } },
        either: { allOf: [{ $ref: '#/$defs/Name' }] },
        labels: {
          type: 'object',
          additionalProperties: { $ref: '#/$defs/Name' },
        },
      },
    };
    const before = JSON.parse(JSON.stringify(input));

    expect(resolveSchemaRefs(input)).toEqual({
      type: 'object',
      properties: {
        names: { type: 'array', items: { type: 'string', minLength: 1 } },
        either: { allOf: [{ type: 'string', minLength: 1 }] },
        labels: {
          type: 'object',
          additionalProperties: { type: 'string', minLength: 1 },
        },
      },
    });
    expect(input).toEqual(before);
  });

  it('rejects a ref outside $defs and one to a missing definition', () => {
    expect(() =>
      resolveSchemaRefs({ properties: { a: { $ref: '#/definitions/A' } } }),
    ).toThrow('expected #/$defs/Name');
    expect(() =>
      resolveSchemaRefs({
        $defs: {},
        properties: { a: { $ref: '#/$defs/A' } },
      }),
    ).toThrow('is not in $defs');
  });
});
