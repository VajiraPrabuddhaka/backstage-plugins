import type {
  AgentReleaseBindingResource,
  AgentReleaseResource,
  AgentResource,
} from '@openchoreo/backstage-plugin-common';
import { formatServiceURL } from '../EndpointEnvironments/endpointEnvironmentUtils';

type BindingStatus = NonNullable<AgentReleaseBindingResource['status']>;
type ResolvedConnection = NonNullable<
  BindingStatus['resolvedConnections']
>[number];
type PendingConnection = NonNullable<
  BindingStatus['pendingConnections']
>[number];

interface Condition {
  type: string;
  status: string;
  reason?: string;
  message?: string;
}

/** Whether a resource is ready, from its `Ready` condition. */
export interface Readiness {
  state: 'ready' | 'not-ready' | 'unknown';
  reason?: string;
  message?: string;
}

/**
 * Readiness of an Agent or an AgentReleaseBinding from its `Ready`
 * condition. A resource the controller has not reported on yet is `unknown`.
 */
export function readinessOf(resource?: {
  status?: { conditions?: Condition[] };
}): Readiness {
  const ready = resource?.status?.conditions?.find(c => c.type === 'Ready');
  if (!ready) return { state: 'unknown' };
  return {
    state: ready.status === 'True' ? 'ready' : 'not-ready',
    reason: ready.reason,
    message: ready.message,
  };
}

/** Where OpenChoreo builds an agent from, read from its workflow. */
export interface AgentBuildSource {
  workflowKind?: string;
  workflowName: string;
  repositoryUrl?: string;
  branch?: string;
  appPath?: string;
}

/**
 * The build workflow of an agent and the repository it builds from, or
 * undefined for an agent OpenChoreo does not build (its workload is inline).
 * The repository follows the `repository.url`/`revision.branch`/`appPath`
 * convention the component workflows use.
 */
export function agentBuildSource(
  agent?: AgentResource,
): AgentBuildSource | undefined {
  const workflow = agent?.spec?.workflow;
  if (!workflow?.name) return undefined;
  const repository = (
    workflow.parameters as
      | {
          repository?: {
            url?: string;
            revision?: { branch?: string };
            appPath?: string;
          };
        }
      | undefined
  )?.repository;
  return {
    workflowKind: workflow.kind,
    workflowName: workflow.name,
    repositoryUrl: repository?.url,
    branch: repository?.revision?.branch,
    appPath: repository?.appPath,
  };
}

/** How an agent's system prompt is given in its spec. */
export function systemPromptSource(agent?: AgentResource): string | undefined {
  const prompt = agent?.spec?.systemPrompt;
  if (prompt?.valueFrom?.workloadFile) {
    return `Workload file ${prompt.valueFrom.workloadFile}`;
  }
  if (prompt?.value !== undefined) return 'Inline';
  return undefined;
}

/** A catalog entity ref, as `EntityRefLink` takes it. */
export interface WiringEntityRef {
  kind: string;
  namespace: string;
  name: string;
}

/** One thing an agent is wired to in an environment. */
export interface WiringTarget {
  /** Unique within its group. */
  key: string;
  /** Name shown when the target has no catalog entity. */
  name: string;
  /** The target's catalog entity, when it is one the catalog has. */
  entityRef?: WiringEntityRef;
  /** The endpoint on the target, or the type of a model Resource. */
  detail?: string;
  /** Tools of an MCP server the agent may use; undefined allows all. */
  tools?: string[];
  /** Env vars the agent reads the target's address or outputs from. */
  envVars: string[];
  /**
   * `resolved`: the binding knows its address (or, for a model Resource,
   * its outputs). `pending`: the binding reports why not yet. `unresolved`:
   * the binding reports nothing about it.
   */
  state: 'resolved' | 'pending' | 'unresolved';
  url?: string;
  reason?: string;
}

/** What an agent is wired to in one environment, by kind. */
export interface AgentWiring {
  models: WiringTarget[];
  mcp: WiringTarget[];
  a2a: WiringTarget[];
}

interface ConnectionKey {
  project: string;
  component?: string;
  agent?: string;
  releaseLine?: string;
  endpoint: string;
}

function sameConnection(
  connection: { project: string } & Partial<ConnectionKey>,
  key: ConnectionKey,
): boolean {
  return (
    connection.project === key.project &&
    (connection.component || undefined) === key.component &&
    (connection.agent || undefined) === key.agent &&
    (connection.releaseLine || undefined) === (key.releaseLine || undefined) &&
    connection.endpoint === key.endpoint
  );
}

function connectionState(
  status: BindingStatus | undefined,
  key: ConnectionKey,
): Pick<WiringTarget, 'state' | 'url' | 'reason'> {
  const resolved = status?.resolvedConnections?.find(c =>
    sameConnection(c as ResolvedConnection, key),
  );
  if (resolved) {
    return { state: 'resolved', url: formatServiceURL(resolved.url) };
  }
  const pending = status?.pendingConnections?.find(c =>
    sameConnection(c as PendingConnection, key),
  );
  if (pending) return { state: 'pending', reason: pending.reason };
  return { state: 'unresolved' };
}

/** An Endpoint target, which the API does not resolve to an address yet. */
function endpointTarget(
  key: string,
  endpoint: { project?: string; name: string; visibility: string },
  agentProject: string,
  namespace: string,
  envBindings?: Record<string, string>,
): WiringTarget {
  const project = endpoint.project || agentProject;
  return {
    key,
    name: endpoint.name,
    // The catalog keys Endpoints by namespace, not project.
    entityRef: { kind: 'endpoint', namespace, name: endpoint.name },
    detail:
      project === agentProject
        ? `Endpoint, ${endpoint.visibility}`
        : `Endpoint in ${project}, ${endpoint.visibility}`,
    envVars: Object.values(envBindings ?? {}),
    state: 'unresolved',
    reason: 'An Endpoint target is not resolved yet',
  };
}

/**
 * What an agent is wired to in an environment: the model Resources, MCP
 * servers and A2A peers of the release bound there, each with how the
 * binding resolved it (its URL) or why it has not (the pending reason).
 * Targets come from the release, as it is what runs in the environment;
 * their state comes from the binding's status.
 */
export function buildAgentWiring(
  release: AgentReleaseResource | undefined,
  binding: AgentReleaseBindingResource | undefined,
): AgentWiring {
  const status = binding?.status;
  const agentProject =
    release?.spec?.owner?.projectName ??
    binding?.spec?.owner?.projectName ??
    '';
  const namespace =
    release?.metadata?.namespace ?? binding?.metadata?.namespace ?? 'default';
  const agent = release?.spec?.agent;

  const models: WiringTarget[] = (agent?.models?.resources ?? []).map(model => {
    const pending = status?.pendingResourceDependencies?.find(
      d => d.resourceName === model.ref,
    );
    const bound = status?.resourceDependencyTargets?.some(
      d => d.resourceName === model.ref,
    );
    let state: WiringTarget['state'] = 'unresolved';
    if (pending) state = 'pending';
    else if (bound) state = 'resolved';
    return {
      key: `resource:${model.ref}`,
      name: model.ref,
      entityRef: { kind: 'resource', namespace, name: model.ref },
      detail: model.resourceType,
      envVars: [
        ...Object.values(model.envBindings ?? {}),
        ...Object.values(model.fileBindings ?? {}),
      ],
      state,
      reason: pending?.reason,
    };
  });
  (agent?.models?.endpoints ?? []).forEach((model, i) => {
    const key: ConnectionKey = {
      project: model.project || agentProject,
      component: model.component,
      agent: model.agent,
      releaseLine: model.releaseLine,
      endpoint: model.name,
    };
    // A model endpoint names a component, or an agent in its place.
    const name = model.agent || model.component || '';
    models.push({
      key: `model-endpoint:${i}`,
      name,
      entityRef: { kind: model.agent ? 'agent' : 'component', namespace, name },
      detail: model.name,
      envVars: Object.values(model.envBindings ?? {}),
      ...connectionState(status, key),
    });
  });

  const mcp: WiringTarget[] = (agent?.tools?.mcp ?? []).map((tool, i) => {
    if (tool.component) {
      const target = tool.component;
      return {
        key: `mcp:${i}`,
        name: target.name,
        entityRef: { kind: 'component', namespace, name: target.name },
        detail: target.releaseLine
          ? `${target.endpoint} @ ${target.releaseLine}`
          : target.endpoint,
        tools: tool.tools,
        envVars: Object.values(tool.envBindings ?? {}),
        ...connectionState(status, {
          project: target.project || agentProject,
          component: target.name,
          releaseLine: target.releaseLine,
          endpoint: target.endpoint,
        }),
      };
    }
    return {
      ...endpointTarget(
        `mcp:${i}`,
        tool.endpoint!,
        agentProject,
        namespace,
        tool.envBindings,
      ),
      tools: tool.tools,
    };
  });

  const a2a: WiringTarget[] = (agent?.tools?.a2a ?? []).map((tool, i) => {
    if (tool.agent) {
      const target = tool.agent;
      return {
        key: `a2a:${i}`,
        name: target.name,
        entityRef: { kind: 'agent', namespace, name: target.name },
        detail: target.endpoint,
        envVars: Object.values(tool.envBindings ?? {}),
        ...connectionState(status, {
          project: target.project || agentProject,
          agent: target.name,
          endpoint: target.endpoint,
        }),
      };
    }
    return endpointTarget(
      `a2a:${i}`,
      tool.endpoint!,
      agentProject,
      namespace,
      tool.envBindings,
    );
  });

  return { models, mcp, a2a };
}

/** An environment an agent is deployed to, with what runs there. */
export interface AgentEnvironment {
  /** The environment's resource name, as the binding names it. */
  name: string;
  displayName: string;
  binding: AgentReleaseBindingResource;
  /** The release bound there, once it is loaded. */
  release?: AgentReleaseResource;
}

/**
 * Orders an agent's bindings by the project's deployment pipeline, so the
 * first environment comes first. Bindings to environments the pipeline does
 * not list follow, by name, so drift stays visible.
 */
export function orderAgentEnvironments(
  bindings: AgentReleaseBindingResource[],
  pipeline: Array<{ name: string; displayName?: string }>,
): Array<Omit<AgentEnvironment, 'release'>> {
  const byEnvironment = new Map(
    bindings
      .filter(b => b.spec?.environment)
      .map(b => [b.spec!.environment, b] as const),
  );
  const ordered: Array<Omit<AgentEnvironment, 'release'>> = [];
  for (const env of pipeline) {
    const binding = byEnvironment.get(env.name);
    if (binding) {
      ordered.push({
        name: env.name,
        displayName: env.displayName || env.name,
        binding,
      });
      byEnvironment.delete(env.name);
    }
  }
  const rest = [...byEnvironment.entries()].sort(([a], [b]) =>
    a.localeCompare(b),
  );
  for (const [name, binding] of rest) {
    ordered.push({ name, displayName: name, binding });
  }
  return ordered;
}
