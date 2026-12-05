import { useApi } from '@backstage/core-plugin-api';
import { stringifyEntityRef, type Entity } from '@backstage/catalog-model';
import { useOpenChoreoQuery } from '@openchoreo/backstage-plugin-react';
import { openChoreoClientApiRef } from '../../api/OpenChoreoClientApi';

/**
 * Query key of the agent card of an agent in the environment of a binding.
 * The Connect and Playground tabs read the same cached card.
 */
export const agentCardQueryKey = (entityRef: string, bindingName: string) => [
  'agent-card',
  entityRef,
  bindingName,
];

/**
 * The A2A agent card that an Agent entity's agent serves in the environment
 * of one of its bindings, read through the A2A proxy of the API. A card
 * changes only with a new release, so it is kept for a minute, and a failed
 * read is not retried, as a 403, a 404 or a down agent would fail again.
 */
export function useAgentCard(
  entity: Entity,
  bindingName: string | undefined,
  enabled = true,
) {
  const client = useApi(openChoreoClientApiRef);
  return useOpenChoreoQuery(
    agentCardQueryKey(stringifyEntityRef(entity), bindingName ?? ''),
    () => client.fetchAgentCard(entity, bindingName!),
    { enabled: enabled && !!bindingName, retry: false, staleTime: 60_000 },
  );
}
