import { useApi, discoveryApiRef } from '@backstage/core-plugin-api';
import { openChoreoFetchApiRef } from '@openchoreo/backstage-plugin-react';
import {
  useComponentEntityDetails,
  useOpenChoreoQuery,
} from '@openchoreo/backstage-plugin-react';
import type { ModelsBuild } from '@openchoreo/backstage-plugin-common';

export interface WorkflowRunDetails {
  name: string;
  uuid: string;
  status?: string;
  commit?: string;
  image?: string;
  workflow?: {
    name: string;
    parameters?: Record<string, any>;
  };
  createdAt?: string;
  workloadCr?: string;
  workloadFromSource?: string;
  startedAt?: string;
  completedAt?: string;
}

interface UseWorkflowRunResult {
  workflowRun: WorkflowRunDetails | null;
  loading: boolean;
  /** A background refresh is in flight while data is already on screen. */
  isRefetching: boolean;
  error: Error | null;
  refetch: () => void;
}

/**
 * Hook for fetching workflow run details including parameters
 * @param runName - The name of the workflow run to fetch
 * @param build - The run as the runs list has it. An agent's build run is
 *   read for its agent; any other for the current component entity.
 * @returns Workflow run details, loading state, error, and refetch function
 */
export function useWorkflowRun(
  runName?: string,
  build?: Pick<ModelsBuild, 'agentName' | 'projectName' | 'namespaceName'>,
): UseWorkflowRunResult {
  const discoveryApi = useApi(discoveryApiRef);
  const fetchApi = useApi(openChoreoFetchApiRef);
  const { getEntityDetails } = useComponentEntityDetails();

  const { data, loading, isRefetching, error, refetch } =
    useOpenChoreoQuery<WorkflowRunDetails>(
      ['workflow-run', runName ?? null],
      async () => {
        // The backend checks the run belongs to the component or agent.
        let owner: Record<string, string>;
        let projectName: string;
        let namespaceName: string;
        if (build?.agentName) {
          owner = { agentName: build.agentName };
          projectName = build.projectName;
          namespaceName = build.namespaceName;
        } else {
          const component = await getEntityDetails();
          owner = { componentName: component.componentName };
          projectName = component.projectName;
          namespaceName = component.namespaceName;
        }
        const baseUrl = await discoveryApi.getBaseUrl('openchoreo-ci-backend');
        const params = new URLSearchParams({
          ...owner,
          projectName,
          namespaceName,
          runName: runName as string,
        });

        const response = await fetchApi.fetch(
          `${baseUrl}/workflow-run?${params.toString()}`,
        );

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }

        return (await response.json()) as WorkflowRunDetails;
      },
      { enabled: !!runName },
    );

  return {
    workflowRun: data ?? null,
    loading,
    isRefetching,
    error,
    refetch,
  };
}
