import { useCallback, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Box, Button, CircularProgress, Typography } from '@material-ui/core';
import { makeStyles } from '@material-ui/core/styles';
import { useApi } from '@backstage/core-plugin-api';
import { useEntity } from '@backstage/plugin-catalog-react';
import { stringifyEntityRef } from '@backstage/catalog-model';
import { CHOREO_ANNOTATIONS } from '@openchoreo/backstage-plugin-common';
import {
  DetailPageLayout,
  useEntityPagePath,
  useOpenChoreoQuery,
} from '@openchoreo/backstage-plugin-react';
import { openChoreoClientApiRef } from '../../api/OpenChoreoClientApi';
import { getErrorMessage, isForbiddenError } from '../../utils/errorUtils';
import { ResourceTreeView } from '../Environments/ReleaseDataRenderer/ResourceTreeView';
import type { ResourceTreeData } from '../Environments/ReleaseDataRenderer';
import { agentEnvironmentsQueryKey } from './queryKeys';
import { envResourceName } from './agentEnvironmentUtils';

// As the Component's release details page polls its tree.
const POLL_INTERVAL_MS = 10_000;

const FORBIDDEN_MESSAGE =
  'You do not have permission to view release details. Contact your administrator.';

const useStyles = makeStyles(theme => ({
  loadingContainer: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: theme.spacing(4),
    gap: theme.spacing(2),
    minHeight: '300px',
  },
  errorContainer: {
    padding: theme.spacing(3),
    backgroundColor: theme.palette.error.light,
    borderRadius: theme.shape.borderRadius,
    color: theme.palette.error.dark,
  },
  errorTitle: {
    fontWeight: 600,
    marginBottom: theme.spacing(1),
  },
  emptyContainer: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: theme.spacing(4),
    minHeight: '300px',
  },
}));

/**
 * The runtime of an agent in one environment, at the Deploy tab's
 * `/release/:envName`: the Kubernetes objects its binding deployed as a tree,
 * with the events of each object and the logs of its pods. It reuses the
 * Component's tree, events and logs views, read through the agent binding's
 * own routes.
 */
export const AgentReleaseDetailsPage = () => {
  const classes = useStyles();
  const { envName = '' } = useParams<{ envName: string }>();
  const { entity } = useEntity();
  const client = useApi(openChoreoClientApiRef);
  const navigate = useNavigate();
  const pagePath = useEntityPagePath(entity);
  const ref = stringifyEntityRef(entity);
  const namespaceName =
    entity.metadata.annotations?.[CHOREO_ANNOTATIONS.NAMESPACE] ?? '';
  const [refreshing, setRefreshing] = useState(false);

  const envQuery = useOpenChoreoQuery(
    agentEnvironmentsQueryKey(ref),
    () => client.fetchAgentEnvironmentInfo(entity),
    { staleTime: 5_000, refetchInterval: POLL_INTERVAL_MS },
  );
  const wanted = decodeURIComponent(envName).toLowerCase();
  const env = envQuery.data?.find(
    e => envResourceName(e).toLowerCase() === wanted,
  );
  const bindingName = env?.bindingName;

  const treeQuery = useOpenChoreoQuery<ResourceTreeData>(
    ['agent-resource-tree', ref, bindingName ?? ''],
    () =>
      client.fetchResourceTree(
        namespaceName,
        bindingName!,
        'AgentReleaseBinding',
      ),
    {
      enabled: !!bindingName && !!namespaceName,
      refetchInterval: POLL_INTERVAL_MS,
    },
  );

  const back = () => navigate(`${pagePath}/environments`);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([envQuery.refetch(), treeQuery.refetch()]);
    } finally {
      setRefreshing(false);
    }
  }, [envQuery, treeQuery]);

  const error = envQuery.error ?? treeQuery.error;
  const loading = envQuery.loading || (!!bindingName && treeQuery.loading);

  let body;
  if (loading) {
    body = (
      <Box className={classes.loadingContainer}>
        <CircularProgress />
        <Typography variant="body2" color="textSecondary">
          Loading release details...
        </Typography>
      </Box>
    );
  } else if (error) {
    body = (
      <Box className={classes.errorContainer}>
        <Typography className={classes.errorTitle}>
          Error Loading Release
        </Typography>
        <Typography variant="body2">
          {isForbiddenError(error) ? FORBIDDEN_MESSAGE : getErrorMessage(error)}
        </Typography>
      </Box>
    );
  } else if (!env) {
    body = (
      <Box className={classes.emptyContainer}>
        <Typography variant="h6" gutterBottom>
          Environment Not Found
        </Typography>
        <Typography variant="body2" color="textSecondary">
          The environment "{decodeURIComponent(envName)}" could not be found.
        </Typography>
      </Box>
    );
  } else if (!bindingName || !env.binding) {
    body = (
      <Box className={classes.emptyContainer}>
        <Typography variant="body2" color="textSecondary">
          No release data available for this environment
        </Typography>
      </Box>
    );
  } else {
    body = (
      <ResourceTreeView
        resourceTreeData={treeQuery.data ?? { renderedReleases: [] }}
        releaseBindingData={env.binding as unknown as Record<string, unknown>}
        namespaceName={namespaceName}
        releaseBindingName={bindingName}
        bindingKind="AgentReleaseBinding"
        onRefresh={refresh}
        isRefreshing={refreshing}
      />
    );
  }

  return (
    <DetailPageLayout
      title="Release Details"
      subtitle={env?.name ?? decodeURIComponent(envName)}
      onBack={back}
      actions={
        error ? (
          <Button
            onClick={() => void refresh()}
            color="primary"
            variant="outlined"
          >
            Retry
          </Button>
        ) : undefined
      }
    >
      {body}
    </DetailPageLayout>
  );
};
