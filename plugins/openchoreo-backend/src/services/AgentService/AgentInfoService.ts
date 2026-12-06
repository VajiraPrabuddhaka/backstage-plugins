import { LoggerService } from '@backstage/backend-plugin-api';
import { CustomErrorBase, NotFoundError } from '@backstage/errors';
import {
  assertApiResponse,
  createOpenChoreoApiClient,
  extractErrorMessage,
  fetchAllPages,
} from '@openchoreo/openchoreo-client-node';
import type {
  AgentReleaseBindingResource,
  AgentReleaseResource,
  AgentResource,
  AgentWorkload,
  WorkloadResource,
} from '@openchoreo/backstage-plugin-common';
import {
  buildAgentReleaseSchema,
  type AgentReleaseSchema,
} from './agentReleaseSchema';

/** Identifies an Agent by namespace and name. */
export interface AgentRef {
  namespaceName: string;
  agentName: string;
}

/** Identifies an AgentReleaseBinding: an agent in one environment. */
export interface AgentBindingRef {
  namespaceName: string;
  bindingName: string;
}

/** An A2A agent card, or an A2A JSON-RPC request or response, as JSON. */
export type A2AObject = Record<string, unknown>;

/**
 * The agent of a binding cannot be reached through the A2A proxy of the
 * OpenChoreo API, or it answered with an HTTP error: the API's 502
 * BAD_GATEWAY. The portal answers with 502 as well, so the agent views can
 * tell an agent that is down from a failing request.
 */
export class AgentUnreachableError extends CustomErrorBase {
  name = 'AgentUnreachableError' as const;
  statusCode = 502;
}

/**
 * assertApiResponse for the A2A proxy, which answers 502 with the code
 * BAD_GATEWAY when the agent cannot be reached. assertApiResponse maps that
 * to a plain error, which the portal would report as its own failure.
 */
function assertA2AResponse<T>(
  result: { data?: T; error?: unknown; response: Response },
  context: string,
): asserts result is { data: T; error: undefined; response: Response } {
  const code = (result.error as { code?: unknown } | undefined)?.code;
  if (result.response.status === 502 && code === 'BAD_GATEWAY') {
    const detail = extractErrorMessage(result.error);
    throw new AgentUnreachableError(
      detail
        ? `The agent is unreachable: ${detail}`
        : 'The agent is unreachable',
    );
  }
  assertApiResponse(result, context);
}

/** The label that the API puts on the Workload an agent's build writes. */
const AGENT_LABEL = 'openchoreo.dev/agent';

/** Newest first, by creation time; the API lists by name. */
function newestFirst<T extends { metadata?: { creationTimestamp?: string } }>(
  items: T[],
): T[] {
  return [...items].sort((a, b) =>
    (b.metadata?.creationTimestamp ?? '').localeCompare(
      a.metadata?.creationTimestamp ?? '',
    ),
  );
}

/**
 * BFF service for an Agent's live state: the Agent itself, the AgentReleases
 * the Agent controller cuts from it, and the AgentReleaseBindings that run a
 * release in each environment. AgentReleases and AgentReleaseBindings are not
 * in the catalog, so the agent page reads them through here, with the user's
 * token, so the API applies the user's own agent permissions.
 */
export class AgentInfoService {
  private logger: LoggerService;
  private baseUrl: string;

  constructor(logger: LoggerService, baseUrl: string) {
    this.logger = logger;
    this.baseUrl = baseUrl;
  }

  private client(token?: string) {
    return createOpenChoreoApiClient({
      baseUrl: this.baseUrl,
      token,
      logger: this.logger,
    });
  }

  /** Returns the Agent CR, with its live spec and status. */
  async fetchAgent(ref: AgentRef, token?: string): Promise<AgentResource> {
    this.logger.debug(
      `Fetching agent ${ref.agentName} in namespace ${ref.namespaceName}`,
    );
    const result = await this.client(token).GET(
      '/api/v1/namespaces/{namespaceName}/agents/{agentName}',
      {
        params: {
          path: { namespaceName: ref.namespaceName, agentName: ref.agentName },
        },
      },
    );
    assertApiResponse(result, 'fetch agent');
    return result.data;
  }

  /**
   * Returns the workload the agent runs: its inline spec.workload when it has
   * one, and otherwise the spec of the Workload that its build writes. The
   * workload editor of a component reads the endpoints that a dependency on
   * the agent can name from it. An agent that has neither yet, as before its
   * first build, is a not-found error.
   */
  async fetchAgentWorkload(
    ref: AgentRef,
    token?: string,
  ): Promise<AgentWorkload> {
    const agent = await this.fetchAgent(ref, token);
    if (agent.spec?.workload) return agent.spec.workload;

    const client = this.client(token);
    const workloads = await fetchAllPages<WorkloadResource>(cursor =>
      client
        .GET('/api/v1/namespaces/{namespaceName}/workloads', {
          params: {
            path: { namespaceName: ref.namespaceName },
            query: {
              labelSelector: `${AGENT_LABEL}=${ref.agentName}`,
              limit: 100,
              cursor,
            },
          },
        })
        .then(res => {
          assertApiResponse(res, 'fetch the workload of the agent');
          return res.data;
        }),
    );
    // The label is a filter only: the owner says whose workload it is.
    const workload = workloads.find(
      w => w.spec?.owner?.agentName === ref.agentName,
    );
    if (!workload?.spec) {
      throw new NotFoundError(`Agent ${ref.agentName} has no workload yet`);
    }
    return workload.spec;
  }

  /**
   * Turns auto deploy of an Agent on or off. With it on, the Agent controller
   * cuts a release for each change and keeps the first environment on the
   * latest release, so that environment cannot be rolled back. The API
   * replaces the spec, labels and annotations of an Agent on update, so the
   * Agent is read afresh and sent back whole, with only spec.autoDeploy
   * changed.
   */
  async setAutoDeploy(
    ref: AgentRef,
    autoDeploy: boolean,
    token?: string,
  ): Promise<AgentResource> {
    const client = this.client(token);
    const path = { namespaceName: ref.namespaceName, agentName: ref.agentName };
    const current = await client.GET(
      '/api/v1/namespaces/{namespaceName}/agents/{agentName}',
      { params: { path } },
    );
    assertApiResponse(current, 'fetch agent');

    const result = await client.PUT(
      '/api/v1/namespaces/{namespaceName}/agents/{agentName}',
      {
        params: { path },
        body: { ...current.data, spec: { ...current.data.spec!, autoDeploy } },
      },
    );
    assertApiResponse(result, 'update agent');
    return result.data;
  }

  /** Returns the agent's AgentReleases, newest first. */
  async fetchAgentReleases(
    ref: AgentRef,
    token?: string,
  ): Promise<AgentReleaseResource[]> {
    const client = this.client(token);
    const releases = await fetchAllPages<AgentReleaseResource>(cursor =>
      client
        .GET('/api/v1/namespaces/{namespaceName}/agentreleases', {
          params: {
            path: { namespaceName: ref.namespaceName },
            query: { agent: ref.agentName, limit: 100, cursor },
          },
        })
        .then(res => {
          assertApiResponse(res, 'fetch agent releases');
          return res.data;
        }),
    );
    return newestFirst(releases);
  }

  /** Returns one AgentRelease, the immutable snapshot a binding runs. */
  async fetchAgentRelease(
    namespaceName: string,
    releaseName: string,
    token?: string,
  ): Promise<AgentReleaseResource> {
    const result = await this.client(token).GET(
      '/api/v1/namespaces/{namespaceName}/agentreleases/{agentReleaseName}',
      {
        params: {
          path: { namespaceName, agentReleaseName: releaseName },
        },
      },
    );
    assertApiResponse(result, 'fetch agent release');
    return result.data;
  }

  /**
   * Returns the schemas of the per-environment overrides of one of the
   * agent's releases, built from the AgentType and trait specs the release
   * froze, so the overrides of a binding validate against what it renders
   * with rather than against the live types.
   */
  async fetchAgentReleaseSchema(
    ref: AgentRef,
    releaseName: string,
    token?: string,
  ): Promise<AgentReleaseSchema> {
    const release = await this.fetchAgentRelease(
      ref.namespaceName,
      releaseName,
      token,
    );
    // Release names are not scoped to an agent.
    if (release.spec?.owner?.agentName !== ref.agentName) {
      throw new NotFoundError(
        `Agent ${ref.agentName} has no release ${releaseName}`,
      );
    }
    return buildAgentReleaseSchema(release, message =>
      this.logger.warn(message),
    );
  }

  /**
   * Returns the agent's AgentReleaseBindings, one per environment it is
   * deployed to, with the status that says how each of its connections
   * resolved there.
   */
  async fetchAgentReleaseBindings(
    ref: AgentRef,
    token?: string,
  ): Promise<AgentReleaseBindingResource[]> {
    const client = this.client(token);
    return fetchAllPages<AgentReleaseBindingResource>(cursor =>
      client
        .GET('/api/v1/namespaces/{namespaceName}/agentreleasebindings', {
          params: {
            path: { namespaceName: ref.namespaceName },
            query: { agent: ref.agentName, limit: 100, cursor },
          },
        })
        .then(res => {
          assertApiResponse(res, 'fetch agent release bindings');
          return res.data;
        }),
    );
  }

  /**
   * Returns the A2A agent card that the agent of a binding serves in the
   * binding's environment, read through the A2A proxy of the API. The API
   * checks agent:invoke on the agent for the user.
   */
  async fetchAgentCard(
    ref: AgentBindingRef,
    token?: string,
  ): Promise<A2AObject> {
    const result = await this.client(token).GET(
      '/api/v1/namespaces/{namespaceName}/agentreleasebindings/{agentReleaseBindingName}/a2a/agent-card',
      {
        params: {
          path: {
            namespaceName: ref.namespaceName,
            agentReleaseBindingName: ref.bindingName,
          },
        },
      },
    );
    assertA2AResponse(result, 'fetch the agent card');
    return result.data;
  }

  /**
   * Sends one A2A JSON-RPC request to the agent of a binding through the A2A
   * proxy of the API, and returns the JSON-RPC response of the agent as it
   * is, a JSON-RPC error included. The API takes only the methods that send
   * a message and read or cancel a task, and makes a send return at once
   * with a task to poll, as the proxy cannot hold a request open for long.
   */
  async invokeAgent(
    ref: AgentBindingRef,
    request: A2AObject,
    token?: string,
  ): Promise<A2AObject> {
    const result = await this.client(token).POST(
      '/api/v1/namespaces/{namespaceName}/agentreleasebindings/{agentReleaseBindingName}/a2a',
      {
        params: {
          path: {
            namespaceName: ref.namespaceName,
            agentReleaseBindingName: ref.bindingName,
          },
        },
        body: request,
      },
    );
    assertA2AResponse(result, 'send the request to the agent');
    return result.data;
  }
}
