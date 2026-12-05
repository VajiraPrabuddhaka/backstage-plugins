import { useEntity } from '@backstage/plugin-catalog-react';
import { stringifyEntityRef } from '@backstage/catalog-model';
import { openchoreoAgentReleaseBindingDeletePermission } from '@openchoreo/backstage-plugin-common';
import { useEnvScopedPermission } from './useEnvScopedPermission';

/**
 * Result of the useAgentReleaseBindingDeletePermission hook.
 */
export interface UseAgentReleaseBindingDeletePermissionResult {
  /** Whether the user can delete the AgentReleaseBinding */
  canDelete: boolean;
  /** Whether the permission check is still loading */
  loading: boolean;
  /** Tooltip message shown when permission is denied */
  deniedTooltip: string;
}

/**
 * Hook for checking `agentreleasebinding:delete` on the current Agent entity,
 * optionally scoped to an environment for ABAC `resource.environment` CEL
 * constraints.
 *
 * Gates removing an agent from an environment. Deleting the binding removes
 * the agent's objects from that environment.
 */
export const useAgentReleaseBindingDeletePermission = (
  environment?: string,
): UseAgentReleaseBindingDeletePermissionResult => {
  const { entity } = useEntity();
  const { allowed, loading } = useEnvScopedPermission({
    permission: openchoreoAgentReleaseBindingDeletePermission,
    resourceRef: stringifyEntityRef(entity),
    environment,
  });

  let deniedTooltip = '';
  if (!allowed && !loading) {
    deniedTooltip = environment
      ? `You do not have permission to undeploy from ${environment}`
      : 'You do not have permission to undeploy';
  }

  return {
    canDelete: allowed,
    loading,
    deniedTooltip,
  };
};
