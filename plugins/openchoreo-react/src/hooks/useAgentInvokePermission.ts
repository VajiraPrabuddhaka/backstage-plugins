import { useEntity } from '@backstage/plugin-catalog-react';
import { stringifyEntityRef } from '@backstage/catalog-model';
import { openchoreoAgentInvokePermission } from '@openchoreo/backstage-plugin-common';
import { useEnvScopedPermission } from './useEnvScopedPermission';

/**
 * Result of the useAgentInvokePermission hook.
 */
export interface UseAgentInvokePermissionResult {
  /** Whether the user may talk to the agent over A2A */
  canInvoke: boolean;
  /** Whether the permission check is still loading */
  loading: boolean;
  /** Tooltip message to show when permission is denied (empty when allowed/loading) */
  deniedTooltip: string;
}

/**
 * Hook for checking `agent:invoke` on the current Agent entity, optionally
 * scoped to an environment for ABAC `resource.environment` CEL constraints.
 *
 * Gates reading the agent card through the A2A proxy of the OpenChoreo API
 * and chatting with the agent in the Playground.
 *
 * Must be used within an EntityProvider context. `environment` should be the
 * Kubernetes resource name of the environment (e.g. "development"), so the
 * ABAC check matches.
 */
export const useAgentInvokePermission = (
  environment?: string,
): UseAgentInvokePermissionResult => {
  const { entity } = useEntity();
  const { allowed, loading } = useEnvScopedPermission({
    permission: openchoreoAgentInvokePermission,
    resourceRef: stringifyEntityRef(entity),
    environment,
  });

  let deniedTooltip = '';
  if (!allowed && !loading) {
    deniedTooltip = environment
      ? `You do not have permission to invoke this agent in ${environment}`
      : 'You do not have permission to invoke this agent';
  }

  return { canInvoke: allowed, loading, deniedTooltip };
};
