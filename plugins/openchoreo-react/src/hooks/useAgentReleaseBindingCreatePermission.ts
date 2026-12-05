import { useEntity } from '@backstage/plugin-catalog-react';
import { stringifyEntityRef } from '@backstage/catalog-model';
import { openchoreoAgentReleaseBindingCreatePermission } from '@openchoreo/backstage-plugin-common';
import { useEnvScopedPermission } from './useEnvScopedPermission';

/**
 * Result of the useAgentReleaseBindingCreatePermission hook.
 */
export interface UseAgentReleaseBindingCreatePermissionResult {
  /** Whether the user can create a new AgentReleaseBinding */
  canCreate: boolean;
  /** Whether the permission check is still loading */
  loading: boolean;
  /** Tooltip message shown when permission is denied */
  deniedTooltip: string;
}

/**
 * Hook for checking `agentreleasebinding:create` on the current Agent entity,
 * optionally scoped to an environment for ABAC `resource.environment` CEL
 * constraints.
 *
 * Gates deploying an agent to an environment where it has no binding yet.
 * Separate from the update permission so a PE can grant the ability to move
 * an existing binding without granting the ability to bring up new
 * environments.
 */
export const useAgentReleaseBindingCreatePermission = (
  environment?: string,
): UseAgentReleaseBindingCreatePermissionResult => {
  const { entity } = useEntity();
  const { allowed, loading } = useEnvScopedPermission({
    permission: openchoreoAgentReleaseBindingCreatePermission,
    resourceRef: stringifyEntityRef(entity),
    environment,
  });

  let deniedTooltip = '';
  if (!allowed && !loading) {
    deniedTooltip = environment
      ? `You do not have permission to deploy to ${environment}`
      : 'You do not have permission to deploy';
  }

  return {
    canCreate: allowed,
    loading,
    deniedTooltip,
  };
};
