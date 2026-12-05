import { useEffect, useState } from 'react';
import {
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControlLabel,
  IconButton,
  MenuItem,
  Switch,
  TextField,
  Tooltip,
  Typography,
} from '@material-ui/core';
import SettingsOutlinedIcon from '@material-ui/icons/SettingsOutlined';
import CloseIcon from '@material-ui/icons/Close';
import clsx from 'clsx';
import { useApi } from '@backstage/core-plugin-api';
import { useEntity } from '@backstage/plugin-catalog-react';
import { stringifyEntityRef } from '@backstage/catalog-model';
import {
  useAgentPromoteToEnvPermission,
  useOpenChoreoMutation,
  useResourceDefinitionPermission,
} from '@openchoreo/backstage-plugin-react';
import {
  openChoreoClientApiRef,
  type AgentDeployEnvironment,
} from '../../api/OpenChoreoClientApi';
import { getErrorMessage } from '../../utils/errorUtils';
import { useEnvironmentDetailPanelStyles } from '../Environments/styles';
import { useResourceSetupCardCompactStyles } from '../ResourceEnvironments/styles';
import { formatRelativeTime } from '../Environments/components/releaseFormatters';
import {
  useAgentEnvironmentsContext,
  type AgentDeployVerb,
} from './AgentEnvironmentsContext';
import { envResourceName, releaseMove } from './agentEnvironmentUtils';

/** Compact Set up tile at the start of the agent deploy canvas. */
export const AgentSetupCard = ({ selected }: { selected: boolean }) => {
  const classes = useResourceSetupCardCompactStyles();
  return (
    <Box
      className={clsx(classes.setupCard, { [classes.cardSelected]: selected })}
    >
      <Box className={classes.titleRow}>
        <SettingsOutlinedIcon className={classes.titleIcon} />
        <Typography className={classes.title}>Set up</Typography>
      </Box>
      <Typography className={classes.hint}>Deploy a release</Typography>
    </Box>
  );
};

/**
 * Turns auto deploy of the agent on or off, after a confirmation, as the
 * Component Set up pane does. Gated by `openchoreo.agent.update`, as it
 * changes the Agent.
 */
function AutoDeploySwitch({ firstEnvName }: { firstEnvName: string }) {
  const { entity } = useEntity();
  const client = useApi(openChoreoClientApiRef);
  const { autoDeploy, refetch } = useAgentEnvironmentsContext();
  const permission = useResourceDefinitionPermission();
  const ref = stringifyEntityRef(entity);
  const [pending, setPending] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { mutate, isLoading } = useOpenChoreoMutation(
    (next: boolean) => client.setAgentAutoDeploy(entity, next),
    {
      invalidates: [
        ['agent', ref],
        ['agent-environment-info', ref],
        ['agent-release-bindings', ref],
      ],
    },
  );

  const confirm = async () => {
    if (pending === null) return;
    const next = pending;
    setPending(null);
    setError(null);
    try {
      await mutate(next);
      await refetch();
    } catch (err) {
      setError(`Failed to update auto deploy: ${getErrorMessage(err)}`);
    }
  };

  const denied =
    !permission.loading && !permission.canUpdate
      ? permission.updateDeniedTooltip ||
        'You do not have permission to change this agent'
      : '';

  return (
    <>
      <Box display="flex" alignItems="center">
        <Tooltip title={denied} disableHoverListener={!denied}>
          <FormControlLabel
            control={
              <Switch
                checked={autoDeploy}
                onChange={e => setPending(e.target.checked)}
                name="autoDeploy"
                color="primary"
                disabled={isLoading || permission.loading || !!denied}
              />
            }
            label={<Typography variant="body2">Auto Deploy</Typography>}
          />
        </Tooltip>
        {isLoading && (
          <Box
            display="flex"
            alignItems="center"
            gridGap={4}
            aria-live="polite"
          >
            <CircularProgress size={12} />
            <Typography variant="caption" color="textSecondary">
              Saving…
            </Typography>
          </Box>
        )}
      </Box>
      {error && (
        <Typography variant="caption" color="error">
          {error}
        </Typography>
      )}
      <Dialog
        open={pending !== null}
        onClose={() => setPending(null)}
        maxWidth="sm"
        fullWidth
        aria-labelledby="agent-auto-deploy-dialog-title"
      >
        <DialogTitle id="agent-auto-deploy-dialog-title">
          {pending ? 'Enable' : 'Disable'} Auto Deploy?
        </DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" color="textSecondary">
            {pending
              ? `The Agent controller then cuts a release each time the agent or its workload changes, deploys it to ${firstEnvName}, and keeps ${firstEnvName} on the latest release, so ${firstEnvName} moves to the latest release now.`
              : `New releases are then deployed to ${firstEnvName} by hand, and ${firstEnvName} can be rolled back to an earlier release. The Agent controller also stops cutting a release when the agent changes.`}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPending(null)}>Cancel</Button>
          <Button onClick={confirm} color="primary" variant="contained">
            Confirm
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

/**
 * Right-pane body for the Set up tile: auto deploy, and the deploy of one of
 * the agent's releases (the latest by default) to the first environment of
 * the pipeline, from where it is promoted forward. With auto deploy on, the
 * Agent controller deploys each new release there itself.
 */
export const AgentSetupDetailPane = ({
  firstEnvironment,
  onClose,
}: {
  firstEnvironment: AgentDeployEnvironment;
  onClose: () => void;
}) => {
  const classes = useEnvironmentDetailPanelStyles();
  const {
    autoDeploy,
    releases,
    releasesLoading,
    pendingAction,
    onDeploy,
    onOpenReleases,
  } = useAgentEnvironmentsContext();
  const targetEnv = envResourceName(firstEnvironment);
  const { canPromote, loading, deniedTooltip } =
    useAgentPromoteToEnvPermission(targetEnv);

  const latest =
    firstEnvironment.latestRelease ?? releases[0]?.metadata.name ?? undefined;
  const [selected, setSelected] = useState<string>('');
  useEffect(() => {
    if (!selected && latest) setSelected(latest);
  }, [selected, latest]);

  const current = firstEnvironment.releaseName;
  const isDeploying =
    pendingAction?.kind === 'deploy' && pendingAction.env === targetEnv;
  const alreadyThere = !!selected && selected === current;

  let description: string;
  if (releasesLoading && releases.length === 0) {
    description = 'Loading the releases of the agent...';
  } else if (releases.length === 0) {
    description =
      'This agent has no release yet. The Agent controller cuts one once the agent and its type are valid, for example after its first build.';
  } else if (autoDeploy) {
    description = `Auto deploy is on, so each new release of the agent is deployed to ${firstEnvironment.name} as soon as it is cut. Turn it off to deploy another release there, or to roll ${firstEnvironment.name} back.`;
  } else if (current) {
    description = `${firstEnvironment.name} runs ${current}. Pick a release to deploy there, or promote the one it runs forward from the pipeline.`;
  } else {
    description = `Pick a release to deploy to ${firstEnvironment.name}, the first environment in the pipeline. From there, promote it forward.`;
  }

  let tooltip = '';
  if (autoDeploy) tooltip = 'Turn off auto deploy to pick a release';
  else if (!canPromote && !loading) tooltip = deniedTooltip;
  else if (alreadyThere) tooltip = `${firstEnvironment.name} runs this release`;

  const deploy = () => {
    if (!selected) return;
    let verb: AgentDeployVerb = 'deploy';
    if (current) {
      verb =
        releaseMove(releases, current, selected) === 'rollback'
          ? 'rollback'
          : 'forward';
    }
    void onDeploy(targetEnv, selected, verb);
  };

  return (
    <Box className={classes.panel}>
      <Box className={classes.setupHeader}>
        <Box className={classes.headerTopRow}>
          <Box className={classes.headerNameRow}>
            <SettingsOutlinedIcon
              className={classes.headerKindIcon}
              fontSize="small"
              aria-hidden
            />
            <Typography className={classes.envName}>Set up</Typography>
          </Box>
          <IconButton
            size="small"
            onClick={onClose}
            aria-label="Close detail panel"
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        </Box>
      </Box>

      <Box className={classes.setupBody}>
        <AutoDeploySwitch firstEnvName={firstEnvironment.name} />
        <Divider style={{ margin: '12px 0' }} />

        <Typography variant="subtitle2" gutterBottom>
          Release
        </Typography>
        <Typography variant="body2" color="textSecondary" paragraph>
          {description}
        </Typography>

        {releases.length > 0 && (
          <TextField
            select
            variant="outlined"
            size="small"
            label="Release"
            value={selected}
            disabled={autoDeploy}
            onChange={e => setSelected(e.target.value)}
            SelectProps={{ MenuProps: { getContentAnchorEl: null } }}
          >
            {releases.map(release => {
              const name = release.metadata.name;
              const notes = [
                formatRelativeTime(release.metadata.creationTimestamp),
                ...(name === firstEnvironment.latestRelease ? ['latest'] : []),
                ...(name === current ? [`in ${firstEnvironment.name}`] : []),
              ].filter(Boolean);
              return (
                <MenuItem key={name} value={name}>
                  {name}
                  {notes.length > 0 && (
                    <Typography
                      component="span"
                      variant="caption"
                      color="textSecondary"
                      style={{ marginLeft: 8 }}
                    >
                      {notes.join(' · ')}
                    </Typography>
                  )}
                </MenuItem>
              );
            })}
          </TextField>
        )}

        {releases.length > 0 && (
          <Box mt={1}>
            <Button
              size="small"
              color="primary"
              onClick={() =>
                onOpenReleases({
                  release: selected || undefined,
                  compareWith: current,
                  target: firstEnvironment,
                })
              }
            >
              Browse and compare releases
            </Button>
          </Box>
        )}

        <Box mt="auto" pt={2} display="flex" justifyContent="flex-end">
          <Tooltip title={tooltip} disableHoverListener={!tooltip}>
            <span>
              <Button
                variant="contained"
                color="primary"
                disabled={
                  autoDeploy ||
                  !selected ||
                  alreadyThere ||
                  isDeploying ||
                  loading ||
                  !canPromote
                }
                onClick={deploy}
              >
                {isDeploying
                  ? 'Deploying...'
                  : `Deploy to ${firstEnvironment.name}`}
              </Button>
            </span>
          </Tooltip>
        </Box>
      </Box>
    </Box>
  );
};
