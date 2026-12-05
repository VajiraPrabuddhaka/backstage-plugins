import { useCallback, useMemo, useRef } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Box, Button, Typography } from '@material-ui/core';
import { useApi } from '@backstage/core-plugin-api';
import { useEntity } from '@backstage/plugin-catalog-react';
import { stringifyEntityRef } from '@backstage/catalog-model';
import { PageLoader } from '@openchoreo/backstage-design-system';
import {
  deserializePendingAction,
  ForbiddenState,
  useEntityPagePath,
  useOpenChoreoQuery,
} from '@openchoreo/backstage-plugin-react';
import {
  openChoreoClientApiRef,
  type AgentDeployEnvironment,
} from '../../api/OpenChoreoClientApi';
import { getErrorMessage, isForbiddenError } from '../../utils/errorUtils';
import { EnvironmentOverridesPage } from '../Environments/EnvironmentOverridesPage';
import type { Environment, PendingAction } from '../Environments/types';
import { agentEnvironmentsQueryKey } from './queryKeys';
import {
  envResourceName,
  type AgentBindingChange,
} from './agentEnvironmentUtils';
import { useAgentOverridesAdapter } from './useAgentOverridesAdapter';

/** The environment as the overrides page reads it. */
function toOverridesEnvironment(env: AgentDeployEnvironment): Environment {
  return {
    uid: env.uid,
    name: env.name,
    resourceName: envResourceName(env),
    bindingName: env.bindingName,
    dataPlaneRef: env.dataPlaneRef,
    dataPlaneKind: env.dataPlaneKind,
    deployment: {
      status: env.status,
      statusReason: env.statusReason,
      statusMessage: env.statusMessage,
      lastDeployed: env.lastDeployed,
      releaseName: env.releaseName,
    },
    endpoints: [],
    promotionTargets: env.promotionTargets,
  };
}

/**
 * The overrides of an agent in one environment, at the Deploy tab's
 * `/overrides/:envName`: the Component's overrides page, reading and saving
 * the agent's AgentReleaseBinding. With a deploy or promote in the query, as
 * when the deploy view finds required overrides missing, saving also runs
 * the release there.
 */
export const AgentEnvironmentOverrides = () => {
  const { envName = '' } = useParams<{ envName: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { entity } = useEntity();
  const client = useApi(openChoreoClientApiRef);
  const pagePath = useEntityPagePath(entity);
  const ref = stringifyEntityRef(entity);

  const pendingAction = useMemo(
    () => deserializePendingAction(searchParams),
    [searchParams],
  );
  const activeTab = searchParams.get('tab') || '';
  // A default tab replaces the history entry; a tab the user picks adds one.
  const handleTabChange = useCallback(
    (tabId: string, replace = false) => {
      const next = new URLSearchParams(searchParams);
      if (tabId) {
        next.set('tab', tabId);
      } else {
        next.delete('tab');
      }
      navigate(`?${next.toString()}`, { replace });
    },
    [searchParams, navigate],
  );

  const envQuery = useOpenChoreoQuery(
    agentEnvironmentsQueryKey(ref),
    () => client.fetchAgentEnvironmentInfo(entity),
    { staleTime: 5_000 },
  );
  const wanted = decodeURIComponent(envName);
  const agentEnv = envQuery.data?.find(
    e =>
      envResourceName(e).toLowerCase() === wanted.toLowerCase() ||
      e.name.toLowerCase() === wanted.toLowerCase(),
  );
  const environment = useMemo<Environment | undefined>(() => {
    if (agentEnv) return toOverridesEnvironment(agentEnv);
    // As on the Component page, a deploy or promote can name an environment
    // the view does not list.
    if (pendingAction) {
      return {
        name: wanted,
        deployment: { releaseName: pendingAction.releaseName },
        endpoints: [],
      };
    }
    return undefined;
  }, [agentEnv, pendingAction, wanted]);

  const environmentName =
    environment?.resourceName || environment?.name || wanted;
  const adapter = useAgentOverridesAdapter(
    entity,
    environmentName,
    pendingAction?.releaseName || environment?.deployment.releaseName,
  );

  const observedBefore = agentEnv?.binding?.status?.observedGeneration ?? 0;
  const saved = useRef(false);
  const backToList = (change?: AgentBindingChange) =>
    navigate(
      `${pagePath}/environments`,
      change ? { state: { agentBindingChange: change } } : undefined,
    );
  const handleBack = () =>
    backToList(
      saved.current
        ? { environment: environmentName, observedBefore }
        : undefined,
    );
  const handlePendingActionComplete = async (action: PendingAction) => {
    const verb = action.type === 'promote' ? 'Promoted' : 'Deployed';
    backToList({
      environment: environmentName,
      observedBefore,
      message: `${verb} ${action.releaseName} to ${action.targetEnvironment}`,
    });
  };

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
  if (!environment) {
    return (
      <Box
        display="flex"
        flexDirection="column"
        alignItems="center"
        justifyContent="center"
        minHeight={300}
        p={4}
      >
        <Typography variant="h6" gutterBottom>
          {envQuery.error
            ? 'Failed to load environments'
            : 'Environment Not Found'}
        </Typography>
        <Typography variant="body2" color="textSecondary" gutterBottom>
          {envQuery.error
            ? getErrorMessage(envQuery.error)
            : `The environment "${wanted}" could not be found.`}
        </Typography>
        <Button variant="outlined" onClick={() => backToList()}>
          Back to Environments
        </Button>
      </Box>
    );
  }

  return (
    <EnvironmentOverridesPage
      environment={environment}
      adapter={adapter}
      onBack={handleBack}
      onSaved={() => {
        saved.current = true;
      }}
      pendingAction={pendingAction}
      onPendingActionComplete={handlePendingActionComplete}
      initialTab={activeTab}
      onTabChange={handleTabChange}
    />
  );
};
