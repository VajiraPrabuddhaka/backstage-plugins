import { useCallback, useMemo } from 'react';
import type { JSONSchema7 } from 'json-schema';
import type { Entity } from '@backstage/catalog-model';
import { useApi } from '@backstage/core-plugin-api';
import {
  useDeployPermission,
  useReleaseLine,
} from '@openchoreo/backstage-plugin-react';
import type { ModelsWorkload } from '@openchoreo/backstage-plugin-common';
import {
  openChoreoClientApiRef,
  type ReleaseBinding,
} from '../../../api/OpenChoreoClientApi';
import { ComponentReleaseDiffDialog } from '../components/ComponentReleaseDiffDialog';
import type {
  OverridesAdapter,
  OverridesSnapshot,
  OverrideValues,
} from '../overridesAdapter';
import type { PendingAction } from '../types';

/** The environment a promotion comes from, which the Endpoints' releases come from too. */
function promotedFrom(action: PendingAction): string | undefined {
  return action.type === 'promote' ? action.sourceEnvironment : undefined;
}

/**
 * The overrides adapter of a Component: its ReleaseBinding in each
 * environment, on the release line the page is on.
 *
 * @param environmentName - K8s name of the environment, for the deploy
 *   permission's ABAC `resource.environment` constraint.
 */
export function useComponentOverridesAdapter(
  entity: Entity,
  environmentName: string | undefined,
): OverridesAdapter {
  const client = useApi(openChoreoClientApiRef);
  const { releaseLine } = useReleaseLine();
  // Check deploy permission for the final Deploy/Promote button. Pass the
  // target environment so ABAC `resource.environment` CEL constraints are
  // honored (openchoreo#3408).
  const { canDeploy, loading: deployPermissionLoading } =
    useDeployPermission(environmentName);

  const load = useCallback(
    async (
      environment: string,
      releaseName: string,
    ): Promise<OverridesSnapshot> => {
      // Fetch schema for the release
      const schemaResponse = await client.fetchComponentReleaseSchema(
        entity,
        releaseName,
      );
      if (!schemaResponse.success || !schemaResponse.data) {
        throw new Error('Failed to fetch schema');
      }
      const wrappedSchema = schemaResponse.data as {
        properties?: {
          componentTypeEnvironmentConfigs?: JSONSchema7;
          traitEnvironmentConfigs?: {
            properties?: Record<string, JSONSchema7>;
          };
        };
      };
      const typeSchema =
        wrappedSchema.properties?.componentTypeEnvironmentConfigs;
      const traitSchemas =
        wrappedSchema.properties?.traitEnvironmentConfigs?.properties;

      // Fetch existing bindings to get current overrides
      const bindingsResponse = await client.fetchReleaseBindings(
        entity,
        releaseLine,
      );
      if (!bindingsResponse.success || !bindingsResponse.data?.items) {
        return {
          typeSchema,
          traitSchemas,
          binding: undefined,
          baseWorkload: null,
        };
      }
      const currentBinding = (
        bindingsResponse.data.items as ReleaseBinding[]
      ).find(b => b.environment?.toLowerCase() === environment.toLowerCase());

      // Fetch base workload from component release (snapshotted workload at release time)
      const releaseResponse = await client.fetchComponentRelease(
        entity,
        releaseName,
      );
      const baseWorkload = (releaseResponse?.data?.spec?.workload ??
        null) as ModelsWorkload | null;

      return {
        typeSchema,
        traitSchemas,
        binding: currentBinding
          ? {
              typeEnvironmentConfigs:
                currentBinding.componentTypeEnvironmentConfigs as OverrideValues['typeEnvironmentConfigs'],
              traitEnvironmentConfigs:
                currentBinding.traitEnvironmentConfigs as OverrideValues['traitEnvironmentConfigs'],
              workloadOverrides: currentBinding.workloadOverrides,
            }
          : null,
        baseWorkload,
      };
    },
    [client, entity, releaseLine],
  );

  const loadTraits = useCallback(
    () => client.fetchComponentTraits(entity),
    [client, entity],
  );

  const saveOverrides = useCallback(
    async (environment: string, values: OverrideValues) => {
      await client.patchReleaseBindingOverrides(
        entity,
        environment,
        values.typeEnvironmentConfigs,
        values.traitEnvironmentConfigs,
        values.workloadOverrides,
        undefined,
        releaseLine,
      );
    },
    [client, entity, releaseLine],
  );

  // updateReleaseBinding handles create-or-update + sets releaseName, so it
  // is the only call a deploy or promote needs.
  const runPendingAction = useCallback(
    (environment: string, action: PendingAction, values?: OverrideValues) =>
      client.updateReleaseBinding(
        entity,
        environment,
        action.releaseName,
        values?.typeEnvironmentConfigs,
        values?.traitEnvironmentConfigs,
        values?.workloadOverrides,
        releaseLine,
        promotedFrom(action),
      ),
    [client, entity, releaseLine],
  );

  return useMemo<OverridesAdapter>(
    () => ({
      kindLabel: 'Component',
      load,
      loadTraits,
      saveOverrides,
      runPendingAction,
      pendingActionPermission: {
        allowed: canDeploy,
        loading: deployPermissionLoading,
      },
      renderReleaseDiff: props => <ComponentReleaseDiffDialog {...props} />,
    }),
    [
      load,
      loadTraits,
      saveOverrides,
      runPendingAction,
      canDeploy,
      deployPermissionLoading,
    ],
  );
}
