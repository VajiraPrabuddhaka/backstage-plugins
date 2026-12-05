import type { AgentReleaseResource } from '@openchoreo/backstage-plugin-common';

/** A JSON schema, or a part of one, as JSON. */
export type JsonSchemaObject = Record<string, unknown>;

/**
 * The schemas of an agent's per-environment overrides, shaped like the
 * Component schema the API returns: `agentTypeEnvironmentConfigs` for the
 * AgentType's environmentConfigs, and under `traitEnvironmentConfigs` one
 * schema per trait instance that the developer attached, keyed by instance
 * name. A section is left out when there is nothing to override in it.
 */
export interface AgentReleaseSchema {
  type: 'object';
  properties: {
    agentTypeEnvironmentConfigs?: JsonSchemaObject;
    traitEnvironmentConfigs?: {
      type: 'object';
      properties: Record<string, JsonSchemaObject>;
    };
  };
}

const MAX_REF_DEPTH = 64;

/** The keywords that hold a schema, or a list of schemas, besides properties. */
const SCHEMA_KEYWORDS = [
  'items',
  'additionalProperties',
  'not',
  'if',
  'then',
  'else',
  'allOf',
  'oneOf',
  'anyOf',
];

function isObject(value: unknown): value is JsonSchemaObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function copyOf<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

function resolveRef(
  node: JsonSchemaObject,
  defs: JsonSchemaObject | undefined,
  visiting: string[],
  depth: number,
): JsonSchemaObject {
  const ref = node.$ref;
  if (typeof ref !== 'string') {
    throw new Error('$ref must be a string');
  }
  const match = /^#\/\$defs\/([^/]+)$/.exec(ref);
  if (!match) {
    throw new Error(`unsupported $ref "${ref}": expected #/$defs/Name`);
  }
  const name = match[1];
  if (visiting.includes(name)) {
    throw new Error(`circular $ref: ${[...visiting, name].join(' → ')}`);
  }
  const definition = defs?.[name];
  if (!isObject(definition)) {
    throw new Error(`$ref "${ref}" is not in $defs`);
  }

  const resolved = resolveNode(
    copyOf(definition),
    defs,
    [...visiting, name],
    depth + 1,
  ) as JsonSchemaObject;
  // A $ref may have siblings, which win over the definition's own keys.
  const { $ref: _ref, ...siblings } = node;
  if (Object.keys(siblings).length === 0) return resolved;
  return resolveNode(
    { ...resolved, ...siblings },
    defs,
    visiting,
    depth + 1,
  ) as JsonSchemaObject;
}

function resolveNode(
  node: unknown,
  defs: JsonSchemaObject | undefined,
  visiting: string[],
  depth: number,
): unknown {
  if (depth > MAX_REF_DEPTH) {
    throw new Error(
      `$ref resolution exceeded the maximum depth of ${MAX_REF_DEPTH}`,
    );
  }
  if (Array.isArray(node)) {
    return node.map(item => resolveNode(item, defs, visiting, depth + 1));
  }
  if (!isObject(node)) return node;
  if ('$ref' in node) return resolveRef(node, defs, visiting, depth);

  for (const keyword of SCHEMA_KEYWORDS) {
    if (keyword in node) {
      node[keyword] = resolveNode(node[keyword], defs, visiting, depth + 1);
    }
  }
  for (const keyword of ['properties', 'patternProperties']) {
    const properties = node[keyword];
    if (isObject(properties)) {
      for (const [key, value] of Object.entries(properties)) {
        properties[key] = resolveNode(value, defs, visiting, depth + 1);
      }
    }
  }
  return node;
}

/**
 * Inlines the `$ref`s of a schema to its `$defs`, and drops `$defs`, as the
 * API does for the schemas of a Component. The forms then read every field,
 * default and required list without following references. Only local
 * references to `#/$defs/Name` are supported; others, and circular ones,
 * throw.
 */
export function resolveSchemaRefs(schema: JsonSchemaObject): JsonSchemaObject {
  const copy = copyOf(schema);
  const defs = isObject(copy.$defs) ? copy.$defs : undefined;
  const resolved = resolveNode(copy, defs, [], 0) as JsonSchemaObject;
  delete resolved.$defs;
  return resolved;
}

function openAPIV3SchemaOf(spec: unknown): JsonSchemaObject | undefined {
  if (!isObject(spec) || !isObject(spec.environmentConfigs)) return undefined;
  const schema = spec.environmentConfigs.openAPIV3Schema;
  return isObject(schema) ? schema : undefined;
}

/**
 * Builds the schemas of an agent's per-environment overrides from the specs
 * its release froze: the AgentType's environmentConfigs, and those of each
 * trait instance that the developer attached. An embedded trait reads the
 * type's own environmentConfigs, so it has none of its own. A schema whose
 * references cannot be resolved is returned as it is, after `onUnresolved`
 * is told why.
 */
export function buildAgentReleaseSchema(
  release: AgentReleaseResource,
  onUnresolved: (message: string) => void = () => {},
): AgentReleaseSchema {
  const resolve = (schema: JsonSchemaObject, owner: string) => {
    try {
      return resolveSchemaRefs(schema);
    } catch (error) {
      onUnresolved(
        `Cannot resolve the $refs in the environmentConfigs of ${owner} in ${
          release.metadata.name
        }: ${error instanceof Error ? error.message : String(error)}`,
      );
      return schema;
    }
  };

  const spec = release.spec;
  const properties: AgentReleaseSchema['properties'] = {};

  const typeSchema = openAPIV3SchemaOf(spec?.agentType?.spec);
  if (typeSchema) {
    properties.agentTypeEnvironmentConfigs = resolve(
      typeSchema,
      `${spec?.agentType?.kind} ${spec?.agentType?.name}`,
    );
  }

  const traitSchemas: Record<string, JsonSchemaObject> = {};
  for (const instance of spec?.agentProfile?.traits ?? []) {
    const kind = instance.kind ?? 'Trait';
    const trait = (spec?.traits ?? []).find(
      t => (t.kind ?? 'Trait') === kind && t.name === instance.name,
    );
    const schema = openAPIV3SchemaOf(trait?.spec);
    if (schema) {
      traitSchemas[instance.instanceName] = resolve(
        schema,
        `${kind} ${instance.name}`,
      );
    }
  }
  if (Object.keys(traitSchemas).length > 0) {
    properties.traitEnvironmentConfigs = {
      type: 'object',
      properties: traitSchemas,
    };
  }

  return { type: 'object', properties };
}
