import { Box, Chip, Typography } from '@material-ui/core';
import { useApi } from '@backstage/core-plugin-api';
import { EntityRefLink } from '@backstage/plugin-catalog-react';
import { stringifyEntityRef, type Entity } from '@backstage/catalog-model';
import { Skeleton } from '@openchoreo/backstage-design-system';
import { RELATION_ROUTED_BY } from '@openchoreo/backstage-plugin-common';
import {
  useOpenChoreoQuery,
  useRelatedEntitiesQuery,
} from '@openchoreo/backstage-plugin-react';
import {
  openChoreoClientApiRef,
  type AgentDeployEnvironment,
  type EndpointEnvironment,
} from '../../api/OpenChoreoClientApi';
import {
  buildUrl,
  describeSecurity,
} from '../Environments/utils/invokeUrlUtils';
import { envResourceName } from '../AgentEnvironments/agentEnvironmentUtils';
import { useAgentOverviewStyles } from '../AgentOverview/styles';
import { CopyableValue, useA2AStyles } from '../AgentA2A';
import { getErrorMessage } from '../../utils/errorUtils';

type Visibility = 'external' | 'internal' | 'namespace' | 'project';

/** Widest first, as a caller looks for the one that reaches it. */
const VISIBILITIES: Array<{ key: Visibility; label: string; reach: string }> = [
  {
    key: 'external',
    label: 'External',
    reach: 'from outside the deployment, the internet included',
  },
  {
    key: 'internal',
    label: 'Internal',
    reach: 'from every namespace of the deployment',
  },
  {
    key: 'namespace',
    label: 'Namespace',
    reach: 'from every project of the namespace in this environment',
  },
  {
    key: 'project',
    label: 'Project',
    reach: 'from the same project in this environment',
  },
];

type EndpointInfo = { envs?: EndpointEnvironment[]; error?: Error };

function EndpointUrls({
  info,
  env,
}: {
  info: EndpointInfo | undefined;
  env: AgentDeployEnvironment;
}) {
  const classes = useA2AStyles();
  if (!info) return <Skeleton variant="rect" height={36} />;
  if (info.error) {
    return (
      <span className={classes.caption}>
        Its URLs could not be read: {getErrorMessage(info.error)}
      </span>
    );
  }
  const here = info.envs?.find(
    e => envResourceName(e) === envResourceName(env),
  );
  if (!here?.bindingName) {
    return <span className={classes.caption}>Not deployed in {env.name}.</span>;
  }
  const urls = VISIBILITIES.flatMap(v => {
    const details = here.urls?.[v.key];
    return details ? [{ ...v, url: buildUrl(details), details }] : [];
  });
  if (urls.length === 0) {
    return <span className={classes.caption}>No URL in {env.name} yet.</span>;
  }
  return (
    <Box display="flex" flexDirection="column" gridGap={8}>
      {urls.map(url => {
        const security = describeSecurity(url.details.security);
        return (
          <Box key={url.key}>
            <CopyableValue
              value={url.url}
              label={`${url.label.toLowerCase()} URL`}
            />
            <span className={classes.caption}>
              {url.label}: reachable {url.reach}
              {security ? `. ${security}.` : '.'}
            </span>
          </Box>
        );
      })}
    </Box>
  );
}

/**
 * The Endpoints that route to an agent, with the URLs each one has in an
 * environment. An Endpoint is how callers that are not in the agent's own
 * project and environment reach it, at the visibility the Endpoint allows.
 */
export const RoutingEndpoints = ({
  entity,
  env,
}: {
  entity: Entity;
  env: AgentDeployEnvironment;
}) => {
  const classes = useAgentOverviewStyles();
  const a2a = useA2AStyles();
  const client = useApi(openChoreoClientApiRef);
  const related = useRelatedEntitiesQuery(entity, {
    type: RELATION_ROUTED_BY,
    kind: 'endpoint',
  });
  const endpoints = related.entities ?? [];
  const refs = endpoints.map(e => stringifyEntityRef(e));

  const infoQuery = useOpenChoreoQuery<EndpointInfo[]>(
    ['agent-routing-endpoints', stringifyEntityRef(entity), refs.join(',')],
    () =>
      Promise.all(
        endpoints.map(endpoint =>
          client
            .fetchEndpointEnvironmentInfo(endpoint)
            .then(envs => ({ envs }))
            .catch((error: Error) => ({ error })),
        ),
      ),
    { enabled: endpoints.length > 0, staleTime: 10_000 },
  );

  if (related.loading) return <Skeleton variant="rect" height={48} />;
  if (related.error) {
    return (
      <Typography className={classes.empty}>
        The Endpoints could not be read: {related.error.message}
      </Typography>
    );
  }
  if (endpoints.length === 0) {
    return (
      <Typography className={classes.empty}>
        No Endpoint routes to this agent. An Endpoint gives callers from other
        projects or outside the deployment a way in, at the visibility it
        allows.
      </Typography>
    );
  }

  return (
    <Box>
      {endpoints.map((endpoint, index) => {
        const visibility =
          (endpoint.spec as { visibility?: string[] } | undefined)
            ?.visibility ?? [];
        return (
          <Box key={refs[index]} className={classes.volume}>
            <Box className={classes.volumeHeader}>
              <Typography variant="body2" component="span">
                <EntityRefLink entityRef={endpoint} />
              </Typography>
              {visibility.map(v => (
                <Chip
                  key={v}
                  size="small"
                  variant="outlined"
                  label={v}
                  className={a2a.chip}
                />
              ))}
            </Box>
            <EndpointUrls info={infoQuery.data?.[index]} env={env} />
          </Box>
        );
      })}
    </Box>
  );
};
