import { LoggerService } from '@backstage/backend-plugin-api';
import {
  assertApiResponse,
  createOpenChoreoApiClient,
  fetchAllPages,
} from '@openchoreo/openchoreo-client-node';
import type {
  AgentReleaseBindingResource,
  AgentReleaseResource,
  AgentResource,
} from '@openchoreo/backstage-plugin-common';

/** Identifies an Agent by namespace and name. */
export interface AgentRef {
  namespaceName: string;
  agentName: string;
}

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
}
