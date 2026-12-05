import { isDeepStrictEqual } from 'node:util';
import { InputError } from '@backstage/errors';
import type { OpenChoreoComponents } from '@openchoreo/openchoreo-client-node';

type AgentReleaseBindingSpec = NonNullable<
  OpenChoreoComponents['schemas']['AgentReleaseBinding']['spec']
>;

/**
 * The overrides an AgentReleaseBinding sets in its environment: values for
 * the AgentType's environmentConfigs, for those of each trait instance, and
 * the env vars and files that override the release's workload.
 */
export type AgentBindingOverrides = Pick<
  AgentReleaseBindingSpec,
  | 'agentTypeEnvironmentConfigs'
  | 'traitEnvironmentConfigs'
  | 'workloadOverrides'
>;

const OVERRIDE_FIELDS = [
  'agentTypeEnvironmentConfigs',
  'traitEnvironmentConfigs',
  'workloadOverrides',
] as const;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Whether a request body sets any of the overrides. */
export function hasAgentOverrides(body: Record<string, unknown>): boolean {
  return OVERRIDE_FIELDS.some(field => body[field] !== undefined);
}

/**
 * The overrides of an agent binding in a request: the three fields of
 * `value`, each an object when set. Undefined when `value` is.
 */
export function agentOverridesFrom(
  value: unknown,
  name: string,
): AgentBindingOverrides | undefined {
  if (value === undefined) return undefined;
  if (!isObject(value)) {
    throw new InputError(`${name} must be an object`);
  }
  const overrides: Record<string, unknown> = {};
  for (const field of OVERRIDE_FIELDS) {
    const fieldValue = value[field];
    if (fieldValue === undefined || fieldValue === null) continue;
    if (!isObject(fieldValue)) {
      throw new InputError(`${field} must be an object`);
    }
    overrides[field] = fieldValue;
  }
  return overrides as AgentBindingOverrides;
}

function isEmpty(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (Array.isArray(value)) return value.length === 0;
  return isObject(value) && Object.keys(value).length === 0;
}

/** Keeps the entries of an object that are not empty; undefined when none are. */
function withoutEmpty(
  value: Record<string, unknown>,
): Record<string, unknown> | undefined {
  const kept = Object.fromEntries(
    Object.entries(value).filter(([, v]) => !isEmpty(v)),
  );
  return Object.keys(kept).length > 0 ? kept : undefined;
}

/**
 * The overrides with the empty ones left out, as a binding should store
 * them: an empty override is no override, so a binding whose overrides are
 * all cleared ends up with none of the fields. Values inside the
 * environment configs are kept as they are, an empty list among them, as
 * the schema may give that a meaning of its own.
 */
export function normalizeAgentOverrides(
  overrides: AgentBindingOverrides | undefined,
): AgentBindingOverrides {
  const result: AgentBindingOverrides = {};
  if (!overrides) return result;

  const { agentTypeEnvironmentConfigs, traitEnvironmentConfigs } = overrides;
  if (!isEmpty(agentTypeEnvironmentConfigs)) {
    result.agentTypeEnvironmentConfigs = agentTypeEnvironmentConfigs;
  }
  if (isObject(traitEnvironmentConfigs)) {
    const traits = withoutEmpty(traitEnvironmentConfigs);
    if (traits) result.traitEnvironmentConfigs = traits;
  }

  const workload = overrides.workloadOverrides;
  if (isObject(workload)) {
    const { container, ...rest } = workload;
    const kept = withoutEmpty({
      ...rest,
      container: isObject(container) ? withoutEmpty(container) : container,
    });
    if (kept) result.workloadOverrides = kept;
  }
  return result;
}

/** Whether two sets of overrides set the same values. */
export function sameAgentOverrides(
  a: AgentBindingOverrides | undefined,
  b: AgentBindingOverrides | undefined,
): boolean {
  return isDeepStrictEqual(
    normalizeAgentOverrides(a),
    normalizeAgentOverrides(b),
  );
}

/**
 * The spec of a binding with its overrides replaced. A field the overrides
 * leave empty is cleared.
 */
export function withAgentOverrides<T extends AgentBindingOverrides>(
  spec: T,
  overrides: AgentBindingOverrides,
): T {
  const {
    agentTypeEnvironmentConfigs: _type,
    traitEnvironmentConfigs: _traits,
    workloadOverrides: _workload,
    ...rest
  } = spec;
  return { ...rest, ...normalizeAgentOverrides(overrides) } as T;
}
