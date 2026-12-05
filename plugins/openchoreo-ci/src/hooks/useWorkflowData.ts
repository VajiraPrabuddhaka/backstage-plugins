import { useApi, discoveryApiRef } from '@backstage/core-plugin-api';
import { openChoreoFetchApiRef } from '@openchoreo/backstage-plugin-react';
import { useEntity } from '@backstage/plugin-catalog-react';
import { stringifyEntityRef } from '@backstage/catalog-model';
import {
  useComponentEntityDetails,
  useReleaseLine,
} from '@openchoreo/backstage-plugin-react';
import type {
  ComponentWorkflowConfigResponse,
  ModelsBuild,
  ModelsCompleteComponent,
} from '@openchoreo/backstage-plugin-common';
import {
  CHOREO_LABELS,
  isSameReleaseLine,
} from '@openchoreo/backstage-plugin-common';
import { useOpenChoreoQuery } from '@openchoreo/backstage-plugin-react';
import { agentEntityDetails, isAgentEntity } from '../utils/buildOwner';

const POLLING_INTERVAL = 5000; // 5 seconds

/** True while any build is still pending/running — drives the builds poll. */
function hasActiveBuilds(builds?: ModelsBuild[]): boolean {
  return !!builds?.some(build => {
    const status = build.status?.toLowerCase() || '';
    return (
      status.includes('pending') ||
      status.includes('running') ||
      status.includes('progress')
    );
  });
}

/**
 * Hook for fetching and managing workflow data (builds and component details).
 * Includes automatic polling for active builds.
 *
 * Component details and builds are two independent cached queries with
 * different error semantics: a failed component fetch resolves to `null` (so
 * the UI shows "Workflows Not Available" instead of an error), while a failed
 * builds fetch surfaces in `error`. Only the builds query polls, and only while
 * a build is active.
 *
 * On an Agent entity the hook reads the Agent and its build runs instead:
 * `workflow` is the Agent's spec.workflow, and `componentDetails` stays null.
 */
export function useWorkflowData() {
  const { entity } = useEntity();
  const discoveryApi = useApi(discoveryApiRef);
  const fetchApi = useApi(openChoreoFetchApiRef);
  const { getEntityDetails } = useComponentEntityDetails();
  const entityRef = stringifyEntityRef(entity);
  const { releaseLine } = useReleaseLine();
  const isAgent = isAgentEntity(entity);

  const { data: componentDetails, refetch: refetchComponentDetails } =
    useOpenChoreoQuery<ModelsCompleteComponent | null>(
      ['workflow-data', 'component', entityRef],
      async () => {
        // Errors here are swallowed to `null` so the UI degrades to "Workflows
        // Not Available" rather than surfacing a raw HTTP error.
        try {
          const { componentName, projectName, namespaceName } =
            await getEntityDetails();
          const baseUrl = await discoveryApi.getBaseUrl('openchoreo');
          const response = await fetchApi.fetch(
            `${baseUrl}/component?componentName=${encodeURIComponent(
              componentName,
            )}&projectName=${encodeURIComponent(
              projectName,
            )}&namespaceName=${encodeURIComponent(namespaceName)}`,
          );
          if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
          }
          return (await response.json()) as ModelsCompleteComponent;
        } catch {
          return null;
        }
      },
      { enabled: !isAgent },
    );

  // An agent is built from its spec.workflow; like the component details, a
  // failed read degrades to "no workflow" rather than an error.
  const { data: agentWorkflow, refetch: refetchAgentWorkflow } =
    useOpenChoreoQuery<ComponentWorkflowConfigResponse | null>(
      ['workflow-data', 'agent', entityRef],
      async () => {
        try {
          const { agentName, namespaceName } = agentEntityDetails(entity);
          const baseUrl = await discoveryApi.getBaseUrl('openchoreo');
          const response = await fetchApi.fetch(
            `${baseUrl}/agent?namespaceName=${encodeURIComponent(
              namespaceName,
            )}&agentName=${encodeURIComponent(agentName)}`,
          );
          if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
          }
          const agent = await response.json();
          return (agent?.spec?.workflow ??
            null) as ComponentWorkflowConfigResponse | null;
        } catch {
          return null;
        }
      },
      { enabled: isAgent },
    );

  const {
    data: builds,
    loading: buildsLoading,
    isRefetching: buildsRefetching,
    error,
    refetch: refetchBuildsQuery,
  } = useOpenChoreoQuery<ModelsBuild[]>(
    ['workflow-data', 'builds', entityRef, releaseLine ?? ''],
    async () => {
      if (isAgent) {
        // The CI backend reads the agent's own build runs, already in the
        // ModelsBuild shape.
        const { agentName, namespaceName } = agentEntityDetails(entity);
        const baseUrl = await discoveryApi.getBaseUrl('openchoreo-ci-backend');
        const params = new URLSearchParams({ namespaceName, agentName });
        const response = await fetchApi.fetch(
          `${baseUrl}/agent-builds?${params.toString()}`,
        );
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
        const runs: Array<
          ModelsBuild & { workflow?: { parameters?: Record<string, unknown> } }
        > = await response.json();
        // The runs list reads the commit off the run's workflow parameters.
        return runs.map(run => ({
          ...run,
          parameters: run.parameters ?? run.workflow?.parameters,
        }));
      }

      const { componentName, projectName, namespaceName } =
        await getEntityDetails();
      const baseUrl = await discoveryApi.getBaseUrl(
        'openchoreo-workflows-backend',
      );
      const params = new URLSearchParams({ namespaceName });
      if (projectName) params.set('projectName', projectName);
      if (componentName) params.set('componentName', componentName);

      const response = await fetchApi.fetch(
        `${baseUrl}/workflow-runs?${params.toString()}`,
      );
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
      const result = await response.json();
      // Map WorkflowRun items to ModelsBuild shape for UI compatibility.
      return (result.items || [])
        .filter((run: any) =>
          isSameReleaseLine(
            run.labels?.[CHOREO_LABELS.WORKFLOW_RELEASE_LINE],
            releaseLine,
          ),
        )
        .map((run: any) => ({
          name: run.name,
          uuid: run.uuid || '',
          componentName:
            run.labels?.[CHOREO_LABELS.WORKFLOW_COMPONENT] || componentName,
          projectName:
            run.labels?.[CHOREO_LABELS.WORKFLOW_PROJECT] || projectName,
          namespaceName: run.namespaceName,
          status: run.status,
          createdAt: run.createdAt,
          parameters: run.parameters,
        }));
    },
    {
      refetchInterval: query =>
        hasActiveBuilds(query.state.data) ? POLLING_INTERVAL : false,
    },
  );

  return {
    builds: builds ?? [],
    componentDetails: componentDetails ?? null,
    /**
     * The workflow the entity builds with: the component's workflow, or the
     * agent's spec.workflow. Undefined for one built elsewhere.
     */
    workflow: isAgent
      ? agentWorkflow ?? undefined
      : componentDetails?.componentWorkflow,
    // Gate the card skeleton on the builds fetch (the primary content); the
    // component-details query degrades to null silently and shouldn't hold the
    // whole card on a skeleton.
    loading: buildsLoading,
    isRefetching: buildsRefetching,
    error,
    fetchBuilds: async () => {
      await refetchBuildsQuery();
    },
    fetchComponentDetails: async () => {
      await (isAgent ? refetchAgentWorkflow() : refetchComponentDetails());
    },
  };
}
