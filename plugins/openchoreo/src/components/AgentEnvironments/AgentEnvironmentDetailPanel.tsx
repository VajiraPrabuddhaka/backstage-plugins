import { useCallback } from 'react';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  Button,
  Chip,
  CircularProgress,
  IconButton,
  Tooltip,
  Typography,
} from '@material-ui/core';
import { makeStyles, useTheme } from '@material-ui/core/styles';
import AllInboxOutlinedIcon from '@material-ui/icons/AllInboxOutlined';
import ChatOutlinedIcon from '@material-ui/icons/ChatOutlined';
import CheckCircleOutlineIcon from '@material-ui/icons/CheckCircleOutline';
import CloseIcon from '@material-ui/icons/Close';
import CloudIcon from '@material-ui/icons/Cloud';
import CompareArrowsIcon from '@material-ui/icons/CompareArrows';
import DeleteOutlineIcon from '@material-ui/icons/DeleteOutline';
import DescriptionOutlinedIcon from '@material-ui/icons/DescriptionOutlined';
import ErrorOutlineIcon from '@material-ui/icons/ErrorOutline';
import ExpandMoreIcon from '@material-ui/icons/ExpandMore';
import FileCopyOutlinedIcon from '@material-ui/icons/FileCopyOutlined';
import HistoryIcon from '@material-ui/icons/History';
import InfoOutlinedIcon from '@material-ui/icons/InfoOutlined';
import RefreshIcon from '@material-ui/icons/Refresh';
import ReportProblemOutlinedIcon from '@material-ui/icons/ReportProblemOutlined';
import ScheduleIcon from '@material-ui/icons/Schedule';
import SettingsOutlinedIcon from '@material-ui/icons/SettingsOutlined';
import ViewListOutlinedIcon from '@material-ui/icons/ViewListOutlined';
import { EntityRefLink } from '@backstage/plugin-catalog-react';
import { StatusBadge } from '@openchoreo/backstage-design-system';
import {
  formatRelativeTime,
  useAgentInvokePermission,
  useAgentPromoteToEnvPermission,
  useAgentReleaseBindingDeletePermission,
  useAgentReleaseBindingUpdatePermission,
} from '@openchoreo/backstage-plugin-react';
import { useNotification } from '../../hooks';
import { NotificationBanner } from '../Environments/components';
import type { AgentDeployEnvironment } from '../../api/OpenChoreoClientApi';
import { useResourceEnvironmentDetailPanelStyles } from '../ResourceEnvironments/styles';
import {
  autoDeployLock,
  useAgentEnvironmentsContext,
} from './AgentEnvironmentsContext';
import {
  a2aEndpointOf,
  agentEndpointUrls,
  deriveAgentEnvBadgeStatus,
  envResourceName,
  NO_AGENT_DRIFT,
  pendingItems,
} from './agentEnvironmentUtils';

const useStyles = makeStyles(theme => ({
  conditionRow: {
    display: 'flex',
    gap: theme.spacing(1),
    alignItems: 'flex-start',
  },
  conditionText: {
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
  },
  conditionType: {
    fontWeight: 500,
    fontSize: '0.85rem',
  },
  caption: {
    color: theme.palette.text.secondary,
    fontSize: '0.75rem',
    wordBreak: 'break-word',
  },
  ok: { color: theme.palette.success.main },
  waiting: { color: theme.palette.warning.main },
  failed: { color: theme.palette.error.main },
  unknown: { color: theme.palette.text.disabled },
  mono: {
    fontFamily:
      'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace',
    fontSize: '0.78rem',
    // Wraps a long host name at its hyphens and dots before anywhere else.
    overflowWrap: 'anywhere',
  },
  typeChip: {
    height: 18,
    fontSize: '0.68rem',
  },
  latestChip: {
    height: 18,
    fontSize: '0.68rem',
    marginLeft: theme.spacing(0.5),
  },
  // As on the Component detail panel.
  driftRow: {
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1),
    marginTop: theme.spacing(0.5),
  },
  driftLabel: {
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(0.5),
    color: theme.palette.info.dark,
    flex: 1,
    minWidth: 0,
  },
  driftDiffButton: {
    textTransform: 'none',
    fontSize: '0.7rem',
    padding: theme.spacing(0, 0.75),
    minWidth: 'auto',
    height: 22,
  },
}));

interface Condition {
  type: string;
  status: string;
  reason?: string;
  message?: string;
}

/** Ready first, as it sums up the rest, then the others as the binding lists them. */
function orderConditions(conditions: Condition[]): Condition[] {
  return [
    ...conditions.filter(c => c.type === 'Ready'),
    ...conditions.filter(c => c.type !== 'Ready'),
  ];
}

interface AgentEnvironmentDetailPanelProps {
  env: AgentDeployEnvironment | null;
  onClose: () => void;
}

/**
 * Right-hand pane of the agent deploy view: the release the selected
 * environment runs, its readiness and conditions, the endpoints it serves,
 * what it still waits on, its overrides, and the Promote, Change release and
 * Remove deployment actions.
 */
export const AgentEnvironmentDetailPanel = ({
  env,
  onClose,
}: AgentEnvironmentDetailPanelProps) => {
  const classes = useResourceEnvironmentDetailPanelStyles();

  if (!env) {
    return (
      <Box className={classes.panel}>
        <Box className={classes.emptyState}>
          <AllInboxOutlinedIcon className={classes.emptyIcon} />
          <Typography variant="body2">
            Select an environment to view details, or click{' '}
            <strong>Set up</strong> to deploy a release.
          </Typography>
        </Box>
      </Box>
    );
  }

  return <AgentEnvironmentDetailContent env={env} onClose={onClose} />;
};

function AgentEnvironmentDetailContent({
  env,
  onClose,
}: {
  env: AgentDeployEnvironment;
  onClose: () => void;
}) {
  const classes = useResourceEnvironmentDetailPanelStyles();
  const local = useStyles();
  const notification = useNotification();
  const context = useAgentEnvironmentsContext();
  const {
    environments,
    pendingAction,
    refetch,
    driftByEnv,
    onDeploy,
    onUndeployRequest,
    onOpenReleases,
    onOpenRuntime,
    onOpenOverrides,
    onOpenPlayground,
  } = context;
  const locked = autoDeployLock(context, env);

  const theme = useTheme();
  const envName = envResourceName(env);
  const hasBinding = Boolean(env.bindingName);
  const badgeStatus = deriveAgentEnvBadgeStatus(env);
  // The artifacts button takes the badge's color, as on the Component panel,
  // and stays enabled: a failing environment is when its objects matter most.
  let artifactsButtonColor = theme.palette.primary.main;
  if (badgeStatus === 'failed') artifactsButtonColor = theme.palette.error.main;
  if (badgeStatus === 'pending') {
    artifactsButtonColor = theme.palette.warning.main;
  }
  const drift = driftByEnv.get(env.name) ?? NO_AGENT_DRIFT;
  const updatePerm = useAgentReleaseBindingUpdatePermission(envName);
  const deletePerm = useAgentReleaseBindingDeletePermission(envName);

  const release = env.releaseName;
  const promotionTargets = env.promotionTargets ?? [];
  const eligibleTargets = release
    ? promotionTargets.filter(
        t => environments.find(e => e.name === t.name)?.releaseName !== release,
      )
    : [];
  const allTargetsInSync =
    promotionTargets.length > 0 && eligibleTargets.length === 0;
  const isPromoting = promotionTargets.some(
    t =>
      pendingAction?.kind === 'deploy' &&
      pendingAction.env === envResourceName(t),
  );
  const showPromote =
    hasBinding &&
    !!release &&
    env.status === 'Ready' &&
    promotionTargets.length > 0;
  const isUndeploying =
    pendingAction?.env === envName && pendingAction.kind === 'undeploy';

  const copyToClipboard = useCallback(
    async (text: string, label: string) => {
      try {
        await navigator.clipboard.writeText(text);
        notification.showSuccess(`Copied ${label}`);
      } catch {
        notification.showError('Failed to copy to clipboard');
      }
    },
    [notification],
  );

  const conditions = orderConditions(
    (env.binding?.status?.conditions ?? []) as Condition[],
  );
  const endpoints = agentEndpointUrls(env.binding);
  const pending = pendingItems(env.binding);
  const namespace = env.binding?.metadata?.namespace ?? 'default';

  const conditionIcon = (condition: Condition) => {
    if (condition.status === 'True') {
      return (
        <CheckCircleOutlineIcon
          fontSize="small"
          className={local.ok}
          aria-label="Condition met"
        />
      );
    }
    if (condition.status === 'False') {
      const failed = condition.type === 'Ready' && env.status === 'Failed';
      return failed ? (
        <ErrorOutlineIcon
          fontSize="small"
          className={local.failed}
          aria-label="Condition failed"
        />
      ) : (
        <ScheduleIcon
          fontSize="small"
          className={local.waiting}
          aria-label="Condition not met yet"
        />
      );
    }
    return (
      <ScheduleIcon
        fontSize="small"
        className={local.unknown}
        aria-label="Condition unknown"
      />
    );
  };

  return (
    <Box className={classes.panel}>
      <NotificationBanner notification={notification.notification} />
      <Box className={classes.header}>
        <Box className={classes.headerTopRow}>
          <Box className={classes.headerNameRow}>
            <CloudIcon
              className={classes.headerKindIcon}
              fontSize="small"
              aria-hidden
            />
            <Typography className={classes.envName}>{env.name}</Typography>
          </Box>
          <Box>
            <IconButton
              size="small"
              onClick={() => void refetch()}
              aria-label="Refresh environment status"
            >
              <RefreshIcon fontSize="small" />
            </IconButton>
            <IconButton
              size="small"
              onClick={onClose}
              aria-label="Close detail panel"
            >
              <CloseIcon fontSize="small" />
            </IconButton>
          </Box>
        </Box>
        <Box className={classes.headerStatusRow}>
          <StatusBadge status={badgeStatus} />
        </Box>
      </Box>

      <Box className={classes.body}>
        {!hasBinding ? (
          <Box className={classes.section}>
            <Typography variant="body2" color="textSecondary">
              The agent does not run in this environment yet. Use{' '}
              <strong>Set up</strong> on the pipeline canvas to deploy a release
              to the first environment, then promote it forward through the
              environments.
            </Typography>
          </Box>
        ) : (
          <>
            <Box className={classes.section}>
              <Box className={classes.releaseNameRow}>
                <Typography
                  variant="caption"
                  className={classes.releaseNameLabel}
                >
                  Release
                </Typography>
                <Tooltip title={release || ''} disableHoverListener={!release}>
                  <Typography variant="caption" className={classes.releaseName}>
                    {release || '(unset)'}
                  </Typography>
                </Tooltip>
                {release && release === env.latestRelease && (
                  <Chip
                    size="small"
                    label="Latest"
                    color="primary"
                    className={local.latestChip}
                  />
                )}
                {release && (
                  <>
                    <Tooltip title="Browse releases">
                      <IconButton
                        size="small"
                        aria-label="Browse releases"
                        onClick={() => onOpenReleases({ release })}
                      >
                        <ViewListOutlinedIcon fontSize="inherit" />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title="Copy release name">
                      <IconButton
                        size="small"
                        aria-label="Copy release name"
                        onClick={() => copyToClipboard(release, 'release name')}
                      >
                        <FileCopyOutlinedIcon fontSize="inherit" />
                      </IconButton>
                    </Tooltip>
                  </>
                )}
              </Box>
              {env.lastDeployed && (
                <Box className={classes.deployedRow}>
                  <Typography
                    variant="caption"
                    className={classes.releaseNameLabel}
                  >
                    Deployed
                  </Typography>
                  <Typography variant="body2" color="textSecondary">
                    {formatRelativeTime(env.lastDeployed)}
                  </Typography>
                </Box>
              )}
              {env.status !== 'Ready' && env.statusMessage && (
                <Box className={classes.releaseNameRow}>
                  <Typography
                    variant="caption"
                    className={classes.releaseNameLabel}
                  >
                    Message
                  </Typography>
                  <Tooltip title={env.statusMessage}>
                    <Typography
                      variant="caption"
                      className={classes.statusMessage}
                    >
                      {env.statusMessage}
                    </Typography>
                  </Tooltip>
                </Box>
              )}
              {drift.isBehind && (
                <Box className={local.driftRow}>
                  <Tooltip
                    title={
                      <>
                        {drift.aheadUpstreams.map(u => (
                          <div key={u.envName}>
                            {u.envName}
                            {u.releaseName ? ` on ${u.releaseName}` : ''}
                          </div>
                        ))}
                      </>
                    }
                  >
                    <Box className={local.driftLabel}>
                      <InfoOutlinedIcon fontSize="small" />
                      <Typography variant="caption">
                        Behind {drift.aheadUpstreams[0]?.envName}
                      </Typography>
                    </Box>
                  </Tooltip>
                  {drift.aheadUpstreams[0]?.releaseName && release && (
                    <Button
                      size="small"
                      variant="text"
                      color="primary"
                      className={local.driftDiffButton}
                      startIcon={<CompareArrowsIcon fontSize="small" />}
                      onClick={() =>
                        onOpenReleases({
                          release: drift.aheadUpstreams[0].releaseName,
                          compareWith: release,
                        })
                      }
                    >
                      View release diff
                    </Button>
                  )}
                </Box>
              )}
              {release && (
                <Box display="flex" flexWrap="wrap" gridGap={8}>
                  <Tooltip title="View Kubernetes artifacts">
                    <Button
                      variant="outlined"
                      size="small"
                      startIcon={<DescriptionOutlinedIcon fontSize="small" />}
                      onClick={() => onOpenRuntime(env)}
                      style={{
                        textTransform: 'none',
                        color: artifactsButtonColor,
                        borderColor: artifactsButtonColor,
                      }}
                    >
                      View K8s Artifacts
                    </Button>
                  </Tooltip>
                  {a2aEndpointOf(env) && (
                    <ChatButton env={env} onOpen={onOpenPlayground} />
                  )}
                </Box>
              )}
            </Box>

            {conditions.length > 0 && (
              <Box className={classes.section}>
                <Typography className={classes.sectionHeading}>
                  Conditions
                </Typography>
                {conditions.map(condition => (
                  <Box key={condition.type} className={local.conditionRow}>
                    {conditionIcon(condition)}
                    <Box className={local.conditionText}>
                      <Typography className={local.conditionType}>
                        {condition.type}
                        {condition.reason &&
                          condition.reason !== condition.type && (
                            <Typography
                              component="span"
                              className={local.caption}
                            >
                              {` · ${condition.reason}`}
                            </Typography>
                          )}
                      </Typography>
                      {condition.message && (
                        <Typography className={local.caption}>
                          {condition.message}
                        </Typography>
                      )}
                    </Box>
                  </Box>
                ))}
              </Box>
            )}

            {endpoints.length > 0 && (
              <Box className={classes.section}>
                <Typography className={classes.sectionHeading}>
                  Endpoints ({endpoints.length})
                </Typography>
                {endpoints.map(endpoint => (
                  <Box
                    key={endpoint.name}
                    display="flex"
                    flexDirection="column"
                  >
                    <Box display="flex" alignItems="center" gridGap={8}>
                      <Typography variant="body2">{endpoint.name}</Typography>
                      {endpoint.type && (
                        <Chip
                          size="small"
                          variant="outlined"
                          label={endpoint.type}
                          className={local.typeChip}
                        />
                      )}
                    </Box>
                    {endpoint.serviceUrl && (
                      <Box display="flex" alignItems="center">
                        <Typography className={local.mono}>
                          {endpoint.serviceUrl}
                        </Typography>
                        <Tooltip title="Copy URL">
                          <IconButton
                            size="small"
                            aria-label={`Copy the URL of ${endpoint.name}`}
                            onClick={() =>
                              copyToClipboard(endpoint.serviceUrl!, 'URL')
                            }
                          >
                            <FileCopyOutlinedIcon fontSize="inherit" />
                          </IconButton>
                        </Tooltip>
                      </Box>
                    )}
                    {endpoint.urls.map(url => (
                      <Typography key={url.label} className={local.caption}>
                        {url.label}:{' '}
                        <span className={local.mono}>{url.url}</span>
                      </Typography>
                    ))}
                  </Box>
                ))}
              </Box>
            )}

            {pending.length > 0 && (
              <Box className={classes.section}>
                <Typography className={classes.sectionHeading}>
                  Waiting on ({pending.length})
                </Typography>
                {pending.map(item => (
                  <Box key={item.key} className={local.conditionRow}>
                    <ScheduleIcon
                      fontSize="small"
                      className={local.waiting}
                      aria-label="Pending"
                    />
                    <Box className={local.conditionText}>
                      <Typography variant="body2" component="div">
                        <EntityRefLink
                          entityRef={{
                            kind: item.kind,
                            namespace,
                            name: item.name,
                          }}
                        />
                        {item.detail && (
                          <Typography
                            component="span"
                            className={local.caption}
                          >
                            {` ${item.detail}`}
                          </Typography>
                        )}
                      </Typography>
                      <Typography className={local.caption}>
                        {item.reason}
                      </Typography>
                    </Box>
                  </Box>
                ))}
              </Box>
            )}

            <Box className={classes.section}>
              <Box className={classes.sectionTitleRow}>
                <Typography className={classes.sectionHeading}>
                  Configuration
                </Typography>
                <Tooltip
                  title={
                    (!updatePerm.canUpdate && !updatePerm.loading
                      ? updatePerm.deniedTooltip
                      : '') ||
                    'Customise environment-specific overrides for this release.'
                  }
                  placement="top"
                >
                  <span>
                    <Button
                      variant="outlined"
                      color="primary"
                      size="small"
                      startIcon={<SettingsOutlinedIcon fontSize="small" />}
                      disabled={!updatePerm.canUpdate || updatePerm.loading}
                      onClick={() => onOpenOverrides(env)}
                      style={{ textTransform: 'none' }}
                    >
                      Configure overrides
                    </Button>
                  </span>
                </Tooltip>
              </Box>
            </Box>

            <Box className={classes.section}>
              <Box className={classes.sectionTitleRow}>
                <Typography className={classes.sectionHeading}>
                  Actions
                </Typography>
                <Box className={classes.actionsRow}>
                  {showPromote &&
                    (allTargetsInSync ? (
                      <Button size="small" variant="contained" disabled>
                        Promoted
                      </Button>
                    ) : (
                      eligibleTargets[0] && (
                        <PromoteButton
                          target={eligibleTargets[0]}
                          isPromoting={isPromoting}
                          onClick={() =>
                            release &&
                            void onDeploy(
                              envResourceName(eligibleTargets[0]),
                              release,
                              'promote',
                            )
                          }
                        />
                      )
                    ))}
                  <Tooltip
                    title={
                      (!updatePerm.canUpdate && !updatePerm.loading
                        ? updatePerm.deniedTooltip
                        : locked) ||
                      'Roll back to an earlier release, or move to a later one'
                    }
                  >
                    <span>
                      <Button
                        size="small"
                        variant="outlined"
                        color="primary"
                        startIcon={<HistoryIcon fontSize="small" />}
                        onClick={() => onOpenReleases({ release, target: env })}
                        disabled={
                          !updatePerm.canUpdate ||
                          updatePerm.loading ||
                          !!locked
                        }
                        style={{ textTransform: 'none' }}
                      >
                        Change release
                      </Button>
                    </span>
                  </Tooltip>
                </Box>
              </Box>
            </Box>

            <Box className={classes.section}>
              <Accordion className={classes.dangerAccordion}>
                <AccordionSummary
                  expandIcon={<ExpandMoreIcon />}
                  className={classes.dangerAccordionSummary}
                  aria-label="Danger zone"
                >
                  <ReportProblemOutlinedIcon
                    fontSize="small"
                    className={classes.dangerAccordionIcon}
                  />
                  <Typography
                    variant="body2"
                    className={classes.dangerAccordionTitle}
                  >
                    Danger zone
                  </Typography>
                </AccordionSummary>
                <AccordionDetails className={classes.dangerAccordionDetails}>
                  <Box className={classes.dangerSubsection}>
                    <Typography
                      variant="caption"
                      className={classes.dangerCaption}
                    >
                      Remove the agent from {env.name}.
                    </Typography>
                    <Tooltip
                      title={deletePerm.deniedTooltip}
                      disableHoverListener={deletePerm.canDelete}
                    >
                      <span>
                        <Button
                          variant="outlined"
                          size="small"
                          className={classes.dangerButton}
                          startIcon={<DeleteOutlineIcon fontSize="small" />}
                          disabled={
                            isUndeploying ||
                            deletePerm.loading ||
                            !deletePerm.canDelete
                          }
                          onClick={() => onUndeployRequest(envName)}
                        >
                          {isUndeploying ? 'Removing...' : 'Remove deployment'}
                        </Button>
                      </span>
                    </Tooltip>
                  </Box>
                </AccordionDetails>
              </Accordion>
            </Box>
          </>
        )}
      </Box>
    </Box>
  );
}

/**
 * Opens the Playground to chat with the agent in an environment, gated by
 * `agent:invoke` there. Mounted only for an environment where the agent has
 * an A2A endpoint.
 */
function ChatButton({
  env,
  onOpen,
}: {
  env: AgentDeployEnvironment;
  onOpen: (env: AgentDeployEnvironment) => void;
}) {
  const { canInvoke, loading, deniedTooltip } = useAgentInvokePermission(
    envResourceName(env),
  );
  return (
    <Tooltip
      title={
        !canInvoke && !loading
          ? deniedTooltip
          : `Chat with the agent in ${env.name} in the Playground`
      }
    >
      <span>
        <Button
          variant="outlined"
          size="small"
          color="primary"
          startIcon={<ChatOutlinedIcon fontSize="small" />}
          onClick={() => onOpen(env)}
          disabled={loading || !canInvoke}
          style={{ textTransform: 'none' }}
        >
          Chat
        </Button>
      </span>
    </Tooltip>
  );
}

/**
 * Promote button gated by `agentreleasebinding:create` and `:update` on the
 * target environment. Mounted only with a real target so the permission hook
 * always receives a stable argument.
 */
function PromoteButton({
  target,
  isPromoting,
  onClick,
}: {
  target: { name: string; resourceName?: string };
  isPromoting: boolean;
  onClick: () => void;
}) {
  const { canPromote, loading, deniedTooltip } = useAgentPromoteToEnvPermission(
    envResourceName(target),
  );
  const tooltip =
    !canPromote && !loading ? deniedTooltip : `Promote to ${target.name}`;
  return (
    <Tooltip title={tooltip}>
      <span>
        <Button
          size="small"
          variant="contained"
          color="primary"
          onClick={onClick}
          disabled={isPromoting || loading || !canPromote}
          startIcon={
            isPromoting ? (
              <CircularProgress size={14} color="inherit" />
            ) : undefined
          }
        >
          {isPromoting ? 'Promoting...' : 'Promote'}
        </Button>
      </span>
    </Tooltip>
  );
}
