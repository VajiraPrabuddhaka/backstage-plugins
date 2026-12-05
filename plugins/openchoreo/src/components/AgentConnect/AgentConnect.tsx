import { useMemo, type ReactNode } from 'react';
import {
  Box,
  Button,
  Grid,
  IconButton,
  Tab,
  Tabs,
  Tooltip,
  Typography,
} from '@material-ui/core';
import ChatOutlinedIcon from '@material-ui/icons/ChatOutlined';
import CheckCircleIcon from '@material-ui/icons/CheckCircleOutlined';
import CloudOffIcon from '@material-ui/icons/CloudOff';
import ErrorIcon from '@material-ui/icons/ErrorOutlined';
import RefreshIcon from '@material-ui/icons/Refresh';
import WarningIcon from '@material-ui/icons/ReportProblemOutlined';
import { Link as RouterLink } from 'react-router-dom';
import { EmptyState } from '@backstage/core-components';
import { useApi } from '@backstage/core-plugin-api';
import { useEntity } from '@backstage/plugin-catalog-react';
import { stringifyEntityRef, type Entity } from '@backstage/catalog-model';
import {
  Card,
  PageLoader,
  Skeleton,
  StatusBadge,
  YamlViewer,
} from '@openchoreo/backstage-design-system';
import { CHOREO_ANNOTATIONS } from '@openchoreo/backstage-plugin-common';
import {
  ForbiddenState,
  useAgentInvokePermission,
  useEntityPagePath,
  useOpenChoreoQuery,
  useQueryParams,
} from '@openchoreo/backstage-plugin-react';
import {
  openChoreoClientApiRef,
  type A2AAgentCard,
  type AgentDeployEnvironment,
} from '../../api/OpenChoreoClientApi';
import { getErrorMessage, isForbiddenError } from '../../utils/errorUtils';
import { NoEnvironmentsEmptyState } from '../Environments/components/NoEnvironmentsEmptyState';
import { useOverviewCardStyles } from '../Environments/OverviewCard/styles';
import { useAgentOverviewStyles } from '../AgentOverview/styles';
import {
  deriveAgentEnvBadgeStatus,
  envResourceName,
} from '../AgentEnvironments/agentEnvironmentUtils';
import {
  agentEnvironmentsQueryKey,
  agentReleasesQueryKey,
} from '../AgentEnvironments/queryKeys';
import {
  AgentCardView,
  CodeBlock,
  CopyButton,
  CopyableValue,
  Notice,
  buildCurlExample,
  describeA2AError,
  detectA2AProtocol,
  protocolLabel,
  useA2AStyles,
  useAgentCard,
  A2A_METHODS,
} from '../AgentA2A';
import { RoutingEndpoints } from './RoutingEndpoints';
import {
  a2aEndpointName,
  a2aEndpointOf,
  a2aEnvVarName,
  a2aToolSnippet,
  agentCardUrl,
  jsonRpcUrl,
  selectEnvironment,
  type A2AEndpoint,
} from './connectUtils';

/** The message the curl example sends. */
const CURL_EXAMPLE_TEXT = 'In one sentence, what can you help with?';

function EnvStatusIcon({ env }: { env: AgentDeployEnvironment }) {
  const classes = useOverviewCardStyles();
  const status = deriveAgentEnvBadgeStatus(env);
  const style = { fontSize: 16 };
  if (status === 'active') {
    return (
      <CheckCircleIcon
        style={style}
        className={classes.statusIconReady}
        aria-label="Ready"
      />
    );
  }
  if (status === 'pending') {
    return (
      <WarningIcon
        style={style}
        className={classes.statusIconWarning}
        aria-label="Not ready"
      />
    );
  }
  if (status === 'failed') {
    return (
      <ErrorIcon
        style={style}
        className={classes.statusIconError}
        aria-label="Failed"
      />
    );
  }
  return (
    <CloudOffIcon
      style={style}
      className={classes.statusIconDefault}
      aria-label="Not deployed"
    />
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const classes = useAgentOverviewStyles();
  return (
    <Box className={classes.section} component="section">
      <Typography className={classes.sectionTitle} component="h3">
        {title}
      </Typography>
      {children}
    </Box>
  );
}

/** The agent card of the agent in an environment, read through the proxy. */
function AgentCardSection({
  env,
  permission,
  card,
  loading,
  error,
  onRetry,
}: {
  env: AgentDeployEnvironment;
  permission: ReturnType<typeof useAgentInvokePermission>;
  card?: A2AAgentCard;
  loading: boolean;
  error: Error | null;
  onRetry: () => void;
}) {
  if (permission.loading || loading) {
    return <Skeleton variant="rect" height={160} />;
  }
  if (!permission.canInvoke) {
    return (
      <Notice severity="error" title="No permission to invoke the agent">
        You do not have permission to talk to this agent in {env.name}. Reading
        its agent card needs the agent:invoke action on the agent.
      </Notice>
    );
  }
  if (error) {
    const view = describeA2AError(error, env.name);
    return (
      <Notice
        severity={view.kind === 'unreachable' ? 'warning' : 'error'}
        title={view.title}
        action={
          <Button size="small" onClick={onRetry}>
            Retry
          </Button>
        }
      >
        {view.message}
      </Notice>
    );
  }
  if (!card) return null;
  return <AgentCardView card={card} />;
}

/** How to reach the agent in one environment. */
function EnvironmentConnect({
  entity,
  env,
  project,
}: {
  entity: Entity;
  env: AgentDeployEnvironment;
  project: string;
}) {
  const classes = useAgentOverviewStyles();
  const cardClasses = useOverviewCardStyles();
  const a2aClasses = useA2AStyles();
  const pagePath = useEntityPagePath(entity);
  const endpoint: A2AEndpoint | undefined = a2aEndpointOf(env);
  const environment = envResourceName(env);
  const permission = useAgentInvokePermission(environment);
  const cardQuery = useAgentCard(
    entity,
    env.bindingName,
    !!endpoint && permission.canInvoke,
  );

  if (!env.bindingName) {
    return (
      <Box className={cardClasses.disabledState}>
        <CloudOffIcon className={cardClasses.disabledIcon} />
        <Typography variant="body2">Not deployed to {env.name}</Typography>
        <Typography variant="caption" color="textSecondary" paragraph>
          The agent has no A2A URL in {env.name} until a release of it runs
          there. Deploy it from the Deploy tab.
        </Typography>
        <Button
          variant="outlined"
          color="primary"
          size="small"
          component={RouterLink}
          to={`${pagePath}/environments`}
        >
          Go to Deploy
        </Button>
      </Box>
    );
  }

  const card = cardQuery.data;
  const version = detectA2AProtocol(card);
  const curl = endpoint
    ? buildCurlExample(
        jsonRpcUrl(endpoint.serviceUrl, card, version),
        version,
        CURL_EXAMPLE_TEXT,
      )
    : '';
  const versionSource = card
    ? 'as the agent card says'
    : 'as the agent card is not read';

  return (
    <>
      <Box className={classes.envHeader}>
        <StatusBadge status={deriveAgentEnvBadgeStatus(env)} />
        <Typography className={classes.infoValue} component="div">
          Runs{' '}
          {env.releaseName ? (
            <span className={classes.mono}>{env.releaseName}</span>
          ) : (
            'no release yet'
          )}
        </Typography>
        {endpoint && (
          <Box marginLeft="auto">
            <Tooltip
              title={
                permission.canInvoke || permission.loading
                  ? `Chat with the agent in ${env.name}`
                  : permission.deniedTooltip
              }
            >
              <span>
                <Button
                  size="small"
                  variant="outlined"
                  color="primary"
                  startIcon={<ChatOutlinedIcon fontSize="small" />}
                  component={RouterLink}
                  to={`${pagePath}/playground?env=${encodeURIComponent(
                    environment,
                  )}`}
                  disabled={!permission.canInvoke}
                  style={{ textTransform: 'none' }}
                >
                  Open in Playground
                </Button>
              </span>
            </Tooltip>
          </Box>
        )}
      </Box>

      {!endpoint ? (
        <Notice severity="warning" title={`No A2A endpoint in ${env.name} yet`}>
          The binding of the agent in {env.name} has not resolved an A2A
          endpoint. It shows once the release that runs there has an endpoint of
          type A2A and the binding is ready.
        </Notice>
      ) : (
        <>
          <Section title="A2A URL">
            <CopyableValue value={endpoint.serviceUrl} label="A2A URL" />
            <span className={a2aClasses.caption} style={{ marginTop: 4 }}>
              Only workloads of the {project} project in {env.name} can call
              this URL, as the network policy of the agent lets in traffic from
              the namespace of the project only. Other callers go through an
              Endpoint that routes to the agent.
            </span>
            {endpoint.urls.map(url => (
              <Box key={url.label} mt={1}>
                <span className={a2aClasses.caption}>{url.label}</span>
                <CopyableValue value={url.url} label={`${url.label} URL`} />
              </Box>
            ))}
          </Section>

          <Section title="Agent card URL">
            <CopyableValue
              value={agentCardUrl(endpoint.serviceUrl)}
              label="agent card URL"
            />
            <span className={a2aClasses.caption} style={{ marginTop: 4 }}>
              The agent serves its card on the same host and port. A2A clients
              read it to learn the skills of the agent and where to send
              requests.
            </span>
          </Section>

          <Section title="Endpoints that route to it">
            <RoutingEndpoints entity={entity} env={env} />
          </Section>

          <Section title="Try it with curl">
            <CodeBlock code={curl} label="curl command" />
            <span className={a2aClasses.caption} style={{ marginTop: 4 }}>
              {`Sends a message with ${
                A2A_METHODS[version].send
              } (${protocolLabel(
                version,
              )}, ${versionSource}). Run it from a workload of the ${project} project in ${
                env.name
              }, as only those can reach the A2A URL.`}
            </span>
          </Section>

          <Section title="Agent card">
            <AgentCardSection
              env={env}
              permission={permission}
              card={card}
              loading={cardQuery.loading}
              error={cardQuery.error}
              onRetry={() => void cardQuery.refetch()}
            />
          </Section>
        </>
      )}
    </>
  );
}

/** The tools.a2a entry another agent adds to call this one. */
function CallFromAgentCard({
  project,
  agent,
  endpoint,
  loading,
}: {
  project: string;
  agent: string;
  endpoint?: string;
  loading: boolean;
}) {
  const cardClasses = useOverviewCardStyles();
  const a2aClasses = useA2AStyles();
  const snippet = endpoint
    ? a2aToolSnippet({ project, agent, endpoint })
    : undefined;

  let body = <Skeleton variant="rect" height={140} />;
  if (snippet) {
    body = <YamlViewer value={snippet} maxHeight="none" />;
  } else if (!loading) {
    body = (
      <Typography variant="body2" color="error">
        The name of the A2A endpoint of the agent could not be read.
      </Typography>
    );
  }

  return (
    <Card padding={16} className={cardClasses.card}>
      <Box className={cardClasses.cardHeader}>
        <Typography className={cardClasses.cardTitle}>
          Call from an Agent
        </Typography>
        {snippet && <CopyButton text={snippet} label="tools.a2a entry" />}
      </Box>
      <Box className={cardClasses.content}>
        <Typography variant="body2" color="textSecondary">
          Another agent calls this one over A2A with this entry in the{' '}
          <code>spec.tools.a2a</code> of its Agent. OpenChoreo resolves the
          address of {agent} in each environment the caller runs in, and sets it
          in <code>{a2aEnvVarName(agent)}</code>.
        </Typography>
        {body}
        <Box component="ul" m={0} pl={2.5}>
          <li>
            <span className={a2aClasses.caption}>
              <code>project</code> can be left out for a caller in the same
              project.
            </span>
          </li>
          <li>
            <span className={a2aClasses.caption}>
              <code>envBindings</code> can also name env vars for the{' '}
              <code>host</code>, <code>port</code> and <code>basePath</code> of
              the address.
            </span>
          </li>
        </Box>
      </Box>
    </Card>
  );
}

/**
 * The Connect tab of an Agent: per environment, in pipeline order, the A2A
 * URL of the agent and who can reach it, its agent card URL, the Endpoints
 * that route to it, a curl command that sends it a message and the agent
 * card it serves; beside them, the tools.a2a entry another agent adds to
 * call it.
 */
export const AgentConnect = () => {
  const { entity } = useEntity();
  const client = useApi(openChoreoClientApiRef);
  const overviewClasses = useAgentOverviewStyles();
  const cardClasses = useOverviewCardStyles();
  const ref = stringifyEntityRef(entity);
  const annotations = entity.metadata.annotations ?? {};
  const agentName =
    annotations[CHOREO_ANNOTATIONS.AGENT] ?? entity.metadata.name;
  const project = annotations[CHOREO_ANNOTATIONS.PROJECT] ?? '';

  // The Deploy tab reads and refreshes the same queries.
  const envQuery = useOpenChoreoQuery(
    agentEnvironmentsQueryKey(ref),
    () => client.fetchAgentEnvironmentInfo(entity),
    { staleTime: 5_000 },
  );
  const releasesQuery = useOpenChoreoQuery(
    agentReleasesQueryKey(ref),
    () => client.fetchAgentReleases(entity),
    { staleTime: 10_000 },
  );
  const [params, setParams] = useQueryParams<{ env?: string }>({
    env: {},
  });

  const envs = useMemo(() => envQuery.data ?? [], [envQuery.data]);
  const endpointName = a2aEndpointName(envs, releasesQuery.data?.[0]);
  const selected = selectEnvironment(envs, params.env);

  if (isForbiddenError(envQuery.error)) {
    return (
      <ForbiddenState
        message="You do not have permission to view the environments of this agent."
        minHeight="400px"
      />
    );
  }
  if (envQuery.loading) return <PageLoader />;
  if (envQuery.error) {
    return (
      <EmptyState
        missing="data"
        title="Failed to load environments"
        description={getErrorMessage(envQuery.error)}
      />
    );
  }
  if (envs.length === 0 || !selected) return <NoEnvironmentsEmptyState />;
  if (!endpointName && !releasesQuery.loading && !releasesQuery.error) {
    return (
      <EmptyState
        missing="field"
        title="This agent has no A2A endpoint"
        description="Other agents and the Playground talk to an agent over A2A. Add an endpoint of type A2A to the workload of the agent, and deploy the release it makes."
      />
    );
  }

  return (
    <Grid container spacing={3} alignItems="flex-start">
      <Grid item xs={12} lg={8}>
        <Card padding={16} className={cardClasses.card}>
          <Box className={cardClasses.cardHeader}>
            <Typography className={cardClasses.cardTitle}>Connect</Typography>
            <Tooltip title="Refresh">
              <IconButton
                size="small"
                onClick={() => void envQuery.refetch()}
                aria-label="Refresh environments"
              >
                <RefreshIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </Box>
          <Tabs
            value={selected.name}
            onChange={(_, name) => {
              const env = envs.find(e => e.name === name);
              if (env)
                setParams({ env: envResourceName(env) }, { replace: true });
            }}
            indicatorColor="primary"
            textColor="primary"
            variant="scrollable"
            scrollButtons="auto"
            className={overviewClasses.tabs}
            aria-label="Environments"
          >
            {envs.map(env => (
              <Tab
                key={env.name}
                value={env.name}
                className={overviewClasses.tab}
                label={
                  <Box display="flex" alignItems="center" gridGap={6}>
                    {env.name}
                    <EnvStatusIcon env={env} />
                  </Box>
                }
              />
            ))}
          </Tabs>
          <EnvironmentConnect
            key={selected.name}
            entity={entity}
            env={selected}
            project={project}
          />
        </Card>
      </Grid>
      <Grid item xs={12} lg={4}>
        <CallFromAgentCard
          project={project}
          agent={agentName}
          endpoint={endpointName}
          loading={releasesQuery.loading}
        />
      </Grid>
    </Grid>
  );
};
