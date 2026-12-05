import type { ReactNode } from 'react';
import { Box, Typography } from '@material-ui/core';
import { Link } from '@backstage/core-components';
import { EntityRefLink, useEntity } from '@backstage/plugin-catalog-react';
import {
  CHOREO_ANNOTATIONS,
  getRepositoryUrl,
  type ModelsCompleteComponent,
} from '@openchoreo/backstage-plugin-common';
import {
  Card,
  Skeleton,
  StatusBadge,
} from '@openchoreo/backstage-design-system';
import { useOverviewCardStyles } from '../Environments/OverviewCard/styles';
import { useAgentOverviewStyles } from './styles';
import { useAgent } from './useAgentOverviewData';
import { BreakableText } from './BreakableText';
import {
  agentBuildSource,
  readinessOf,
  systemPromptSource,
  type AgentBuildSource,
  type Readiness,
} from './agentOverviewUtils';

function ReadinessBadge({ readiness }: { readiness: Readiness }) {
  if (readiness.state === 'ready') {
    return <StatusBadge status="success" label="Ready" showIcon />;
  }
  if (readiness.state === 'not-ready') {
    return (
      <StatusBadge
        status="warning"
        label={
          readiness.reason ? `Not ready: ${readiness.reason}` : 'Not ready'
        }
        showIcon
      />
    );
  }
  return <StatusBadge status="unknown" label="Unknown" showIcon />;
}

/** The repository's web address at the branch and path the agent builds. */
function repositoryLink(source: AgentBuildSource): string | undefined {
  return getRepositoryUrl({
    componentWorkflow: {
      parameters: {
        repository: {
          url: source.repositoryUrl,
          revision: { branch: source.branch },
          appPath: source.appPath,
        },
      },
    },
  } as unknown as ModelsCompleteComponent);
}

function BuildSource({ source }: { source?: AgentBuildSource }) {
  const classes = useAgentOverviewStyles();
  if (!source) {
    return <>Not built by OpenChoreo</>;
  }
  const link = source.repositoryUrl ? repositoryLink(source) : undefined;
  const repository = source.repositoryUrl
    ?.replace(/^https?:\/\//, '')
    .replace(/\.git$/, '');
  return (
    <>
      {repository && link && (
        <Link to={link}>
          <BreakableText text={repository} />
        </Link>
      )}
      {repository && !link && <BreakableText text={repository} />}
      {!repository && '—'}
      {source.branch && (
        <span className={classes.caption}>
          Branch {source.branch}
          {source.appPath ? `, path ${source.appPath}` : ''}
        </span>
      )}
      <span className={classes.caption}>
        Built with {source.workflowKind ?? 'Workflow'} {source.workflowName}
      </span>
    </>
  );
}

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  const classes = useAgentOverviewStyles();
  return (
    <Box className={classes.infoRow}>
      <Typography className={classes.infoLabel}>{label}</Typography>
      <Typography className={classes.infoValue} component="div">
        {children}
      </Typography>
    </Box>
  );
}

/**
 * Overview card summarising an agent: the (Cluster)AgentType that runs it,
 * its project, whether it is ready, whether new releases deploy on their own,
 * where it is built from, and where its system prompt comes from. The type and
 * project come from the catalog entity; the rest is read live from the Agent.
 */
export const AgentSummaryCard = () => {
  const cardClasses = useOverviewCardStyles();
  const classes = useAgentOverviewStyles();
  const { entity } = useEntity();
  const { data: agent, loading, error } = useAgent(entity);

  const annotations = entity.metadata.annotations ?? {};
  const namespace = entity.metadata.namespace ?? 'default';
  const typeName = annotations[CHOREO_ANNOTATIONS.AGENT_TYPE];
  const isClusterType =
    annotations[CHOREO_ANNOTATIONS.AGENT_TYPE_KIND] === 'ClusterAgentType';
  const project = annotations[CHOREO_ANNOTATIONS.PROJECT];
  const readiness = readinessOf(agent);

  const live = (render: () => ReactNode) => {
    if (loading) return <Skeleton variant="text" width="60%" />;
    if (error || !agent) return '—';
    return render();
  };

  return (
    <Card padding={16} className={cardClasses.card}>
      <Box className={cardClasses.cardHeader}>
        <Typography className={cardClasses.cardTitle}>Agent</Typography>
        {!loading && agent && <ReadinessBadge readiness={readiness} />}
      </Box>

      <Box className={cardClasses.content} style={{ gap: 0 }}>
        <InfoRow label="Agent type">
          {typeName ? (
            <EntityRefLink
              entityRef={{
                kind: isClusterType ? 'clusteragenttype' : 'agenttype',
                namespace: isClusterType ? 'openchoreo-cluster' : namespace,
                name: typeName,
              }}
            />
          ) : (
            '—'
          )}
          {isClusterType && (
            <span className={classes.caption}>Cluster agent type</span>
          )}
        </InfoRow>
        <InfoRow label="Project">
          {project ? (
            <EntityRefLink
              entityRef={{ kind: 'system', namespace, name: project }}
            />
          ) : (
            '—'
          )}
        </InfoRow>
        {readiness.state === 'not-ready' && readiness.message && (
          <InfoRow label="Status">{readiness.message}</InfoRow>
        )}
        <InfoRow label="Auto deploy">
          {live(() =>
            agent?.spec?.autoDeploy ? (
              <>
                On
                <span className={classes.caption}>
                  Each new release deploys to the first environment
                </span>
              </>
            ) : (
              'Off'
            ),
          )}
        </InfoRow>
        <InfoRow label="Build">
          {live(() => (
            <BuildSource source={agentBuildSource(agent)} />
          ))}
        </InfoRow>
        <InfoRow label="Latest release">
          {live(() =>
            agent?.status?.latestRelease?.name ? (
              <span className={classes.mono}>
                {agent.status.latestRelease.name}
              </span>
            ) : (
              'None yet'
            ),
          )}
        </InfoRow>
        <InfoRow label="System prompt">
          {live(() => systemPromptSource(agent) ?? 'None')}
        </InfoRow>
        {error && (
          <Typography variant="body2" color="error">
            Failed to load the agent: {error.message}
          </Typography>
        )}
      </Box>
    </Card>
  );
};
