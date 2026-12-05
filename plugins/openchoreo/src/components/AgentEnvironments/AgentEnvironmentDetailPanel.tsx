import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  Button,
  CircularProgress,
  IconButton,
  Tooltip,
  Typography,
} from '@material-ui/core';
import { makeStyles, useTheme } from '@material-ui/core/styles';
import AllInboxOutlinedIcon from '@material-ui/icons/AllInboxOutlined';
import ChatOutlinedIcon from '@material-ui/icons/ChatOutlined';
import CloseIcon from '@material-ui/icons/Close';
import CloudIcon from '@material-ui/icons/Cloud';
import CodeOutlinedIcon from '@material-ui/icons/CodeOutlined';
import CompareArrowsIcon from '@material-ui/icons/CompareArrows';
import DeleteOutlineIcon from '@material-ui/icons/DeleteOutline';
import DescriptionOutlinedIcon from '@material-ui/icons/DescriptionOutlined';
import ExpandMoreIcon from '@material-ui/icons/ExpandMore';
import FileCopyOutlinedIcon from '@material-ui/icons/FileCopyOutlined';
import HistoryIcon from '@material-ui/icons/History';
import InfoOutlinedIcon from '@material-ui/icons/InfoOutlined';
import RefreshIcon from '@material-ui/icons/Refresh';
import ReportProblemOutlinedIcon from '@material-ui/icons/ReportProblemOutlined';
import SettingsOutlinedIcon from '@material-ui/icons/SettingsOutlined';
import { StatusBadge } from '@openchoreo/backstage-design-system';
import {
  formatRelativeTime,
  useAgentInvokePermission,
  useAgentPromoteToEnvPermission,
  useAgentReleaseBindingDeletePermission,
  useAgentReleaseBindingUpdatePermission,
} from '@openchoreo/backstage-plugin-react';
import type { AgentDeployEnvironment } from '../../api/OpenChoreoClientApi';
import { DeploymentFailureBanner } from '../Environments/components/DeploymentFailureBanner';
import { InvokeUrlsDialog } from '../Environments/components/InvokeUrlsDialog';
import { useEnvironmentStatusVariant } from '../Environments/hooks/useEnvironmentStatusVariant';
import { useEnvironmentDetailPanelStyles } from '../Environments/styles';
import { derivePrimaryUrl } from '../Environments/utils/invokeUrlUtils';
import {
  autoDeployLock,
  useAgentEnvironmentsContext,
} from './AgentEnvironmentsContext';
import {
  a2aEndpointOf,
  agentEndpointInfos,
  envResourceName,
  NO_AGENT_DRIFT,
} from './agentEnvironmentUtils';

const useStyles = makeStyles(theme => ({
  // The row of the Component's EnvironmentActions, which Change release takes.
  actionsRow: {
    marginBottom: theme.spacing(2),
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: theme.spacing(1),
  },
}));

interface AgentEnvironmentDetailPanelProps {
  env: AgentDeployEnvironment | null;
  onClose: () => void;
}

/**
 * Right-hand pane of the agent deploy view, laid out as the Component's
 * EnvironmentDetailPanel: the status badge in the header, a failure banner
 * when the binding failed, then Release · Endpoints · Configuration ·
 * Actions, with the Danger zone at the end of Actions.
 */
export const AgentEnvironmentDetailPanel = ({
  env,
  onClose,
}: AgentEnvironmentDetailPanelProps) => {
  const classes = useEnvironmentDetailPanelStyles();
  const { environments } = useAgentEnvironmentsContext();

  if (!env) {
    const hasAnyDeployedEnv = environments.some(e => !!e.bindingName);
    return (
      <Box className={classes.panel}>
        <Box className={classes.emptyState}>
          <AllInboxOutlinedIcon className={classes.emptyIcon} />
          <Typography variant="body2">
            {hasAnyDeployedEnv ? (
              <>
                Select an environment to view details, or click{' '}
                <strong>Set up</strong> to deploy a release.
              </>
            ) : (
              <>
                Click <strong>Set up</strong> to deploy your agent to get
                started.
              </>
            )}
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
  const classes = useEnvironmentDetailPanelStyles();
  const local = useStyles();
  const theme = useTheme();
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
  const envName = envResourceName(env);
  const updatePerm = useAgentReleaseBindingUpdatePermission(envName);
  const deletePerm = useAgentReleaseBindingDeletePermission(envName);
  const [invokeUrlsOpen, setInvokeUrlsOpen] = useState(false);
  const [dangerExpanded, setDangerExpanded] = useState(false);
  const dangerAccordionRef = useRef<HTMLDivElement | null>(null);

  // As on the Component panel: the danger zone closes when another
  // environment is picked, and scrolls into view once it has opened.
  useEffect(() => {
    setDangerExpanded(false);
  }, [env.name]);
  useEffect(() => {
    if (!dangerExpanded) return undefined;
    const t = window.setTimeout(() => {
      dangerAccordionRef.current?.scrollIntoView?.({
        behavior: 'smooth',
        block: 'end',
      });
    }, 320);
    return () => window.clearTimeout(t);
  }, [dangerExpanded]);

  const statusVariant = useEnvironmentStatusVariant(
    env.status,
    env.statusReason,
  );

  // A binding the controller could not roll out: its message, else the
  // Ready condition's, as on the Component panel. A pending binding shows
  // only its badge.
  const isBindingFailed = env.status === 'Failed';
  const bindingFailureMessage = isBindingFailed
    ? env.statusMessage ||
      env.binding?.status?.conditions?.find(c => c.type === 'Ready')?.message
    : undefined;

  // The artifacts button takes the badge's color and stays enabled: a
  // failing environment is when its objects matter most.
  const artifactsButtonColor = (() => {
    switch (statusVariant.variant) {
      case 'failed':
        return theme.palette.error.main;
      case 'pending':
        return theme.palette.warning.main;
      case 'undeployed':
        return theme.palette.text.secondary;
      default:
        return theme.palette.primary.main;
    }
  })();

  const endpoints = useMemo(
    () => agentEndpointInfos(env.binding),
    [env.binding],
  );
  const primaryUrl = useMemo(() => derivePrimaryUrl(endpoints), [endpoints]);
  const drift = driftByEnv.get(env.name) ?? NO_AGENT_DRIFT;

  const hasBinding = Boolean(env.bindingName);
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
  const isRemoving =
    pendingAction?.env === envName && pendingAction.kind === 'undeploy';

  const showReleaseSection = !!release || !!env.lastDeployed || drift.isBehind;

  return (
    <Box className={classes.panel}>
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
              aria-label="Refresh environment"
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
          <StatusBadge status={statusVariant.variant} />
        </Box>
      </Box>

      <Box className={classes.body}>
        {isBindingFailed && (
          <Box className={classes.section}>
            <DeploymentFailureBanner
              message={bindingFailureMessage}
              reason={env.statusReason}
              envName={env.name}
              envResourceName={env.resourceName}
            />
          </Box>
        )}

        {showReleaseSection && (
          <Box className={classes.section}>
            {release && (
              <Box className={classes.releaseNameRow}>
                <Typography
                  variant="caption"
                  className={classes.releaseNameLabel}
                >
                  Release
                </Typography>
                <Tooltip title={release}>
                  <Typography variant="caption" className={classes.releaseName}>
                    {release}
                  </Typography>
                </Tooltip>
                <Tooltip title="View release">
                  <IconButton
                    size="small"
                    aria-label="View release"
                    onClick={() => onOpenReleases({ release })}
                  >
                    <CodeOutlinedIcon fontSize="inherit" />
                  </IconButton>
                </Tooltip>
                <Tooltip title="Copy release name">
                  <IconButton
                    size="small"
                    aria-label="Copy release name"
                    onClick={() => navigator.clipboard?.writeText(release)}
                  >
                    <FileCopyOutlinedIcon fontSize="inherit" />
                  </IconButton>
                </Tooltip>
              </Box>
            )}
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
            {drift.isBehind && (
              <Box className={classes.driftRow}>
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
                  <Box className={classes.driftLabel}>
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
                    className={classes.driftDiffButton}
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
        )}

        {endpoints.length > 0 && (
          <Box className={classes.section}>
            <Box className={classes.sectionTitleRow}>
              <Typography className={classes.sectionTitle}>
                Endpoints
              </Typography>
              <Button
                variant="text"
                color="primary"
                size="small"
                onClick={() => setInvokeUrlsOpen(true)}
                style={{ textTransform: 'none' }}
              >
                View All
              </Button>
            </Box>
            {primaryUrl && (
              <Box className={classes.inlineUrlRow}>
                <Typography
                  variant="caption"
                  className={classes.inlineUrlLabel}
                >
                  {primaryUrl.label}:
                </Typography>
                <Tooltip title={primaryUrl.url}>
                  <a
                    href={primaryUrl.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={classes.inlineUrl}
                  >
                    {primaryUrl.url}
                  </a>
                </Tooltip>
                <Tooltip title="Copy URL">
                  <IconButton
                    size="small"
                    aria-label="Copy URL"
                    onClick={() =>
                      navigator.clipboard?.writeText(primaryUrl.url)
                    }
                  >
                    <FileCopyOutlinedIcon fontSize="inherit" />
                  </IconButton>
                </Tooltip>
              </Box>
            )}
          </Box>
        )}

        <Box className={classes.section}>
          <Box className={classes.sectionTitleRow}>
            <Typography className={classes.sectionTitle}>
              Configuration
            </Typography>
            <Tooltip
              title={
                updatePerm.deniedTooltip ||
                (hasBinding
                  ? 'Customise environment-specific overrides for this release.'
                  : 'Deploy this environment first to configure overrides.')
              }
              placement="top"
            >
              <span>
                <Button
                  variant="outlined"
                  color="primary"
                  size="small"
                  startIcon={<SettingsOutlinedIcon fontSize="small" />}
                  disabled={
                    !hasBinding || !updatePerm.canUpdate || updatePerm.loading
                  }
                  onClick={() => onOpenOverrides(env)}
                  style={{ textTransform: 'none' }}
                >
                  Configure overrides
                </Button>
              </span>
            </Tooltip>
          </Box>
        </Box>

        {hasBinding && (
          <Box className={classes.section}>
            <Typography className={classes.sectionTitle}>Actions</Typography>
            {showPromote && (
              <Box display="flex" justifyContent="flex-end">
                {allTargetsInSync ? (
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
                )}
              </Box>
            )}
            <Box className={local.actionsRow}>
              <Tooltip
                title={
                  updatePerm.deniedTooltip ||
                  locked ||
                  'Roll back to an earlier release, or move to a later one'
                }
              >
                <span>
                  <Button
                    variant="outlined"
                    color="primary"
                    size="small"
                    startIcon={<HistoryIcon fontSize="small" />}
                    onClick={() => onOpenReleases({ release, target: env })}
                    disabled={
                      !updatePerm.canUpdate || updatePerm.loading || !!locked
                    }
                  >
                    Change release
                  </Button>
                </span>
              </Tooltip>
            </Box>
            <Accordion
              ref={dangerAccordionRef}
              expanded={dangerExpanded}
              onChange={(_, val) => setDangerExpanded(val)}
              className={classes.dangerAccordion}
            >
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
                <Typography
                  variant="caption"
                  color="textSecondary"
                  style={{ marginBottom: 8 }}
                >
                  Permanently delete this environment's deployment.
                </Typography>
                <Tooltip
                  title={deletePerm.deniedTooltip}
                  disableHoverListener={!deletePerm.deniedTooltip}
                >
                  <span>
                    <Button
                      variant="outlined"
                      size="small"
                      className={classes.dangerButton}
                      startIcon={<DeleteOutlineIcon fontSize="small" />}
                      disabled={
                        isRemoving ||
                        deletePerm.loading ||
                        !deletePerm.canDelete
                      }
                      onClick={() => onUndeployRequest(envName)}
                    >
                      {isRemoving ? 'Removing...' : 'Remove deployment'}
                    </Button>
                  </span>
                </Tooltip>
              </AccordionDetails>
            </Accordion>
          </Box>
        )}
      </Box>

      <InvokeUrlsDialog
        open={invokeUrlsOpen}
        onClose={() => setInvokeUrlsOpen(false)}
        endpoints={endpoints}
      />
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
