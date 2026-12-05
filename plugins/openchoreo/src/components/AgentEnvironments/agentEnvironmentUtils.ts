import type { StatusType } from '@openchoreo/backstage-design-system';
import type {
  AgentReleaseBindingResource,
  AgentReleaseResource,
} from '@openchoreo/backstage-plugin-common';
import type { PendingAction } from '@openchoreo/backstage-plugin-react';
import type { AgentDeployEnvironment } from '../../api/OpenChoreoClientApi';
import {
  envResourceName,
  formatServiceURL,
} from '../EndpointEnvironments/endpointEnvironmentUtils';
import type {
  EndpointInfo,
  EndpointURLDetails,
} from '../Environments/hooks/useEnvironmentData';
import { getEnvironmentStatusVariant } from '../Environments/hooks/useEnvironmentStatusVariant';

export { envResourceName } from '../EndpointEnvironments/endpointEnvironmentUtils';

/**
 * A change the overrides page made to a binding, handed to the deploy view
 * in the navigation state, so it shows the environment as rolling out until
 * the controller sees the change, as after a move to another release.
 */
export interface AgentBindingChange {
  /** The environment's K8s name. */
  environment: string;
  /** status.observedGeneration of the binding before the change; 0 for none. */
  observedBefore: number;
  /** Reported to the user, when set. */
  message?: string;
}

/** The binding change a navigation state carries, if any. */
export function agentBindingChangeOf(
  state: unknown,
): AgentBindingChange | undefined {
  const change = (state as { agentBindingChange?: AgentBindingChange } | null)
    ?.agentBindingChange;
  return change?.environment ? change : undefined;
}

/**
 * The deploy or promote that the overrides page runs once the required
 * overrides of `environment` are set. A promote names the environment it
 * comes from: one that runs the release and promotes to `environment`.
 */
export function overridesActionFor(
  envs: AgentDeployEnvironment[],
  environment: string,
  releaseName: string,
  promote: boolean,
): PendingAction {
  const target = envs.find(e => envResourceName(e) === environment);
  const targetEnvironment = target?.name ?? environment;
  const source = promote
    ? envs.find(
        e =>
          e.releaseName === releaseName &&
          (e.promotionTargets ?? []).some(
            t => envResourceName(t) === environment,
          ),
      )
    : undefined;
  return source
    ? {
        type: 'promote',
        releaseName,
        sourceEnvironment: source.name,
        targetEnvironment,
      }
    : { type: 'deploy', releaseName, targetEnvironment };
}

/**
 * Maps an environment's binding state to a StatusBadge variant with the
 * Component's classifier, which the detail panel uses too, so the canvas
 * tile and the detail panel always show the same badge for the same env.
 */
export function deriveAgentEnvBadgeStatus(
  env: AgentDeployEnvironment,
): StatusType {
  if (!env.bindingName) return 'not-deployed';
  return getEnvironmentStatusVariant(env.status, env.statusReason).variant;
}

/** What the Deploy tab selects when the user hasn't chosen anything. */
export type AgentDefaultSelection =
  | { kind: 'env'; name: string }
  | { kind: 'setup' }
  | null;

/**
 * Picks the card to select when the Deploy tab opens, as the Component and
 * Endpoint Deploy tabs do: the lowest environment the agent runs in, else the
 * Set up card. Environments arrive in pipeline order, so the first match is
 * the lowest. Running or rolling-out deployments come before failed ones.
 */
export function resolveDefaultAgentSelection(
  envs: AgentDeployEnvironment[],
): AgentDefaultSelection {
  if (envs.length === 0) return null;
  const statusOf = deriveAgentEnvBadgeStatus;

  const running = envs.find(e => {
    const s = statusOf(e);
    return s === 'active' || s === 'pending';
  });
  if (running) return { kind: 'env', name: running.name };

  const failed = envs.find(e => statusOf(e) === 'failed');
  if (failed) return { kind: 'env', name: failed.name };

  const deployed = envs.find(e => statusOf(e) !== 'not-deployed');
  if (deployed) return { kind: 'env', name: deployed.name };

  return { kind: 'setup' };
}

export interface AgentReleaseDriftInfo {
  /** True if at least one direct upstream runs a different release. */
  isBehind: boolean;
  /** Direct upstreams on a different release. Empty when not behind. */
  aheadUpstreams: Array<{ envName: string; releaseName?: string }>;
}

export const NO_AGENT_DRIFT: AgentReleaseDriftInfo = {
  isBehind: false,
  aheadUpstreams: [],
};

/**
 * An environment is behind when a direct upstream (an environment that
 * promotes into it) runs a different release. Same rule as Endpoint and
 * Resource drift.
 */
export function computeAgentReleaseDrift(
  env: AgentDeployEnvironment,
  allEnvironments: AgentDeployEnvironment[],
): AgentReleaseDriftInfo {
  if (!env.releaseName) return NO_AGENT_DRIFT;
  const aheadUpstreams = allEnvironments
    .filter(other =>
      (other.promotionTargets ?? []).some(t => t.name === env.name),
    )
    .filter(u => !!u.releaseName && u.releaseName !== env.releaseName)
    .map(u => ({ envName: u.name, releaseName: u.releaseName }));
  return { isBehind: aheadUpstreams.length > 0, aheadUpstreams };
}

/**
 * A release name without the agent's name in front, such as `8bbc496dd` for
 * `support-triage-8bbc496dd`, for places too narrow for the whole name.
 */
export function shortReleaseName(
  releaseName: string,
  agentName?: string,
): string {
  const prefix = agentName ? `${agentName}-` : '';
  return prefix && releaseName.startsWith(prefix)
    ? releaseName.slice(prefix.length)
    : releaseName;
}

/** Release name → the environments (display names) that run it. */
export type ReleaseDeployments = Record<string, string[]>;

/** Which environments run each release, in pipeline order. */
export function releaseDeployments(
  envs: AgentDeployEnvironment[],
): ReleaseDeployments {
  const map: ReleaseDeployments = {};
  for (const env of envs) {
    if (!env.bindingName || !env.releaseName) continue;
    (map[env.releaseName] ??= []).push(env.name);
  }
  return map;
}

/**
 * Whether running `target` in place of `current` moves an environment back
 * to an earlier release, forward to a later one, or nowhere. Releases are
 * ordered by when the Agent controller cut them.
 */
export function releaseMove(
  releases: AgentReleaseResource[],
  current: string | undefined,
  target: string,
): 'rollback' | 'forward' | 'same' {
  if (current === target) return 'same';
  const createdAt = (name?: string) =>
    releases.find(r => r.metadata.name === name)?.metadata.creationTimestamp ??
    '';
  if (!current) return 'forward';
  return createdAt(target) < createdAt(current) ? 'rollback' : 'forward';
}

/** One endpoint of an agent in an environment, with the URLs it is reached at. */
export interface AgentEndpointUrl {
  name: string;
  type?: string;
  /** The in-cluster address of the endpoint's Service. */
  serviceUrl?: string;
  /** Gateway and invoke URLs, labelled by how far they reach. */
  urls: Array<{ label: string; url: string }>;
}

type EndpointStatus = NonNullable<
  NonNullable<AgentReleaseBindingResource['status']>['endpoints']
>[number];
type GatewayUrls = EndpointStatus['internalURLs'];

function gatewayUrls(
  label: string,
  urls: GatewayUrls,
): AgentEndpointUrl['urls'] {
  const out: AgentEndpointUrl['urls'] = [];
  for (const [scheme, url] of Object.entries(urls ?? {})) {
    const formatted = formatServiceURL(url);
    if (formatted) out.push({ label: `${label} (${scheme})`, url: formatted });
  }
  return out;
}

/**
 * The endpoints of an agent in an environment, as its binding resolved them:
 * the Service address each one is reached at in the cluster, and the gateway
 * URLs of an endpoint exposed through a gateway.
 */
export function agentEndpointUrls(
  binding?: AgentReleaseBindingResource,
): AgentEndpointUrl[] {
  return (binding?.status?.endpoints ?? []).map(endpoint => ({
    name: endpoint.name,
    type: endpoint.type,
    serviceUrl: formatServiceURL(endpoint.serviceURL),
    urls: [
      ...(endpoint.invokeURL
        ? [{ label: 'Invoke', url: endpoint.invokeURL }]
        : []),
      ...gatewayUrls('Internal', endpoint.internalURLs),
      ...gatewayUrls('External', endpoint.externalURLs),
    ],
  }));
}

function urlDetails(
  url: EndpointStatus['serviceURL'],
): EndpointURLDetails | undefined {
  if (!url?.host) return undefined;
  return {
    scheme: url.scheme ?? '',
    host: url.host,
    port: url.port ?? 0,
    path: url.path,
  };
}

/** Gateway URLs keyed by scheme, https first, as the backend orders a Component's. */
function gatewayUrlDetails(
  urls: GatewayUrls,
): Record<string, EndpointURLDetails> | undefined {
  const entries: Array<[string, EndpointURLDetails]> = [];
  for (const [scheme, url] of Object.entries(urls ?? {})) {
    const details = urlDetails(url);
    if (details) entries.push([scheme, details]);
  }
  if (entries.length === 0) return undefined;
  const isHttps = ([, d]: [string, EndpointURLDetails]) =>
    d.scheme.toLowerCase() === 'https';
  return Object.fromEntries([
    ...entries.filter(isHttps),
    ...entries.filter(e => !isHttps(e)),
  ]);
}

/**
 * The endpoints of an agent in an environment in the shape that the
 * Component panel's Endpoints section and its URLs dialog read.
 */
export function agentEndpointInfos(
  binding?: AgentReleaseBindingResource,
): EndpointInfo[] {
  return (binding?.status?.endpoints ?? []).map(endpoint => ({
    name: endpoint.name,
    type: endpoint.type,
    serviceURL: urlDetails(endpoint.serviceURL),
    internalURLs: gatewayUrlDetails(endpoint.internalURLs),
    externalURLs: gatewayUrlDetails(endpoint.externalURLs),
  }));
}

/** The A2A endpoint of an agent in an environment, with its in-cluster URL. */
export type A2AEndpoint = AgentEndpointUrl & { serviceUrl: string };

/**
 * The A2A endpoint of an agent in an environment, as its binding resolved
 * it, with the address of the endpoint's Service. Undefined when the agent
 * is not deployed there, or its binding has no A2A endpoint yet. The A2A
 * proxy of the API reaches the agent through this Service.
 */
export function a2aEndpointOf(env: {
  binding?: AgentReleaseBindingResource;
}): A2AEndpoint | undefined {
  return agentEndpointUrls(env.binding).find(
    (endpoint): endpoint is A2AEndpoint =>
      endpoint.type?.toUpperCase() === 'A2A' && !!endpoint.serviceUrl,
  );
}

/** A connection or Resource dependency an agent is still waiting on. */
export interface PendingItem {
  key: string;
  kind: 'component' | 'agent' | 'resource';
  name: string;
  /** The endpoint of a connection, or the project when it is another one. */
  detail?: string;
  reason: string;
}

/**
 * What the agent waits on in an environment: the connections whose address
 * is not known yet and the Resource dependencies that are not ready, with
 * the binding's reason for each. Covers the agent's models, MCP servers and
 * peers and the workload's own dependencies.
 */
export function pendingItems(
  binding?: AgentReleaseBindingResource,
): PendingItem[] {
  const status = binding?.status;
  const ownProject = binding?.spec?.owner?.projectName;
  const inProject = (project: string) =>
    project && project !== ownProject ? ` in ${project}` : '';
  return [
    ...(status?.pendingConnections ?? []).map((c, i) => ({
      key: `connection:${i}`,
      kind: (c.agent ? 'agent' : 'component') as PendingItem['kind'],
      name: c.agent || c.component || '',
      detail: `endpoint ${c.endpoint}${
        c.releaseLine ? ` @ ${c.releaseLine}` : ''
      }${inProject(c.project)}`,
      reason: c.reason,
    })),
    ...(status?.pendingResourceDependencies ?? []).map((d, i) => ({
      key: `resource:${i}`,
      kind: 'resource' as const,
      name: d.resourceName,
      detail: inProject(d.project).trim() || undefined,
      reason: d.reason,
    })),
  ];
}
