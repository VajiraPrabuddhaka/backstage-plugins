import YAML from 'yaml';
import type { AgentReleaseResource } from '@openchoreo/backstage-plugin-common';
import type {
  A2AAgentCard,
  AgentDeployEnvironment,
} from '../../api/OpenChoreoClientApi';
import {
  a2aEndpointOf,
  agentEndpointUrls,
  envResourceName,
} from '../AgentEnvironments/agentEnvironmentUtils';
import {
  jsonRpcInterfaceUrl,
  type A2AProtocolVersion,
} from '../AgentA2A/a2aProtocol';

export {
  a2aEndpointOf,
  type A2AEndpoint,
} from '../AgentEnvironments/agentEnvironmentUtils';

const isA2A = (type?: string) => type?.toUpperCase() === 'A2A';

/**
 * The name of the agent's A2A endpoint, which another agent names in its
 * tools.a2a: from a binding that resolved one, or else from the workload of
 * the agent's latest release, for an agent that is not deployed yet.
 */
export function a2aEndpointName(
  envs: AgentDeployEnvironment[],
  latestRelease?: AgentReleaseResource,
): string | undefined {
  for (const env of envs) {
    const endpoint = agentEndpointUrls(env.binding).find(e => isA2A(e.type));
    if (endpoint) return endpoint.name;
  }
  const endpoints = latestRelease?.spec?.workload?.endpoints ?? {};
  return Object.entries(endpoints)
    .filter(
      ([, endpoint]) => isA2A(endpoint?.protocol) || isA2A(endpoint?.type),
    )
    .map(([name]) => name)
    .sort()[0];
}

/**
 * The URL of the agent card: /.well-known/agent-card.json on the host and
 * port of the A2A URL, where an A2A agent serves it.
 */
export function agentCardUrl(a2aUrl: string): string {
  try {
    return `${new URL(a2aUrl).origin}/.well-known/agent-card.json`;
  } catch {
    return `${a2aUrl.replace(/\/+$/, '')}/.well-known/agent-card.json`;
  }
}

/**
 * The URL to send JSON-RPC requests to. The agent card has the path the
 * agent serves A2A at, such as /a2a, so that path goes on the A2A URL when
 * the card's interface names the same Service and port. The A2A URL is
 * used as it is otherwise, for example when the card is not read yet.
 */
export function jsonRpcUrl(
  a2aUrl: string,
  card: A2AAgentCard | undefined,
  version: A2AProtocolVersion,
): string {
  const fromCard = jsonRpcInterfaceUrl(card, version);
  if (!fromCard) return a2aUrl;
  try {
    const service = new URL(a2aUrl);
    const target = new URL(fromCard);
    const sameService =
      service.hostname.split('.')[0] === target.hostname.split('.')[0] &&
      service.port === target.port;
    return sameService
      ? `${service.origin}${target.pathname}${target.search}`
      : a2aUrl;
  } catch {
    return a2aUrl;
  }
}

/**
 * The env var a calling agent gets the address of this agent in, named
 * after the agent as in the support-desk sample: BILLING_AGENT_URL for
 * billing-agent.
 */
export function a2aEnvVarName(agentName: string): string {
  const base = agentName
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const name = `${base}_URL`;
  return /^[0-9]/.test(name) ? `AGENT_${name}` : name;
}

/**
 * The entry another Agent adds under spec.tools.a2a to call this agent over
 * A2A. OpenChoreo resolves the address of the agent in each environment the
 * caller runs in, and sets it in the env var of envBindings.address.
 */
export function a2aToolSnippet(target: {
  project: string;
  agent: string;
  endpoint: string;
}): string {
  return YAML.stringify({
    tools: {
      a2a: [
        {
          agent: {
            project: target.project,
            name: target.agent,
            endpoint: target.endpoint,
          },
          envBindings: { address: a2aEnvVarName(target.agent) },
        },
      ],
    },
  });
}

/**
 * The environment the Connect tab shows: the one the URL names, else the
 * lowest one where the agent has an A2A endpoint, else the lowest one it is
 * deployed to, else the first. Environments arrive in pipeline order.
 */
export function selectEnvironment(
  envs: AgentDeployEnvironment[],
  requested?: string,
): AgentDeployEnvironment | undefined {
  return (
    envs.find(env => envResourceName(env) === requested) ??
    envs.find(env => !!a2aEndpointOf(env)) ??
    envs.find(env => !!env.bindingName) ??
    envs[0]
  );
}
