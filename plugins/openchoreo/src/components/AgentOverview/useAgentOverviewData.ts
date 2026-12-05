import { useMemo } from 'react';
import { useApi } from '@backstage/core-plugin-api';
import { stringifyEntityRef, type Entity } from '@backstage/catalog-model';
import {
  CHOREO_ANNOTATIONS,
  type AgentReleaseResource,
} from '@openchoreo/backstage-plugin-common';
import {
  useOpenChoreoQuery,
  useProjectEnvironments,
} from '@openchoreo/backstage-plugin-react';
import { openChoreoClientApiRef } from '../../api/OpenChoreoClientApi';
import {
  orderAgentEnvironments,
  type AgentEnvironment,
} from './agentOverviewUtils';

/** Status changes as the agent deploys, so it is kept fresh. */
const STATUS_STALE_TIME = 10_000;

/** The Agent CR of an Agent entity, with its live spec and status. */
export function useAgent(entity: Entity) {
  const client = useApi(openChoreoClientApiRef);
  return useOpenChoreoQuery(
    ['agent', stringifyEntityRef(entity)],
    () => client.fetchAgent(entity),
    { staleTime: STATUS_STALE_TIME },
  );
}

export interface UseAgentEnvironmentsResult {
  /** Environments the agent is deployed to, in pipeline order. */
  environments: AgentEnvironment[];
  /** The bindings are loading; nothing to show yet. */
  loading: boolean;
  /** The releases bound in the environments are loading. */
  releasesLoading: boolean;
  error: Error | null;
  refetch: () => Promise<void>;
}

/**
 * The environments an Agent entity is deployed to, each with its binding and
 * the release bound there, ordered by the project's deployment pipeline.
 * Shared by the Overview cards: they read the same cached queries.
 */
export function useAgentEnvironments(
  entity: Entity,
): UseAgentEnvironmentsResult {
  const client = useApi(openChoreoClientApiRef);
  const ref = stringifyEntityRef(entity);
  const annotations = entity.metadata.annotations ?? {};
  const pipeline = useProjectEnvironments(
    annotations[CHOREO_ANNOTATIONS.PROJECT],
    annotations[CHOREO_ANNOTATIONS.NAMESPACE],
  );

  const bindings = useOpenChoreoQuery(
    ['agent-release-bindings', ref],
    () => client.fetchAgentReleaseBindings(entity),
    { staleTime: STATUS_STALE_TIME },
  );

  const releaseNames = useMemo(
    () =>
      [
        ...new Set(
          (bindings.data ?? [])
            .map(b => b.spec?.releaseName)
            .filter((name): name is string => !!name),
        ),
      ].sort(),
    [bindings.data],
  );

  // Releases are immutable, so one fetch per name is enough. A release that
  // can't be read leaves its environment without targets rather than failing
  // the card.
  const releases = useOpenChoreoQuery(
    ['agent-bound-releases', ref, releaseNames.join(',')],
    async () => {
      const loaded = await Promise.all(
        releaseNames.map(name =>
          client.fetchAgentRelease(entity, name).catch(() => undefined),
        ),
      );
      return loaded.filter((r): r is AgentReleaseResource => !!r);
    },
    { enabled: releaseNames.length > 0 },
  );

  const environments = useMemo(() => {
    const byName = new Map(
      (releases.data ?? []).map(r => [r.metadata.name, r] as const),
    );
    return orderAgentEnvironments(
      bindings.data ?? [],
      pipeline.environments,
    ).map(env => ({
      ...env,
      release: byName.get(env.binding.spec?.releaseName ?? ''),
    }));
  }, [bindings.data, releases.data, pipeline.environments]);

  return {
    environments,
    loading: bindings.loading || pipeline.loading,
    releasesLoading: releaseNames.length > 0 && releases.loading,
    error: bindings.error,
    refetch: async () => {
      await Promise.all([bindings.refetch(), releases.refetch()]);
    },
  };
}
