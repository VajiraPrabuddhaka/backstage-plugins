import {
  forwardRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import {
  Box,
  Button,
  Divider,
  IconButton,
  Menu,
  MenuItem,
  Tooltip,
  Typography,
} from '@material-ui/core';
import ArrowDropDownIcon from '@material-ui/icons/ArrowDropDown';
import CloudIcon from '@material-ui/icons/Cloud';
import DescriptionOutlinedIcon from '@material-ui/icons/DescriptionOutlined';
import HistoryIcon from '@material-ui/icons/History';
import MoreVertIcon from '@material-ui/icons/MoreVert';
import RefreshIcon from '@material-ui/icons/Refresh';
import ReportProblemOutlinedIcon from '@material-ui/icons/ReportProblemOutlined';
import ViewListOutlinedIcon from '@material-ui/icons/ViewListOutlined';
import clsx from 'clsx';
import { StatusBadge } from '@openchoreo/backstage-design-system';
import {
  formatRelativeTime,
  useAgentPromoteToEnvPermission,
  useAgentReleaseBindingUpdatePermission,
} from '@openchoreo/backstage-plugin-react';
import type { AgentDeployEnvironment } from '../../api/OpenChoreoClientApi';
import { useResourceMiniEnvironmentNodeStyles } from '../ResourceEnvironments/styles';
import {
  autoDeployLock,
  useAgentEnvironmentsContext,
} from './AgentEnvironmentsContext';
import {
  deriveAgentEnvBadgeStatus,
  envResourceName,
  pendingItems,
  shortReleaseName,
} from './agentEnvironmentUtils';

interface PromoteTarget {
  name: string;
  resourceName?: string;
}

/**
 * One target in the multi-target promote menu, with its own permission. The
 * menu hands its items a ref to move focus, so the row forwards it.
 */
const PromoteMenuItemRow = forwardRef<
  HTMLSpanElement,
  {
    target: PromoteTarget;
    promoted: boolean;
    inFlight: boolean;
    onClick: () => void;
  }
>(({ target, promoted, inFlight, onClick }, ref) => {
  const { canPromote, loading, deniedTooltip } = useAgentPromoteToEnvPermission(
    envResourceName(target),
  );
  let label = `Promote to ${target.name}`;
  if (promoted) label = `Promoted to ${target.name}`;
  else if (inFlight) label = `Promoting to ${target.name}...`;
  const tooltip = !loading && !canPromote ? deniedTooltip : '';
  return (
    <Tooltip
      title={tooltip}
      disableHoverListener={!tooltip}
      placement="left"
      PopperProps={{ disablePortal: true }}
    >
      <span ref={ref}>
        <MenuItem
          disabled={promoted || inFlight || loading || !canPromote}
          onClick={onClick}
        >
          {label}
        </MenuItem>
      </span>
    </Tooltip>
  );
});
PromoteMenuItemRow.displayName = 'PromoteMenuItemRow';

interface AgentMiniEnvironmentNodeProps {
  env: AgentDeployEnvironment;
  selected: boolean;
  onSelect: () => void;
}

/**
 * Compact environment tile on the agent deploy canvas: status, drift against
 * the environments before it, the release it runs, what it still waits on,
 * and the Promote action. Adapted from the Endpoint tile.
 */
export const AgentMiniEnvironmentNode = ({
  env,
  selected,
  onSelect,
}: AgentMiniEnvironmentNodeProps) => {
  const classes = useResourceMiniEnvironmentNodeStyles();
  const context = useAgentEnvironmentsContext();
  const {
    environments,
    pendingAction,
    refetch,
    onDeploy,
    onOpenReleases,
    onOpenRuntime,
    driftByEnv,
  } = context;
  const locked = autoDeployLock(context, env);
  const drift = driftByEnv.get(env.name);
  const isBehindUpstream = drift?.isBehind ?? false;
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [promoteAnchor, setPromoteAnchor] = useState<HTMLElement | null>(null);

  const hasBinding = Boolean(env.bindingName);
  const release = env.releaseName;
  const updatePerm = useAgentReleaseBindingUpdatePermission(
    envResourceName(env),
  );
  const badgeStatus = deriveAgentEnvBadgeStatus(env);
  const pending = pendingItems(env.binding).length;
  const relativeDeployed = env.lastDeployed
    ? formatRelativeTime(env.lastDeployed)
    : null;

  // Promote copies this environment's release to the next one. The
  // pipeline's promotion targets set the order, so the last environment
  // has no Promote button.
  const promotionTargets = env.promotionTargets ?? [];
  const hasPromotionTargets = promotionTargets.length > 0;
  const runsSameRelease = (targetName: string) =>
    environments.find(e => e.name === targetName)?.releaseName === release;
  const eligibleTargets = release
    ? promotionTargets.filter(t => !runsSameRelease(t.name))
    : [];
  const isPromoting = promotionTargets.some(
    t =>
      pendingAction?.kind === 'deploy' &&
      pendingAction.env === envResourceName(t),
  );
  const showPromote =
    hasBinding && !!release && env.status === 'Ready' && hasPromotionTargets;
  const allTargetsInSync = hasPromotionTargets && eligibleTargets.length === 0;

  const promote = (target: { name: string; resourceName?: string }) => {
    if (!release) return;
    void onDeploy(envResourceName(target), release, 'promote');
  };

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect();
    }
  };

  const closeMenu = () => setMenuAnchor(null);

  const renderPromoteButton = () => {
    if (allTargetsInSync) {
      return (
        <Button
          size="small"
          variant="contained"
          disabled
          className={classes.primaryButton}
        >
          Promoted
        </Button>
      );
    }
    if (promotionTargets.length === 1) {
      return (
        <PromotePrimaryButton
          envName={env.name}
          target={eligibleTargets[0]}
          isPromoting={isPromoting}
          className={classes.primaryButton}
          onClick={e => {
            e.stopPropagation();
            promote(eligibleTargets[0]);
          }}
        />
      );
    }
    return (
      <Button
        size="small"
        variant="contained"
        color="primary"
        className={classes.primaryButton}
        endIcon={<ArrowDropDownIcon fontSize="small" />}
        onClick={e => {
          e.stopPropagation();
          setPromoteAnchor(e.currentTarget);
        }}
        disabled={isPromoting}
        aria-haspopup="true"
        aria-label={`Promote ${env.name}`}
      >
        {isPromoting ? 'Promoting...' : 'Promote'}
      </Button>
    );
  };

  return (
    <Box
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={`Select environment ${env.name}`}
      className={clsx(classes.card, selected && classes.cardSelected)}
      onClick={onSelect}
      onKeyDown={handleKeyDown}
    >
      <Box display="flex" height="100%" minWidth={0}>
        <Box
          aria-hidden
          className={clsx(classes.statusStripe, {
            [classes.statusStripeActive]: badgeStatus === 'active',
            [classes.statusStripePending]: badgeStatus === 'pending',
            [classes.statusStripeFailed]: badgeStatus === 'failed',
            [classes.statusStripeIdle]:
              badgeStatus !== 'active' &&
              badgeStatus !== 'pending' &&
              badgeStatus !== 'failed',
          })}
        />
        <Box className={classes.body}>
          <Box className={classes.topRow}>
            <Box className={classes.nameWrap}>
              <CloudIcon
                aria-hidden
                className={classes.kindIcon}
                fontSize="small"
              />
              <Tooltip
                title={env.name}
                disableHoverListener={env.name.length < 20}
                PopperProps={{ disablePortal: true }}
              >
                <Typography className={classes.envName}>{env.name}</Typography>
              </Tooltip>
            </Box>
            <Tooltip title="More actions" PopperProps={{ disablePortal: true }}>
              <IconButton
                size="small"
                className={classes.menuButton}
                onClick={e => {
                  e.stopPropagation();
                  setMenuAnchor(e.currentTarget);
                }}
                aria-label={`Actions for ${env.name}`}
              >
                <MoreVertIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </Box>

          <Box className={classes.metaRow}>
            <span className={classes.meta}>STATUS:</span>
            <StatusBadge status={badgeStatus} />
            {isBehindUpstream && (
              <Tooltip
                title={
                  <>
                    <div>
                      Behind{' '}
                      {drift!.aheadUpstreams.map(u => u.envName).join(', ')}
                    </div>
                    {drift!.aheadUpstreams[0]?.releaseName && (
                      <div>
                        {drift!.aheadUpstreams[0].envName} on{' '}
                        {drift!.aheadUpstreams[0].releaseName}
                      </div>
                    )}
                  </>
                }
                PopperProps={{ disablePortal: true }}
              >
                <span
                  className={classes.driftBadge}
                  aria-label="behind upstream"
                >
                  <ReportProblemOutlinedIcon fontSize="inherit" />
                  behind
                </span>
              </Tooltip>
            )}
          </Box>

          {hasBinding && release && (
            <Box className={classes.metaRow}>
              <span className={classes.meta}>RELEASE:</span>
              <Tooltip title={release} PopperProps={{ disablePortal: true }}>
                <Typography className={classes.timeText} variant="caption">
                  {shortReleaseName(
                    release,
                    env.binding?.spec?.owner?.agentName,
                  )}
                </Typography>
              </Tooltip>
            </Box>
          )}

          {hasBinding && pending > 0 && (
            <Box className={classes.metaRow}>
              <span className={classes.meta}>PENDING:</span>
              <Typography className={classes.timeText} variant="caption">
                {pending} {pending === 1 ? 'dependency' : 'dependencies'}
              </Typography>
            </Box>
          )}

          {relativeDeployed && (
            <Box className={classes.metaRow}>
              <span className={classes.meta}>DEPLOYED:</span>
              <Typography className={classes.timeText} variant="caption">
                {relativeDeployed}
              </Typography>
            </Box>
          )}

          {showPromote && (
            <Box className={classes.actionRow}>{renderPromoteButton()}</Box>
          )}
        </Box>
      </Box>

      <Menu
        anchorEl={menuAnchor}
        keepMounted
        open={Boolean(menuAnchor)}
        onClose={closeMenu}
        getContentAnchorEl={null}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        onClick={e => e.stopPropagation()}
      >
        <MenuItem
          onClick={() => {
            closeMenu();
            void refetch();
          }}
        >
          <RefreshIcon fontSize="small" style={{ marginRight: 8 }} />
          Refresh
        </MenuItem>
        <MenuItem
          onClick={() => {
            closeMenu();
            onOpenReleases({ release });
          }}
        >
          <ViewListOutlinedIcon fontSize="small" style={{ marginRight: 8 }} />
          Browse releases
        </MenuItem>
        <MenuItem
          disabled={!hasBinding}
          onClick={() => {
            closeMenu();
            onOpenRuntime(env);
          }}
        >
          <DescriptionOutlinedIcon
            fontSize="small"
            style={{ marginRight: 8 }}
          />
          View K8s artifacts
        </MenuItem>
        <Divider />
        <Tooltip
          title={
            hasBinding && !updatePerm.loading && !updatePerm.canUpdate
              ? updatePerm.deniedTooltip
              : locked
          }
          placement="left"
          PopperProps={{ disablePortal: true }}
        >
          <span>
            <MenuItem
              onClick={() => {
                closeMenu();
                onOpenReleases({ release, target: env });
              }}
              disabled={
                !hasBinding ||
                updatePerm.loading ||
                !updatePerm.canUpdate ||
                !!locked
              }
            >
              <HistoryIcon fontSize="small" style={{ marginRight: 8 }} />
              Change release
            </MenuItem>
          </span>
        </Tooltip>
      </Menu>

      {/* One row per promotion target, for an environment that promotes to
          several. A single target uses the button above. */}
      <Menu
        anchorEl={promoteAnchor}
        keepMounted
        open={Boolean(promoteAnchor)}
        onClose={() => setPromoteAnchor(null)}
        getContentAnchorEl={null}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        onClick={e => e.stopPropagation()}
      >
        {promotionTargets.map(target => (
          <PromoteMenuItemRow
            key={target.name}
            target={target}
            promoted={runsSameRelease(target.name)}
            inFlight={
              pendingAction?.kind === 'deploy' &&
              pendingAction.env === envResourceName(target)
            }
            onClick={() => {
              setPromoteAnchor(null);
              promote(target);
            }}
          />
        ))}
      </Menu>
    </Box>
  );
};

/**
 * Single-target Promote button on the tile, gated by
 * `agentreleasebinding:create` and `:update` on the target environment.
 */
function PromotePrimaryButton({
  envName,
  target,
  isPromoting,
  className,
  onClick,
}: {
  envName: string;
  target: PromoteTarget;
  isPromoting: boolean;
  className?: string;
  onClick: (e: ReactMouseEvent<HTMLButtonElement>) => void;
}) {
  const { canPromote, loading, deniedTooltip } = useAgentPromoteToEnvPermission(
    envResourceName(target),
  );
  const tooltip = !canPromote && !loading ? deniedTooltip : '';
  return (
    <Tooltip
      title={tooltip}
      disableHoverListener={!tooltip}
      PopperProps={{ disablePortal: true }}
    >
      <span>
        <Button
          size="small"
          variant="contained"
          color="primary"
          className={className}
          onClick={onClick}
          disabled={isPromoting || loading || !canPromote}
          aria-label={`Promote ${envName} to ${target.name}`}
        >
          {isPromoting ? 'Promoting...' : 'Promote'}
        </Button>
      </span>
    </Tooltip>
  );
}
