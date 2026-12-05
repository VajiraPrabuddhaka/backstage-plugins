import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { JSONSchema7 } from 'json-schema';
import { EmptyState } from '@backstage/core-components';
import { PageLoader } from '@openchoreo/backstage-design-system';
import { Box } from '@material-ui/core';
import { useApi } from '@backstage/core-plugin-api';
import { useEntity } from '@backstage/plugin-catalog-react';
import { stringifyEntityRef } from '@backstage/catalog-model';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  buildOverridesPath,
  buildReleaseDetailsPath,
  ForbiddenState,
  MINI_ENV_NODE_HEIGHT,
  useEntityPagePath,
  useOpenChoreoMutation,
  useOpenChoreoQuery,
} from '@openchoreo/backstage-plugin-react';
import {
  openChoreoClientApiRef,
  type AgentDeployEnvironment,
} from '../../api/OpenChoreoClientApi';
import { isForbiddenError, getErrorMessage } from '../../utils/errorUtils';
import { useNotification } from '../../hooks';
import { NotificationBanner } from '../Environments/components';
import { NoEnvironmentsEmptyState } from '../Environments/components/NoEnvironmentsEmptyState';
import { getMissingRequiredFields } from '../Environments/overridesUtils';
import { useDeployFlowCanvasStyles } from '../Environments/styles';
import { PipelineDeployCanvas } from '../PipelineDeployCanvas';
import { useAgent } from '../AgentOverview';
import {
  AgentEnvironmentsProvider,
  autoDeployLock,
  type AgentActionKind,
  type AgentDeployVerb,
  type OpenReleasesOptions,
} from './AgentEnvironmentsContext';
import { AgentEnvironmentDetailPanel } from './AgentEnvironmentDetailPanel';
import { AgentMiniEnvironmentNode } from './AgentMiniEnvironmentNode';
import { AgentRemoveDeploymentDialog } from './AgentRemoveDeploymentDialog';
import { AgentReleasesDialog } from './AgentReleasesDialog';
import { AgentSetupCard, AgentSetupDetailPane } from './AgentSetup';
import { agentEnvironmentsQueryKey, agentReleasesQueryKey } from './queryKeys';
import {
  agentBindingChangeOf,
  computeAgentReleaseDrift,
  envResourceName,
  overridesActionFor,
  releaseDeployments,
  releaseMove,
  resolveDefaultAgentSelection,
  type AgentReleaseDriftInfo,
} from './agentEnvironmentUtils';

// An agent tile has Release and Pending rows the default tile height has no
// room for, beside the Promote button.
const AGENT_ENV_NODE_HEIGHT = MINI_ENV_NODE_HEIGHT + 36;

/** Bindings roll out quickly, but a pending one is polled like a Component's. */
const PENDING_POLL_INTERVAL_MS = 10_000;
/** How often to poll while the controller has yet to see a move. */
const SETTLING_POLL_INTERVAL_MS = 2_000;
/** Stop waiting for the controller to see a move after this long. */
const SETTLING_TIMEOUT_MS = 60_000;

/** A binding moved to another release, until the controller sees it. */
interface Settling {
  /** status.observedGeneration of the binding before the move; 0 for none. */
  observedBefore: number;
  since: number;
}

function hasSettled(
  env: AgentDeployEnvironment | undefined,
  entry: Settling,
): boolean {
  if (Date.now() - entry.since > SETTLING_TIMEOUT_MS) return true;
  return (env?.binding?.status?.observedGeneration ?? 0) > entry.observedBefore;
}

function successMessage(
  verb: AgentDeployVerb,
  releaseName: string,
  envLabel: string,
): string {
  switch (verb) {
    case 'promote':
      return `Promoted ${releaseName} to ${envLabel}`;
    case 'rollback':
      return `Rolled ${envLabel} back to ${releaseName}`;
    case 'forward':
      return `Moved ${envLabel} to ${releaseName}`;
    default:
      return `Deployed ${releaseName} to ${envLabel}`;
  }
}

/**
 * Deploy view of the Agent entity's `/environments` tab: the pipeline canvas
 * with a Set up tile and one tile per environment on the left, and the
 * selected tile's detail panel on the right. Built like the Endpoint Deploy
 * tab, with the agent's releases in a dialog that compares them and moves an
 * environment to an earlier or later one.
 */
export const AgentEnvironmentsList = () => {
  // The Component's split view: its right-hand frame has no border, as the
  // detail panel and the Set up pane draw their own, like the Component's.
  const canvasClasses = useDeployFlowCanvasStyles();
  const { entity } = useEntity();
  const client = useApi(openChoreoClientApiRef);
  const notification = useNotification();
  const { showSuccess } = notification;
  const ref = stringifyEntityRef(entity);
  const navigate = useNavigate();
  const location = useLocation();
  const pagePath = useEntityPagePath(entity);

  // A binding read right after it moved to another release still carries
  // the status of the release before, as the API does not return
  // metadata.generation to tell. So an environment the user just moved
  // shows as rolling out until status.observedGeneration passes what it was
  // before the move, which is when the controller has seen it.
  const [settling, setSettling] = useState<Record<string, Settling>>({});
  const isSettling = Object.keys(settling).length > 0;

  const envQuery = useOpenChoreoQuery(
    agentEnvironmentsQueryKey(ref),
    () => client.fetchAgentEnvironmentInfo(entity),
    {
      staleTime: 5_000,
      // Poll while a binding rolls out or waits on its dependencies, and
      // often while the controller has yet to see a move.
      refetchInterval: query => {
        if (isSettling) return SETTLING_POLL_INTERVAL_MS;
        return (query.state.data ?? []).some(
          (e: AgentDeployEnvironment) => e.status === 'NotReady',
        )
          ? PENDING_POLL_INTERVAL_MS
          : false;
      },
    },
  );
  const releasesQuery = useOpenChoreoQuery(
    agentReleasesQueryKey(ref),
    () => client.fetchAgentReleases(entity),
    { staleTime: 10_000 },
  );
  const { data: agent } = useAgent(entity);

  // A save on the overrides page changes the binding as a move does, so the
  // environment shows as rolling out until the controller sees the change.
  // The change comes in the navigation state, which is cleared once read,
  // so a reload of the page does not report it again.
  useEffect(() => {
    const change = agentBindingChangeOf(location.state);
    if (!change) return;
    setSettling(s => ({
      ...s,
      [change.environment]: {
        observedBefore: change.observedBefore,
        since: Date.now(),
      },
    }));
    if (change.message) showSuccess(change.message);
    navigate(`${location.pathname}${location.search}`, {
      replace: true,
      state: null,
    });
  }, [location, navigate, showSuccess]);

  useEffect(() => {
    const data = envQuery.data ?? [];
    setSettling(current => {
      const next = { ...current };
      let changed = false;
      for (const [environment, entry] of Object.entries(current)) {
        const env = data.find(e => envResourceName(e) === environment);
        if (hasSettled(env, entry)) {
          delete next[environment];
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [envQuery.data]);

  const envs = useMemo(
    () =>
      (envQuery.data ?? []).map(env => {
        const entry = settling[envResourceName(env)];
        if (!entry || !env.bindingName || hasSettled(env, entry)) return env;
        return {
          ...env,
          status: 'NotReady' as const,
          statusReason: 'RollingOut',
          statusMessage: `Rolling out ${env.releaseName}`,
        };
      }),
    [envQuery.data, settling],
  );
  const releases = useMemo(
    () => releasesQuery.data ?? [],
    [releasesQuery.data],
  );

  // Keys the Overview cards read the same state from, so they follow a
  // change made here.
  const invalidates = [
    agentEnvironmentsQueryKey(ref),
    ['agent-release-bindings', ref],
    ['agent-bound-releases', ref],
  ];
  const { mutate: moveBinding } = useOpenChoreoMutation(
    (environment: string, releaseName: string) =>
      client.updateAgentReleaseBinding(entity, environment, releaseName),
    { invalidates },
  );
  const { mutate: deleteBinding } = useOpenChoreoMutation(
    (environment: string) =>
      client.deleteAgentReleaseBinding(entity, environment),
    { invalidates },
  );

  const [pendingAction, setPendingAction] = useState<{
    env: string;
    kind: AgentActionKind;
  } | null>(null);
  const [undeployTarget, setUndeployTarget] =
    useState<AgentDeployEnvironment | null>(null);
  const [releasesDialog, setReleasesDialog] = useState<{
    open: boolean;
    options: OpenReleasesOptions;
  }>({ open: false, options: {} });
  const [selectedEnvName, setSelectedEnvNameState] = useState<string | null>(
    null,
  );
  const [selectedSetup, setSelectedSetup] = useState(false);
  const cancelledRef = useRef(false);

  useEffect(() => {
    cancelledRef.current = false;
    return () => {
      cancelledRef.current = true;
    };
  }, []);

  // The right pane shows at most one of the Set up pane and an environment.
  const setSelectedEnvName = useCallback((name: string | null) => {
    setSelectedEnvNameState(name);
    if (name !== null) setSelectedSetup(false);
  }, []);
  const handleSelectSetup = useCallback(() => {
    setSelectedSetup(true);
    setSelectedEnvNameState(null);
  }, []);
  const handleClearSelection = useCallback(() => {
    setSelectedSetup(false);
    setSelectedEnvNameState(null);
  }, []);

  const refetch = useCallback(async () => {
    await Promise.all([envQuery.refetch(), releasesQuery.refetch()]);
  }, [envQuery, releasesQuery]);

  // One-shot guard so the default selection doesn't override the user
  // closing the right pane, which clears the selection.
  const didAutoSelectRef = useRef(false);

  // Drop a selection whose environment disappeared between refreshes.
  useEffect(() => {
    if (selectedEnvName && !envs.some(e => e.name === selectedEnvName)) {
      setSelectedEnvNameState(null);
      didAutoSelectRef.current = false;
    }
  }, [envs, selectedEnvName]);

  // Select a card once the environments have loaded, as the Component and
  // Endpoint Deploy tabs do: the lowest environment the agent runs in, else
  // Set up.
  useEffect(() => {
    if (didAutoSelectRef.current) return;
    if (envQuery.loading || selectedSetup || selectedEnvName !== null) return;
    if (envs.length === 0) return;

    didAutoSelectRef.current = true;
    const selection = resolveDefaultAgentSelection(envs);
    if (selection?.kind === 'env') setSelectedEnvName(selection.name);
    else if (selection?.kind === 'setup') handleSelectSetup();
  }, [
    envs,
    envQuery.loading,
    selectedEnvName,
    selectedSetup,
    setSelectedEnvName,
    handleSelectSetup,
  ]);

  const envLabel = useCallback(
    (environment: string) =>
      envs.find(e => envResourceName(e) === environment)?.name ?? environment,
    [envs],
  );

  /**
   * The required fields of the release's AgentType environment configs that
   * the binding in an environment leaves without a value. A check that fails
   * does not hold a deploy back.
   */
  const missingRequiredOverrides = useCallback(
    async (environment: string, releaseName: string): Promise<string[]> => {
      try {
        const schema = await client.fetchAgentReleaseSchema(
          entity,
          releaseName,
        );
        return getMissingRequiredFields(
          schema.data?.properties?.agentTypeEnvironmentConfigs as
            | JSONSchema7
            | undefined,
          envs.find(e => envResourceName(e) === environment)?.binding?.spec
            ?.agentTypeEnvironmentConfigs,
        );
      } catch {
        return [];
      }
    },
    [client, entity, envs],
  );

  /**
   * Runs a release in an environment. Resolves true when it succeeded. As
   * on the Component Deploy tab, when the binding there would leave required
   * overrides unset, it opens the overrides page instead, which runs the
   * release once they are set.
   */
  const handleDeploy = useCallback(
    async (
      environment: string,
      releaseName: string,
      verb: AgentDeployVerb,
    ): Promise<boolean> => {
      setPendingAction({ env: environment, kind: 'deploy' });
      const missing = await missingRequiredOverrides(environment, releaseName);
      if (cancelledRef.current) return false;
      if (missing.length > 0) {
        setPendingAction(null);
        navigate(
          buildOverridesPath(
            `${pagePath}/environments`,
            environment,
            overridesActionFor(
              envs,
              environment,
              releaseName,
              verb === 'promote',
            ),
          ),
        );
        return false;
      }

      const observedBefore =
        envs.find(e => envResourceName(e) === environment)?.binding?.status
          ?.observedGeneration ?? 0;
      setSettling(s => ({
        ...s,
        [environment]: { observedBefore, since: Date.now() },
      }));
      try {
        await moveBinding(environment, releaseName);
        if (cancelledRef.current) return true;
        notification.showSuccess(
          successMessage(verb, releaseName, envLabel(environment)),
        );
        return true;
      } catch (err: unknown) {
        if (!cancelledRef.current) {
          setSettling(({ [environment]: _failed, ...rest }) => rest);
          notification.showError(
            `Failed to deploy ${releaseName} to ${envLabel(
              environment,
            )}: ${getErrorMessage(err)}`,
          );
        }
        return false;
      } finally {
        if (!cancelledRef.current) setPendingAction(null);
      }
    },
    [
      moveBinding,
      notification,
      envLabel,
      envs,
      missingRequiredOverrides,
      navigate,
      pagePath,
    ],
  );

  const handleUndeployRequest = useCallback(
    (environment: string) => {
      setUndeployTarget(
        envs.find(e => envResourceName(e) === environment) ?? null,
      );
    },
    [envs],
  );

  const handleUndeployConfirm = useCallback(async () => {
    if (!undeployTarget) return;
    const environment = envResourceName(undeployTarget);
    const label = undeployTarget.name;
    setPendingAction({ env: environment, kind: 'undeploy' });
    try {
      await deleteBinding(environment);
      if (cancelledRef.current) return;

      // The binding's finalizer removes the agent's objects before the
      // binding goes away, so wait for it to disappear before reporting.
      const POLL_INTERVAL_MS = 1500;
      const deadline = Date.now() + 15_000;
      let confirmed = false;
      while (Date.now() < deadline && !cancelledRef.current) {
        await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL_MS));
        if (cancelledRef.current) return;
        try {
          const refreshed = await client.fetchAgentEnvironmentInfo(entity);
          const match = refreshed.find(e => envResourceName(e) === environment);
          if (!match?.bindingName) {
            confirmed = true;
            break;
          }
        } catch {
          // A transient failure while the finalizer runs; keep polling.
        }
      }

      if (cancelledRef.current) return;
      setUndeployTarget(null);
      await refetch();
      notification.showSuccess(
        confirmed ? `Undeployed ${label}` : `Removal of ${label} accepted`,
      );
    } catch (err: unknown) {
      if (cancelledRef.current) return;
      notification.showError(
        `Failed to undeploy ${label}: ${getErrorMessage(err)}`,
      );
    } finally {
      if (!cancelledRef.current) setPendingAction(null);
    }
  }, [client, entity, notification, refetch, deleteBinding, undeployTarget]);

  const driftByEnv = useMemo(() => {
    const map = new Map<string, AgentReleaseDriftInfo>();
    for (const env of envs) {
      map.set(env.name, computeAgentReleaseDrift(env, envs));
    }
    return map;
  }, [envs]);

  const deployments = useMemo(() => releaseDeployments(envs), [envs]);

  const handleOpenReleases = useCallback((options?: OpenReleasesOptions) => {
    setReleasesDialog({ open: true, options: options ?? {} });
  }, []);

  const handleOpenRuntime = useCallback(
    (env: AgentDeployEnvironment) => {
      navigate(
        buildReleaseDetailsPath(
          `${pagePath}/environments`,
          envResourceName(env),
        ),
      );
    },
    [navigate, pagePath],
  );
  const handleOpenOverrides = useCallback(
    (env: AgentDeployEnvironment) => {
      navigate(
        buildOverridesPath(`${pagePath}/environments`, envResourceName(env)),
      );
    },
    [navigate, pagePath],
  );
  const handleOpenPlayground = useCallback(
    (env: AgentDeployEnvironment) => {
      navigate(
        `${pagePath}/playground?env=${encodeURIComponent(
          envResourceName(env),
        )}`,
      );
    },
    [navigate, pagePath],
  );

  const autoDeploy = agent?.spec?.autoDeploy ?? false;
  const contextValue = useMemo(
    () => ({
      environments: envs,
      autoDeploy,
      releases,
      releasesLoading: releasesQuery.loading,
      refetch,
      pendingAction,
      driftByEnv,
      onDeploy: handleDeploy,
      onUndeployRequest: handleUndeployRequest,
      onOpenReleases: handleOpenReleases,
      onOpenRuntime: handleOpenRuntime,
      onOpenOverrides: handleOpenOverrides,
      onOpenPlayground: handleOpenPlayground,
    }),
    [
      envs,
      autoDeploy,
      releases,
      releasesQuery.loading,
      refetch,
      pendingAction,
      driftByEnv,
      handleDeploy,
      handleUndeployRequest,
      handleOpenReleases,
      handleOpenRuntime,
      handleOpenOverrides,
      handleOpenPlayground,
    ],
  );

  if (isForbiddenError(envQuery.error)) {
    return (
      <ForbiddenState
        message="You do not have permission to view the environments of this agent."
        minHeight="400px"
      />
    );
  }
  if (envQuery.loading) {
    return <PageLoader />;
  }
  if (envQuery.error) {
    return (
      <EmptyState
        missing="data"
        title="Failed to load environments"
        description={getErrorMessage(envQuery.error)}
      />
    );
  }
  if (envs.length === 0) {
    return <NoEnvironmentsEmptyState />;
  }

  const selectedEnv = envs.find(e => e.name === selectedEnvName) ?? null;
  const dialogTarget = releasesDialog.options.target;

  return (
    <AgentEnvironmentsProvider value={contextValue}>
      <NotificationBanner notification={notification.notification} />
      <Box className={canvasClasses.splitContainer}>
        <PipelineDeployCanvas
          environments={envs}
          selectedEnvName={selectedEnvName}
          selectedSetup={selectedSetup}
          onSelectEnv={setSelectedEnvName}
          onSelectSetup={handleSelectSetup}
          onClearSelection={handleClearSelection}
          testId="agent-deploy-flow-canvas"
          environmentNodeHeight={AGENT_ENV_NODE_HEIGHT}
          renderSetup={selected => <AgentSetupCard selected={selected} />}
          renderEnvironment={(env, selected, onSelect) => (
            <AgentMiniEnvironmentNode
              env={env}
              selected={selected}
              onSelect={onSelect}
            />
          )}
        />
        <Box className={canvasClasses.detailPanelFrame}>
          {selectedSetup ? (
            // The view orders environments by the pipeline, so the first is
            // where a release enters.
            <AgentSetupDetailPane
              firstEnvironment={envs[0]}
              onClose={handleClearSelection}
            />
          ) : (
            <AgentEnvironmentDetailPanel
              env={selectedEnv}
              onClose={() => setSelectedEnvName(null)}
            />
          )}
        </Box>
      </Box>
      <AgentRemoveDeploymentDialog
        open={undeployTarget !== null}
        environmentName={undeployTarget?.name ?? ''}
        isRemoving={
          pendingAction?.kind === 'undeploy' &&
          undeployTarget !== null &&
          pendingAction.env === envResourceName(undeployTarget)
        }
        onCancel={() => setUndeployTarget(null)}
        onConfirm={handleUndeployConfirm}
      />
      <AgentReleasesDialog
        open={releasesDialog.open}
        onClose={() => setReleasesDialog(d => ({ ...d, open: false }))}
        releases={releases}
        loading={releasesQuery.loading}
        deployments={deployments}
        latestRelease={
          agent?.status?.latestRelease?.name ?? envs[0]?.latestRelease
        }
        initialRelease={releasesDialog.options.release}
        initialCompareWith={releasesDialog.options.compareWith}
        target={
          dialogTarget
            ? {
                name: dialogTarget.name,
                resourceName: envResourceName(dialogTarget),
                currentRelease: dialogTarget.releaseName,
                lockedReason: autoDeployLock(
                  { autoDeploy, environments: envs },
                  dialogTarget,
                ),
              }
            : undefined
        }
        isConfirming={
          !!dialogTarget &&
          pendingAction?.kind === 'deploy' &&
          pendingAction.env === envResourceName(dialogTarget)
        }
        onConfirm={async releaseName => {
          if (!dialogTarget) return;
          const move = releaseMove(
            releases,
            dialogTarget.releaseName,
            releaseName,
          );
          let verb: AgentDeployVerb = 'deploy';
          if (dialogTarget.releaseName) {
            verb = move === 'rollback' ? 'rollback' : 'forward';
          }
          const ok = await handleDeploy(
            envResourceName(dialogTarget),
            releaseName,
            verb,
          );
          if (ok && !cancelledRef.current) {
            setReleasesDialog(d => ({ ...d, open: false }));
          }
        }}
      />
    </AgentEnvironmentsProvider>
  );
};
