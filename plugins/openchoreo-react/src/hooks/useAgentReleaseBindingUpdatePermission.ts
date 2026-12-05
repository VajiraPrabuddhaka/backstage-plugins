import { useEntity } from '@backstage/plugin-catalog-react';
import { stringifyEntityRef } from '@backstage/catalog-model';
import { openchoreoAgentReleaseBindingUpdatePermission } from '@openchoreo/backstage-plugin-common';
import { useEnvScopedPermission } from './useEnvScopedPermission';

/**
 * Result of the useAgentReleaseBindingUpdatePermission hook.
 */
export interface UseAgentReleaseBindingUpdatePermissionResult {
  /** Whether the user has permission to change the agent release binding */
  canUpdate: boolean;
  /** Whether the permission check is still loading */
  loading: boolean;
  /** Tooltip message to show when permission is denied (empty when allowed/loading) */
  deniedTooltip: string;
}

/**
 * Hook for checking `agentreleasebinding:update` on the current Agent entity,
 * optionally scoped to an environment for ABAC `resource.environment` CEL
 * constraints.
 *
 * Gates changes to an existing AgentReleaseBinding that neither create nor
 * delete it: promoting it to a newer AgentRelease, rolling it back to an
 * earlier one, and saving its per-environment settings.
 *
 * Must be used within an EntityProvider context.
 */
export const useAgentReleaseBindingUpdatePermission = (
  environment?: string,
): UseAgentReleaseBindingUpdatePermissionResult => {
  const { entity } = useEntity();
  const { allowed, loading } = useEnvScopedPermission({
    permission: openchoreoAgentReleaseBindingUpdatePermission,
    resourceRef: stringifyEntityRef(entity),
    environment,
  });

  let deniedTooltip = '';
  if (!allowed && !loading) {
    deniedTooltip = environment
      ? `You do not have permission to modify the binding in ${environment}`
      : 'You do not have permission to modify the binding';
  }

  return {
    canUpdate: allowed,
    loading,
    deniedTooltip,
  };
};
