import { Box, Chip, Typography } from '@material-ui/core';
import CategoryIcon from '@material-ui/icons/Category';
import AccessTimeIcon from '@material-ui/icons/AccessTime';
import { parseEntityRef } from '@backstage/catalog-model';
import { EntityRefLink, useEntity } from '@backstage/plugin-catalog-react';
import { Card } from '@openchoreo/backstage-design-system';
import {
  CHOREO_ANNOTATIONS,
  RELATION_HAS_INSTANCE,
} from '@openchoreo/backstage-plugin-common';
import { useDataplaneOverviewStyles } from '../DataplaneOverview/styles';

function formatDate(isoString: string): string {
  const date = new Date(isoString);
  return Number.isNaN(date.getTime())
    ? isoString
    : date.toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });
}

/**
 * Overview card of an AgentType or ClusterAgentType: where its agents run
 * (the workload type), the runtime objects it renders, and the agents that
 * name it.
 */
export const AgentTypeOverviewCard = () => {
  const classes = useDataplaneOverviewStyles();
  const { entity } = useEntity();
  const spec = (entity.spec ?? {}) as {
    workloadType?: string;
    resources?: string[];
  };
  const createdAt =
    entity.metadata.annotations?.[CHOREO_ANNOTATIONS.CREATED_AT];
  const agents = (entity.relations ?? [])
    .filter(r => r.type === RELATION_HAS_INSTANCE)
    .map(r => parseEntityRef(r.targetRef))
    .filter(ref => ref.kind.toLowerCase() === 'agent');
  const resources = spec.resources ?? [];

  return (
    <Card padding={24} className={classes.card}>
      <Box className={classes.cardHeader}>
        <Typography variant="h5">Agent Type Details</Typography>
      </Box>

      <Box className={classes.statusGrid}>
        <Box className={classes.statusItem}>
          <CategoryIcon className={classes.statusIcon} />
          <Box>
            <Typography className={classes.statusLabel}>
              Workload Type
            </Typography>
            <Chip label={spec.workloadType ?? 'Unknown'} size="small" />
          </Box>
        </Box>
        {createdAt && (
          <Box className={classes.statusItem}>
            <AccessTimeIcon className={classes.statusIcon} />
            <Box>
              <Typography className={classes.statusLabel}>Created</Typography>
              <Typography className={classes.statusValue}>
                {formatDate(createdAt)}
              </Typography>
            </Box>
          </Box>
        )}
      </Box>

      {resources.length > 0 && (
        <Box mt={2}>
          <Typography className={classes.statusLabel} gutterBottom>
            Renders ({resources.length})
          </Typography>
          <Box display="flex" flexWrap="wrap" gridGap={8}>
            {resources.map(id => (
              <Chip key={id} label={id} size="small" variant="outlined" />
            ))}
          </Box>
        </Box>
      )}

      <Box mt={2}>
        <Typography className={classes.statusLabel} gutterBottom>
          Agents ({agents.length})
        </Typography>
        {agents.length === 0 ? (
          <Typography className={classes.statusValue}>
            No agent uses this type yet.
          </Typography>
        ) : (
          <Box display="flex" flexWrap="wrap" gridGap={12}>
            {agents.map(ref => (
              <EntityRefLink
                key={`${ref.namespace}/${ref.name}`}
                entityRef={ref}
              />
            ))}
          </Box>
        )}
      </Box>
    </Card>
  );
};
