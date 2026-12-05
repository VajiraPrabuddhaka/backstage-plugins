import { Box, Chip, Typography } from '@material-ui/core';
import FolderOpenIcon from '@material-ui/icons/FolderOpenOutlined';
import { useEntity } from '@backstage/plugin-catalog-react';
import { Card, Skeleton } from '@openchoreo/backstage-design-system';
import { useOverviewCardStyles } from '../Environments/OverviewCard/styles';
import { useAgentOverviewStyles } from './styles';
import { useAgent } from './useAgentOverviewData';
import { BreakableText } from './BreakableText';

function formatParameter(value: unknown): string {
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
}

/** `image` reads better as a label than as a key. */
function parameterLabel(key: string): string {
  return key.charAt(0).toUpperCase() + key.slice(1);
}

/**
 * Overview card listing the files and folders an agent works with: each
 * workspace volume with its type (e.g. `skill`) and the parameters the
 * AgentType reads for it, such as the image a skill is pulled from.
 */
export const AgentWorkspaceCard = () => {
  const cardClasses = useOverviewCardStyles();
  const classes = useAgentOverviewStyles();
  const { entity } = useEntity();
  const { data: agent, loading, error } = useAgent(entity);
  const volumes = agent?.spec?.workspace?.volumes ?? [];

  let body;
  if (loading) {
    body = <Skeleton variant="rect" height={80} />;
  } else if (error) {
    body = (
      <Typography variant="body2" color="error">
        Failed to load the agent: {error.message}
      </Typography>
    );
  } else if (volumes.length === 0) {
    body = (
      <Box className={cardClasses.disabledState}>
        <FolderOpenIcon className={cardClasses.disabledIcon} />
        <Typography variant="body2">No workspace volumes</Typography>
      </Box>
    );
  } else {
    body = volumes.map(volume => (
      <Box key={volume.name} className={classes.volume}>
        <Box className={classes.volumeHeader}>
          <Typography variant="body2" style={{ fontWeight: 500 }}>
            {volume.name}
          </Typography>
          <Chip
            size="small"
            label={volume.type}
            color={volume.type === 'skill' ? 'primary' : 'default'}
            variant="outlined"
            className={classes.typeChip}
          />
        </Box>
        {Object.entries(volume.parameters ?? {}).map(([key, value]) => (
          <Box key={key} className={classes.parameter}>
            <Typography className={classes.caption}>
              {parameterLabel(key)}
            </Typography>
            <Typography className={`${classes.infoValue} ${classes.mono}`}>
              <BreakableText text={formatParameter(value)} />
            </Typography>
          </Box>
        ))}
      </Box>
    ));
  }

  return (
    <Card padding={16} className={cardClasses.card}>
      <Box className={cardClasses.cardHeader}>
        <Typography className={cardClasses.cardTitle}>Workspace</Typography>
        {volumes.length > 0 && (
          <Typography variant="body2" color="textSecondary">
            {volumes.length} {volumes.length === 1 ? 'volume' : 'volumes'}
          </Typography>
        )}
      </Box>
      <Box className={cardClasses.content} style={{ gap: 0 }}>
        {body}
      </Box>
    </Card>
  );
};
