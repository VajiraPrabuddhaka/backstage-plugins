import { useCallback, useMemo, useRef } from 'react';
import type { JSONSchema7 } from 'json-schema';
import { stringifyEntityRef, type Entity } from '@backstage/catalog-model';
import { useApi } from '@backstage/core-plugin-api';
import {
  useAgentPromoteToEnvPermission,
  useAgentReleaseBindingUpdatePermission,
  useOpenChoreoMutation,
} from '@openchoreo/backstage-plugin-react';
import type {
  AgentReleaseResource,
  ModelsWorkload,
} from '@openchoreo/backstage-plugin-common';
import {
  openChoreoClientApiRef,
  type AgentBindingOverrides,
  type ComponentTrait,
} from '../../api/OpenChoreoClientApi';
import {
  StaleOverridesError,
  type OverridesAdapter,
  type OverridesSnapshot,
  type OverrideValues,
} from '../Environments/overridesAdapter';
import type { PendingAction } from '../Environments/types';
import { getErrorMessage, isConflictError } from '../../utils/errorUtils';
import { agentEnvironmentsQueryKey } from './queryKeys';
import { envResourceName } from './agentEnvironmentUtils';

function toAgentOverrides(values: OverrideValues): AgentBindingOverrides {
  return {
    agentTypeEnvironmentConfigs: values.typeEnvironmentConfigs,
    traitEnvironmentConfigs: values.traitEnvironmentConfigs,
    workloadOverrides: values.workloadOverrides,
  };
}

/**
 * The BFF refuses a save with 409 when the binding's overrides are no longer
 * those the page loaded, as someone changed them since.
 */
function staleOnConflict(error: unknown): never {
  throw isConflictError(error)
    ? new StaleOverridesError(getErrorMessage(error))
    : error;
}

/**
 * The overrides adapter of an Agent: its AgentReleaseBinding in each
 * environment. The schemas come from the AgentType and trait specs that the
 * release froze, the trait tabs from the trait instances it froze, and the
 * workload the overrides change from its workload.
 *
 * @param environment - K8s name of the environment, which the permission
 *   checks match against.
 * @param releaseName - The release the page configures, whose trait
 *   instances the trait tabs show.
 */
export function useAgentOverridesAdapter(
  entity: Entity,
  environment: string,
  releaseName: string | undefined,
): OverridesAdapter {
  const client = useApi(openChoreoClientApiRef);
  const ref = stringifyEntityRef(entity);
  // Saving changes the binding there; deploying or promoting may create it.
  const update = useAgentReleaseBindingUpdatePermission(environment);
  const promote = useAgentPromoteToEnvPermission(environment);

  // The overrides of each environment as they were loaded. A save sends
  // them along, so it fails when someone changed them since, rather than
  // overwriting that change.
  const loaded = useRef<Record<string, AgentBindingOverrides>>({});

  // A release does not change, so one read serves the load and every trait
  // tab.
  const releases = useRef(new Map<string, Promise<AgentReleaseResource>>());
  const fetchRelease = useCallback(
    (name: string) => {
      let release = releases.current.get(name);
      if (!release) {
        release = client.fetchAgentRelease(entity, name);
        // Read a release that failed to load again next time.
        release.catch(() => releases.current.delete(name));
        releases.current.set(name, release);
      }
      return release;
    },
    [client, entity],
  );

  const load = useCallback(
    async (
      environmentName: string,
      release: string,
    ): Promise<OverridesSnapshot> => {
      const [schemaResponse, environments, agentRelease] = await Promise.all([
        client.fetchAgentReleaseSchema(entity, release),
        client.fetchAgentEnvironmentInfo(entity),
        fetchRelease(release),
      ]);
      const spec = environments.find(
        env =>
          envResourceName(env).toLowerCase() === environmentName.toLowerCase(),
      )?.binding?.spec;
      loaded.current[environmentName] = {
        agentTypeEnvironmentConfigs: spec?.agentTypeEnvironmentConfigs,
        traitEnvironmentConfigs: spec?.traitEnvironmentConfigs,
        workloadOverrides: spec?.workloadOverrides,
      };

      const schema = schemaResponse.data?.properties;
      return {
        typeSchema: schema?.agentTypeEnvironmentConfigs as
          | JSONSchema7
          | undefined,
        traitSchemas: schema?.traitEnvironmentConfigs?.properties as
          | Record<string, JSONSchema7>
          | undefined,
        binding: spec
          ? {
              typeEnvironmentConfigs: spec.agentTypeEnvironmentConfigs,
              traitEnvironmentConfigs:
                spec.traitEnvironmentConfigs as OverrideValues['traitEnvironmentConfigs'],
              workloadOverrides: spec.workloadOverrides,
            }
          : null,
        baseWorkload: (agentRelease.spec?.workload ??
          null) as ModelsWorkload | null,
      };
    },
    [client, entity, fetchRelease],
  );

  const loadTraits = useCallback(async (): Promise<ComponentTrait[]> => {
    if (!releaseName) return [];
    const release = await fetchRelease(releaseName);
    return release.spec?.agentProfile?.traits ?? [];
  }, [fetchRelease, releaseName]);

  // Keys the Deploy tab and the Overview cards read the binding from.
  const invalidates = [
    agentEnvironmentsQueryKey(ref),
    ['agent-release-bindings', ref],
    ['agent-bound-releases', ref],
  ];
  const { mutate: patchOverrides } = useOpenChoreoMutation(
    (
      environmentName: string,
      overrides: AgentBindingOverrides,
      expectedOverrides?: AgentBindingOverrides,
    ) =>
      client.patchAgentReleaseBindingOverrides(
        entity,
        environmentName,
        overrides,
        expectedOverrides,
      ),
    { invalidates },
  );
  const { mutate: moveBinding } = useOpenChoreoMutation(
    (
      environmentName: string,
      release: string,
      options?: {
        overrides?: AgentBindingOverrides;
        expectedOverrides?: AgentBindingOverrides;
      },
    ) =>
      client.updateAgentReleaseBinding(
        entity,
        environmentName,
        release,
        options,
      ),
    { invalidates },
  );

  const saveOverrides = useCallback(
    async (environmentName: string, values: OverrideValues) => {
      await patchOverrides(
        environmentName,
        toAgentOverrides(values),
        loaded.current[environmentName],
      ).catch(staleOnConflict);
    },
    [patchOverrides],
  );

  const runPendingAction = useCallback(
    async (
      environmentName: string,
      action: PendingAction,
      values?: OverrideValues,
    ) => {
      await moveBinding(
        environmentName,
        action.releaseName,
        values
          ? {
              overrides: toAgentOverrides(values),
              expectedOverrides: loaded.current[environmentName],
            }
          : undefined,
      ).catch(staleOnConflict);
      // An agent has no Endpoints that follow it.
      return undefined;
    },
    [moveBinding],
  );

  return useMemo<OverridesAdapter>(
    () => ({
      kindLabel: 'Agent',
      load,
      loadTraits,
      saveOverrides,
      runPendingAction,
      pendingActionPermission: {
        allowed: promote.canPromote,
        loading: promote.loading,
      },
      savePermission: {
        allowed: update.canUpdate,
        loading: update.loading,
        deniedTooltip: update.deniedTooltip,
      },
    }),
    [
      load,
      loadTraits,
      saveOverrides,
      runPendingAction,
      promote.canPromote,
      promote.loading,
      update.canUpdate,
      update.loading,
      update.deniedTooltip,
    ],
  );
}
