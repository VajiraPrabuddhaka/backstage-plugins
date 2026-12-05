import { useState } from 'react';
import {
  Box,
  Button,
  Chip,
  IconButton,
  Tab,
  Tabs,
  Tooltip,
  Typography,
} from '@material-ui/core';
import { Link } from '@backstage/core-components';
import CheckCircleIcon from '@material-ui/icons/CheckCircleOutlined';
import ScheduleIcon from '@material-ui/icons/Schedule';
import HelpOutlineIcon from '@material-ui/icons/HelpOutline';
import RefreshIcon from '@material-ui/icons/Refresh';
import CloudOffIcon from '@material-ui/icons/CloudOff';
import { EntityRefLink, useEntity } from '@backstage/plugin-catalog-react';
import {
  Card,
  Skeleton,
  StatusBadge,
} from '@openchoreo/backstage-design-system';
import { useOverviewCardStyles } from '../Environments/OverviewCard/styles';
import { useAgentOverviewStyles } from './styles';
import { useAgent, useAgentEnvironments } from './useAgentOverviewData';
import { BreakableText } from './BreakableText';
import {
  buildAgentWiring,
  readinessOf,
  type AgentEnvironment,
  type WiringTarget,
} from './agentOverviewUtils';

function TargetState({ target }: { target: WiringTarget }) {
  const classes = useAgentOverviewStyles();
  if (target.state === 'resolved') {
    return (
      <Box className={classes.targetStatus}>
        <CheckCircleIcon
          className={`${classes.statusIcon} ${classes.resolved}`}
          aria-label="Resolved"
        />
        <Typography className={classes.infoValue} component="div">
          {target.url ? (
            <span className={classes.mono}>{target.url}</span>
          ) : (
            'Outputs bound'
          )}
          {target.envVars.length > 0 && (
            <span className={classes.caption}>
              as {target.envVars.join(', ')}
            </span>
          )}
        </Typography>
      </Box>
    );
  }
  const pending = target.state === 'pending';
  const Icon = pending ? ScheduleIcon : HelpOutlineIcon;
  return (
    <Box className={classes.targetStatus}>
      <Icon
        className={`${classes.statusIcon} ${
          pending ? classes.pending : classes.unresolved
        }`}
        aria-label={pending ? 'Pending' : 'Not resolved'}
      />
      <Typography className={classes.infoValue} component="div">
        {target.reason ?? (pending ? 'Pending' : 'Not resolved yet')}
        {target.envVars.length > 0 && (
          <span className={classes.caption}>
            for {target.envVars.join(', ')}
          </span>
        )}
      </Typography>
    </Box>
  );
}

function TargetRow({ target }: { target: WiringTarget }) {
  const classes = useAgentOverviewStyles();
  const isMcp = target.key.startsWith('mcp:');
  return (
    <Box className={classes.target}>
      <Box minWidth={0}>
        <Typography
          className={classes.targetName}
          variant="body2"
          component="div"
        >
          {target.entityRef ? (
            <EntityRefLink entityRef={target.entityRef} />
          ) : (
            target.name
          )}
          {target.detail && (
            <Typography variant="body2" color="textSecondary" component="span">
              {target.detail}
            </Typography>
          )}
        </Typography>
        {isMcp && (
          <span className={classes.caption}>
            {target.tools && target.tools.length > 0
              ? `${target.tools.length} allowed ${
                  target.tools.length === 1 ? 'tool' : 'tools'
                }`
              : 'All tools of the server'}
          </span>
        )}
      </Box>
      <TargetState target={target} />
      {target.tools && target.tools.length > 0 && (
        <Box className={classes.toolList} aria-label="Allowed tools">
          {target.tools.map(tool => (
            <Chip
              key={tool}
              size="small"
              variant="outlined"
              label={tool}
              className={classes.toolChip}
            />
          ))}
        </Box>
      )}
    </Box>
  );
}

function TargetSection({
  title,
  targets,
  empty,
}: {
  title: string;
  targets: WiringTarget[];
  empty: string;
}) {
  const classes = useAgentOverviewStyles();
  return (
    <Box className={classes.section}>
      <Typography className={classes.sectionTitle} component="h3">
        {title} ({targets.length})
      </Typography>
      {targets.length === 0 ? (
        <Typography className={classes.empty}>{empty}</Typography>
      ) : (
        targets.map(target => <TargetRow key={target.key} target={target} />)
      )}
    </Box>
  );
}

function EnvironmentWiring({
  environment,
  latestRelease,
  releasesLoading,
}: {
  environment: AgentEnvironment;
  latestRelease?: string;
  releasesLoading: boolean;
}) {
  const classes = useAgentOverviewStyles();
  const { binding, release } = environment;
  const releaseName = binding.spec?.releaseName;
  const readiness = readinessOf(binding);
  const wiring = buildAgentWiring(release, binding);
  const image = release?.spec?.workload?.container?.image;

  let badge = <StatusBadge status="unknown" label="Unknown" showIcon />;
  if (binding.spec?.state === 'Undeploy') {
    badge = <StatusBadge status="undeployed" showIcon />;
  } else if (readiness.state === 'ready') {
    badge = <StatusBadge status="success" label="Ready" showIcon />;
  } else if (readiness.state === 'not-ready') {
    badge = (
      <Tooltip title={readiness.message ?? ''}>
        <span>
          <StatusBadge
            status="warning"
            label={readiness.reason ?? 'Not ready'}
            showIcon
          />
        </span>
      </Tooltip>
    );
  }

  return (
    <>
      <Box className={classes.envHeader}>
        {badge}
        <Typography className={classes.infoValue} component="div">
          Runs{' '}
          {releaseName ? (
            <span className={classes.mono}>{releaseName}</span>
          ) : (
            'no release yet'
          )}
          {releaseName && releaseName === latestRelease && ' (latest)'}
          {image && (
            <span className={classes.caption}>
              Image{' '}
              <span className={classes.mono}>
                <BreakableText text={image} />
              </span>
            </span>
          )}
        </Typography>
      </Box>
      {releaseName && !release && releasesLoading && (
        <Skeleton variant="rect" height={120} />
      )}
      {releaseName && !release && !releasesLoading && (
        <Typography className={classes.empty}>
          The release {releaseName} could not be read.
        </Typography>
      )}
      {release && (
        <>
          <TargetSection
            title="Models"
            targets={wiring.models}
            empty="No model Resources or Endpoints."
          />
          <TargetSection
            title="MCP servers"
            targets={wiring.mcp}
            empty="No MCP servers."
          />
          <TargetSection
            title="A2A peers"
            targets={wiring.a2a}
            empty="No other agents."
          />
        </>
      )}
    </>
  );
}

/**
 * Overview card showing what an agent is wired to in each environment it is
 * deployed to: the release it runs there, and each model Resource, MCP server
 * (with the tools it may use) and A2A peer of that release, with the address
 * the binding resolved for it or the reason it has not yet. Targets link to
 * their catalog entities, and the card links to the Deploy tab, where the
 * agent is promoted and rolled back.
 */
export const AgentWiringCard = () => {
  const cardClasses = useOverviewCardStyles();
  const classes = useAgentOverviewStyles();
  const { entity } = useEntity();
  const { data: agent } = useAgent(entity);
  const { environments, loading, releasesLoading, error, refetch } =
    useAgentEnvironments(entity);
  const [selected, setSelected] = useState<string | undefined>(undefined);
  const [refreshing, setRefreshing] = useState(false);

  const current =
    environments.find(env => env.name === selected) ?? environments[0];

  const refresh = async () => {
    setRefreshing(true);
    try {
      await refetch();
    } finally {
      setRefreshing(false);
    }
  };

  let body;
  if (loading) {
    body = <Skeleton variant="rect" height={220} />;
  } else if (error) {
    body = (
      <Typography variant="body2" color="error">
        Failed to load the agent's deployments: {error.message}
      </Typography>
    );
  } else if (!current) {
    body = (
      <Box className={cardClasses.disabledState}>
        <CloudOffIcon className={cardClasses.disabledIcon} />
        <Typography variant="body2">Not deployed to any environment</Typography>
        <Typography variant="caption" color="textSecondary">
          The wiring shows once a release of the agent is bound to an
          environment.
        </Typography>
      </Box>
    );
  } else {
    body = (
      <>
        <Tabs
          value={current.name}
          onChange={(_, value) => setSelected(value)}
          indicatorColor="primary"
          textColor="primary"
          variant="scrollable"
          scrollButtons="auto"
          className={classes.tabs}
          aria-label="Environments"
        >
          {environments.map(env => (
            <Tab
              key={env.name}
              value={env.name}
              label={env.displayName}
              className={classes.tab}
            />
          ))}
        </Tabs>
        <EnvironmentWiring
          environment={current}
          latestRelease={agent?.status?.latestRelease?.name}
          releasesLoading={releasesLoading}
        />
      </>
    );
  }

  return (
    <Card padding={16} className={cardClasses.card}>
      <Box className={cardClasses.cardHeader}>
        <Typography className={cardClasses.cardTitle}>Wiring</Typography>
        <Box className={classes.headerActions}>
          <Tooltip title="Refresh">
            <span>
              <IconButton
                size="small"
                onClick={refresh}
                disabled={refreshing || loading}
                aria-label="Refresh wiring"
              >
                <RefreshIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
        </Box>
      </Box>
      <Box className={cardClasses.content} style={{ gap: 0 }}>
        {body}
      </Box>
      <Box className={cardClasses.actions}>
        <Link to="environments" style={{ textDecoration: 'none' }}>
          <Button variant="outlined" color="primary" size="small">
            Go to Deploy
          </Button>
        </Link>
      </Box>
    </Card>
  );
};
