import { useState } from 'react';
import {
  Box,
  Button,
  IconButton,
  Tooltip,
  Typography,
} from '@material-ui/core';
import FileCopyOutlinedIcon from '@material-ui/icons/FileCopyOutlined';
import { useEntity } from '@backstage/plugin-catalog-react';
import { Card, Skeleton } from '@openchoreo/backstage-design-system';
import { useOverviewCardStyles } from '../Environments/OverviewCard/styles';
import { useAgentOverviewStyles } from './styles';
import { useAgent, useAgentEnvironments } from './useAgentOverviewData';

/** A prompt longer than this starts collapsed. */
const COLLAPSED_LINES = 12;

/** The prompt to show, and where it comes from. */
interface PromptView {
  text?: string;
  source: string;
}

/**
 * Overview card showing an agent's system prompt as it runs: the text frozen
 * in the release bound to the first environment of the pipeline. Before the
 * agent is deployed it falls back to the Agent's own inline prompt. A long
 * prompt starts collapsed, and it can be copied.
 */
export const AgentSystemPromptCard = () => {
  const cardClasses = useOverviewCardStyles();
  const classes = useAgentOverviewStyles();
  const { entity } = useEntity();
  const agent = useAgent(entity);
  const { environments, loading, releasesLoading } =
    useAgentEnvironments(entity);
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);

  const first = environments[0];
  const frozen = first?.release?.spec?.agent?.systemPrompt;
  const spec = agent.data?.spec?.systemPrompt;

  let view: PromptView | undefined;
  if (first?.release) {
    view = frozen
      ? {
          text: frozen,
          source: `Release ${first.release.metadata.name}, running in ${first.displayName}`,
        }
      : {
          source: `Release ${first.release.metadata.name}, running in ${first.displayName}, has no system prompt.`,
        };
  } else if (!first && spec?.value) {
    view = { text: spec.value, source: 'The Agent. It is not deployed yet.' };
  } else if (!first && spec?.valueFrom?.workloadFile) {
    view = {
      source: `Read from the workload file ${spec.valueFrom.workloadFile} when a release is cut. The agent is not deployed yet.`,
    };
  } else if (!first && agent.data) {
    view = { source: 'This agent has no system prompt.' };
  }

  const waiting =
    loading || agent.loading || (!!first && !first.release && releasesLoading);
  const lines = view?.text?.split('\n').length ?? 0;
  const collapsible = lines > COLLAPSED_LINES;

  return (
    <Card padding={16} className={cardClasses.card}>
      <Box className={cardClasses.cardHeader}>
        <Typography className={cardClasses.cardTitle}>System Prompt</Typography>
        {view?.text && (
          <Tooltip title={copied ? 'Copied' : 'Copy system prompt'}>
            <IconButton
              size="small"
              aria-label="Copy system prompt"
              onClick={() => {
                navigator.clipboard?.writeText(view.text!);
                setCopied(true);
              }}
              onMouseLeave={() => setCopied(false)}
            >
              <FileCopyOutlinedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
      </Box>
      <Box className={cardClasses.content}>
        {waiting && <Skeleton variant="rect" height={160} />}
        {!waiting && !view && (
          <Typography className={classes.empty}>
            The system prompt could not be read.
          </Typography>
        )}
        {!waiting && view && (
          <>
            <Typography className={classes.caption}>{view.source}</Typography>
            {view.text && (
              <Box
                component="pre"
                className={`${classes.promptBox} ${
                  collapsible && !expanded ? classes.promptCollapsed : ''
                }`}
                aria-label="System prompt"
              >
                {view.text}
              </Box>
            )}
            {collapsible && (
              <Box>
                <Button
                  size="small"
                  color="primary"
                  onClick={() => setExpanded(!expanded)}
                  aria-expanded={expanded}
                >
                  {expanded ? 'Show less' : `Show all ${lines} lines`}
                </Button>
              </Box>
            )}
          </>
        )}
      </Box>
    </Card>
  );
};
