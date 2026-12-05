import { useState, useCallback, useEffect, useMemo } from 'react';
import { useApi, discoveryApiRef } from '@backstage/core-plugin-api';
import { openChoreoFetchApiRef } from '@openchoreo/backstage-plugin-react';
import { ResponseErrorPanel, EmptyState } from '@backstage/core-components';
import {
  Typography,
  Button,
  Box,
  CircularProgress,
  Tooltip,
} from '@material-ui/core';
import PlayArrowIcon from '@material-ui/icons/PlayArrow';
import SettingsIcon from '@material-ui/icons/SettingsOutlined';
import ListAltOutlinedIcon from '@material-ui/icons/ListAltOutlined';
import EditIcon from '@material-ui/icons/Edit';
import {
  VerticalTabNav,
  TabItemData,
  SplitButton,
  PageLoader,
} from '@openchoreo/backstage-design-system';
import type { SplitButtonOption } from '@openchoreo/backstage-design-system';
import { WorkflowConfigPage } from '../WorkflowConfigPage';
import { WorkflowRunDetailsPage } from '../WorkflowRunDetailsPage';
import { RunsTab } from '../RunsTab';
import { OverviewTab } from '../OverviewTab';
import { BuildWithParamsDialog } from '../BuildWithParamsDialog';
import {
  useWorkflowData,
  useWorkflowRouting,
  useWorkflowRetention,
  useReleaseLineWorkflowParameters,
} from '../../hooks';
import type { ModelsBuild } from '@openchoreo/backstage-plugin-common';
import {
  CHOREO_LABELS,
  CHOREO_ANNOTATIONS,
  filterEmptyObjectProperties,
} from '@openchoreo/backstage-plugin-common';
import {
  useComponentEntityDetails,
  useBuildPermission,
  useOpenChoreoMutation,
  ForbiddenState,
  BuildFailureNotifierSlot,
  useReleaseLine,
  triggerReleaseLineBuild,
} from '@openchoreo/backstage-plugin-react';
import { useEntity } from '@backstage/plugin-catalog-react';
import { openChoreoCiClientApiRef } from '../../api/OpenChoreoCiClientApi';
import { walkSchemaForGitFields } from '../../utils/schemaExtensions';
import { agentEntityDetails, isAgentEntity } from '../../utils/buildOwner';
import type { GitFieldMapping } from '../../utils/schemaExtensions';
import { useStyles } from './styles';

/**
 * Unwrap the "parameters" wrapper from the API schema.
 */
function unwrapParametersSchema(schema: any): any {
  const innerParams = schema?.properties?.parameters;
  if (
    innerParams &&
    typeof innerParams === 'object' &&
    innerParams.properties
  ) {
    return {
      ...schema,
      ...innerParams,
      properties: innerParams.properties,
    };
  }
  return schema;
}

export const Workflows = () => {
  const classes = useStyles();
  const discoveryApi = useApi(discoveryApiRef);
  const fetchApi = useApi(openChoreoFetchApiRef);
  const { entity } = useEntity();
  const client = useApi(openChoreoCiClientApiRef);
  const { getEntityDetails } = useComponentEntityDetails();

  // URL-based routing
  const {
    state: routingState,
    setTab,
    setRunDetailsTab,
    navigateToList,
    navigateToConfig,
    navigateToRunDetails,
  } = useWorkflowRouting();

  // Dialog state
  const [isParamsDialogOpen, setIsParamsDialogOpen] = useState(false);

  // Git field mapping detected from workflow schema extensions
  const [gitFieldMapping, setGitFieldMapping] = useState<GitFieldMapping>({});

  // An Agent is built from its own spec.workflow as it is: one Build button,
  // no custom parameters, and its configuration is edited on the Agent.
  const isAgent = isAgentEntity(entity);

  // Data fetching hook
  const workflowData = useWorkflowData();
  const componentWorkflow = workflowData.workflow;
  const effectiveWorkflowParameters = useReleaseLineWorkflowParameters(
    componentWorkflow?.parameters,
  );
  const { releaseLine } = useReleaseLine();

  // Check if the component or agent has a workflow
  const hasWorkflow = !!componentWorkflow;

  // Fetch workflow schema and detect git field mapping from extensions
  const workflowName = componentWorkflow?.name;
  const workflowKind = componentWorkflow?.kind;
  const entityNamespace =
    entity.metadata.annotations?.[CHOREO_ANNOTATIONS.NAMESPACE];

  // Trigger-build permission, scoped to the component's workflow so ABAC
  // `resource.workflow` CEL constraints are honored.
  const {
    canBuild,
    canView,
    triggerLoading: permissionLoading,
    viewLoading,
    triggerBuildDeniedTooltip: deniedTooltip,
    viewPermissionName,
  } = useBuildPermission(
    workflowName ? { name: workflowName, kind: workflowKind } : undefined,
  );

  // Fetch workflow retention TTL from catalog entity
  const retentionTtl = useWorkflowRetention(
    workflowName,
    workflowKind,
    entityNamespace,
  );
  useEffect(() => {
    let ignore = false;

    const detectGitFields = async () => {
      if (!workflowName) {
        setGitFieldMapping({});
        return;
      }

      try {
        const namespace =
          entity.metadata.annotations?.[CHOREO_ANNOTATIONS.NAMESPACE];
        if (!namespace) {
          setGitFieldMapping({});
          return;
        }

        const schemaResponse = await client.fetchWorkflowSchema(
          namespace,
          workflowName,
          workflowKind,
        );

        if (ignore) return;

        const rawSchema = (
          schemaResponse.success !== undefined && schemaResponse.data
            ? schemaResponse.data
            : schemaResponse
        ) as any;

        if (!rawSchema || typeof rawSchema !== 'object') {
          setGitFieldMapping({});
          return;
        }

        const cleaned = filterEmptyObjectProperties(rawSchema);
        const unwrapped = unwrapParametersSchema(cleaned);

        if (unwrapped?.properties) {
          setGitFieldMapping(walkSchemaForGitFields(unwrapped.properties, ''));
        } else {
          setGitFieldMapping({});
        }
      } catch {
        if (!ignore) {
          setGitFieldMapping({});
        }
      }
    };

    detectGitFields();
    return () => {
      ignore = true;
    };
  }, [workflowName, workflowKind, entity, client]);

  // Find run by ID for run-details view
  const selectedRun = useMemo(() => {
    if (routingState.view !== 'run-details' || !routingState.runId) {
      return undefined;
    }
    return workflowData.builds.find(build => build.name === routingState.runId);
  }, [routingState.view, routingState.runId, workflowData.builds]);

  // Mutation for triggering a workflow with default parameters. Refreshes the
  // builds list on success (replacing the manual post-POST fetchBuilds()).
  const triggerWorkflowOp = useOpenChoreoMutation(
    useCallback(async () => {
      if (isAgent) {
        // The API runs the agent's spec.workflow with the Agent's parameters.
        const { agentName, namespaceName } = agentEntityDetails(entity);
        const ciBaseUrl = await discoveryApi.getBaseUrl(
          'openchoreo-ci-backend',
        );
        const response = await fetchApi.fetch(`${ciBaseUrl}/agent-builds`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ namespaceName, agentName }),
        });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
        return;
      }

      const { componentName, projectName, namespaceName } =
        await getEntityDetails();
      const baseUrl = await discoveryApi.getBaseUrl(
        'openchoreo-workflows-backend',
      );

      const workflow = workflowData.workflow;
      if (!workflow?.name) {
        throw new Error('No workflow configured for this component');
      }

      // A release line build goes through the component's workflow-run API,
      // which applies the line's workflow parameter overrides.
      if (releaseLine) {
        await triggerReleaseLineBuild(discoveryApi, fetchApi, {
          componentName,
          namespaceName,
          releaseLine,
        });
        return;
      }

      const parameters = workflow.parameters
        ? JSON.parse(JSON.stringify(workflow.parameters))
        : {};

      const response = await fetchApi.fetch(
        `${baseUrl}/workflow-runs?namespaceName=${encodeURIComponent(
          namespaceName,
        )}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            workflowName: workflow.name,
            workflowKind: workflow.kind ?? 'Workflow',
            workflowRunName: `${componentName}-${Date.now()}`,
            parameters,
            labels: {
              [CHOREO_LABELS.WORKFLOW_PROJECT]: projectName,
              [CHOREO_LABELS.WORKFLOW_COMPONENT]: componentName,
            },
          }),
        },
      );

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
    }, [
      discoveryApi,
      fetchApi,
      getEntityDetails,
      workflowData,
      releaseLine,
      isAgent,
      entity,
    ]),
    { onSuccess: () => workflowData.fetchBuilds() },
  );

  // Mutation for triggering a workflow with custom parameters.
  const triggerWithParamsOp = useOpenChoreoMutation(
    useCallback(
      async (customParameters: Record<string, unknown>) => {
        const { componentName, projectName, namespaceName } =
          await getEntityDetails();
        const baseUrl = await discoveryApi.getBaseUrl(
          'openchoreo-workflows-backend',
        );

        const workflow = workflowData.workflow;
        if (!workflow?.name) {
          throw new Error('No workflow configured for this component');
        }

        const response = await fetchApi.fetch(
          `${baseUrl}/workflow-runs?namespaceName=${encodeURIComponent(
            namespaceName,
          )}`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              workflowName: workflow.name,
              workflowKind: workflow.kind ?? 'Workflow',
              workflowRunName: `${componentName}-${Date.now()}`,
              parameters: customParameters,
              labels: {
                [CHOREO_LABELS.WORKFLOW_PROJECT]: projectName,
                [CHOREO_LABELS.WORKFLOW_COMPONENT]: componentName,
                ...(releaseLine
                  ? { [CHOREO_LABELS.WORKFLOW_RELEASE_LINE]: releaseLine }
                  : {}),
              },
            }),
          },
        );

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
      },
      [discoveryApi, fetchApi, getEntityDetails, workflowData, releaseLine],
    ),
    { onSuccess: () => workflowData.fetchBuilds() },
  );

  const refreshOp = useOpenChoreoMutation(workflowData.fetchBuilds);

  // Navigation handlers
  const handleBack = useCallback(() => {
    navigateToList();
  }, [navigateToList]);

  const handleOpenConfig = useCallback(() => {
    navigateToConfig();
  }, [navigateToConfig]);

  const handleOpenRunDetails = useCallback(
    (run: ModelsBuild) => {
      if (run.name) {
        navigateToRunDetails(run.name);
      }
    },
    [navigateToRunDetails],
  );

  const handleOpenParamsDialog = useCallback(() => {
    setIsParamsDialogOpen(true);
  }, []);

  const handleCloseParamsDialog = useCallback(() => {
    setIsParamsDialogOpen(false);
  }, []);

  const handleTriggerWithParams = useCallback(
    async (parameters: Record<string, unknown>) => {
      await triggerWithParamsOp.mutate(parameters);
    },
    [triggerWithParamsOp],
  );

  // Split button options for the build action
  const buildOptions = useMemo<SplitButtonOption[]>(
    () => [
      {
        key: 'build-latest',
        label: 'Build Latest',
        icon: <PlayArrowIcon />,
      },
      {
        key: 'build-custom',
        label: 'Build with Custom Parameters',
        icon: <PlayArrowIcon />,
      },
    ],
    [],
  );

  const handleBuildAction = useCallback(
    (key: string) => {
      if (key === 'build-latest') {
        triggerWorkflowOp.mutate();
      } else if (key === 'build-custom') {
        handleOpenParamsDialog();
      }
    },
    [triggerWorkflowOp, handleOpenParamsDialog],
  );

  // Tab configuration
  const tabs = useMemo<TabItemData[]>(
    () => [
      {
        id: 'runs',
        label: 'Runs',
        icon: <ListAltOutlinedIcon fontSize="small" />,
        count: workflowData.builds.length,
      },
      {
        id: 'configurations',
        label: 'Configurations',
        icon: <SettingsIcon fontSize="small" />,
      },
    ],
    [workflowData.builds.length],
  );

  const renderTabContent = () => {
    switch (routingState.tab) {
      case 'runs':
        return (
          <RunsTab
            builds={workflowData.builds}
            loading={workflowData.loading}
            isRefreshing={refreshOp.isLoading}
            onRefresh={() => refreshOp.mutate()}
            onRowClick={handleOpenRunDetails}
            gitFieldMapping={gitFieldMapping}
            retentionTtl={retentionTtl}
          />
        );
      case 'configurations':
        return (
          <OverviewTab
            workflow={
              componentWorkflow && {
                ...componentWorkflow,
                parameters: effectiveWorkflowParameters,
              }
            }
          />
        );
      default:
        return null;
    }
  };

  // Loading state
  if (workflowData.loading) {
    return <PageLoader />;
  }

  // Error state
  if (workflowData.error) {
    return <ResponseErrorPanel error={workflowData.error} />;
  }

  // No workflow state (from-image component, or an agent whose workload is
  // set on the Agent)
  if (!hasWorkflow) {
    return (
      <EmptyState
        missing="data"
        title="Workflows Not Available"
        description={
          isAgent
            ? 'This agent has no build workflow (spec.workflow): its workload is set on the Agent. Workflows are only supported for agents built from source code.'
            : 'This component uses pre-built container images. Workflows are only supported for components built from source code.'
        }
      />
    );
  }

  if (!canView && !viewLoading) {
    return (
      <ForbiddenState
        message={`You do not have permission to view workflows of this ${
          isAgent ? 'agent' : 'component'
        }.`}
        permissionName={viewPermissionName}
        variant="fullpage"
      />
    );
  }

  // Config page view; an agent's workflow is edited on the Agent itself.
  if (routingState.view === 'config' && componentWorkflow && !isAgent) {
    return (
      <WorkflowConfigPage
        workflowName={componentWorkflow.name || ''}
        workflowKind={componentWorkflow.kind}
        parameters={componentWorkflow.parameters || null}
        onBack={handleBack}
        onSaved={() => {
          workflowData.fetchComponentDetails();
        }}
      />
    );
  }

  // Run details page view
  if (routingState.view === 'run-details') {
    // Run not found
    if (!selectedRun) {
      return (
        <Box className={classes.notFoundContainer}>
          <Typography variant="h6" gutterBottom>
            Run Not Found
          </Typography>
          <Typography variant="body2" color="textSecondary" gutterBottom>
            The workflow run "{routingState.runId}" could not be found.
          </Typography>
          <Button variant="outlined" onClick={handleBack}>
            Back to Workflows
          </Button>
        </Box>
      );
    }

    return (
      <>
        {/* Assistant prompt for a failed run — the URL-run targeting in the
            notifier needs it mounted on /run/<name> pages too. The
            assistant reads component builds only. */}
        {!isAgent && <BuildFailureNotifierSlot />}
        <WorkflowRunDetailsPage
          run={selectedRun}
          onBack={handleBack}
          initialTab={routingState.runDetailsTab}
          onTabChange={tab => setRunDetailsTab(tab)}
          gitFieldMapping={gitFieldMapping}
        />
      </>
    );
  }

  // Main list view with vertical tabs
  const buildDisabled =
    triggerWorkflowOp.isLoading ||
    !componentWorkflow ||
    permissionLoading ||
    !canBuild;

  let buildAction: JSX.Element;
  if (isAgent) {
    buildAction = (
      <Tooltip title={deniedTooltip} disableHoverListener={!deniedTooltip}>
        <span>
          <Button
            variant="contained"
            color="primary"
            onClick={() => triggerWorkflowOp.mutate()}
            disabled={buildDisabled}
            startIcon={
              triggerWorkflowOp.isLoading ? (
                <CircularProgress size={16} color="inherit" />
              ) : (
                <PlayArrowIcon />
              )
            }
          >
            Build
          </Button>
        </span>
      </Tooltip>
    );
  } else {
    buildAction = (
      <SplitButton
        options={buildOptions}
        onClick={handleBuildAction}
        disabled={buildDisabled}
        loading={triggerWorkflowOp.isLoading}
        loadingIcon={<CircularProgress size={16} />}
        tooltip={deniedTooltip}
      />
    );
  }

  return (
    <Box className={classes.container}>
      {!isAgent && <BuildFailureNotifierSlot />}
      <Box className={classes.header}>
        <Typography variant="h5" className={classes.headerTitle}>
          Workflows
        </Typography>
        <Box className={classes.headerActions}>
          {routingState.tab === 'runs' ? (
            buildAction
          ) : (
            <>
              {componentWorkflow && !isAgent && (
                <Button
                  variant="contained"
                  color="primary"
                  onClick={handleOpenConfig}
                  startIcon={<EditIcon />}
                >
                  Edit Configurations
                </Button>
              )}
            </>
          )}
        </Box>
      </Box>

      <VerticalTabNav
        tabs={tabs}
        activeTabId={routingState.tab}
        onChange={tabId => setTab(tabId as 'runs' | 'configurations')}
      >
        {renderTabContent()}
      </VerticalTabNav>

      <BuildWithParamsDialog
        open={isParamsDialogOpen}
        onClose={handleCloseParamsDialog}
        onTrigger={handleTriggerWithParams}
        isLoading={triggerWithParamsOp.isLoading}
        workflowName={componentWorkflow?.name || ''}
        workflowKind={componentWorkflow?.kind}
        currentParameters={componentWorkflow?.parameters || null}
      />
    </Box>
  );
};
