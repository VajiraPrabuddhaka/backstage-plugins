import { useState } from 'react';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  Button,
  Chip,
  CircularProgress,
  TextField,
  Typography,
} from '@material-ui/core';
import ExpandMoreIcon from '@material-ui/icons/ExpandMore';
import { JsonViewer } from '@openchoreo/backstage-design-system';
import { CopyButton, useA2AStyles } from '../AgentA2A';
import {
  describeJsonRpcError,
  taskStateLabel,
  type A2ACallOutcome,
} from '../AgentA2A/a2aTask';
import { asRecord, asString } from '../AgentA2A/a2aProtocol';
import type { TurnError } from './conversation';
import type { InspectorExchange } from './usePlaygroundConversation';
import { usePlaygroundStyles } from './styles';

type LookupResult = A2ACallOutcome | { kind: 'failed'; error: TurnError };

function clockTime(at: number): string {
  const date = new Date(at);
  const pad = (n: number, width = 2) => String(n).padStart(width, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(
    date.getSeconds(),
  )}.${pad(date.getMilliseconds(), 3)}`;
}

/** What came back for an exchange, in a few words. */
function outcomeLabel(exchange: InspectorExchange): {
  label: string;
  color: 'default' | 'primary' | 'secondary';
} {
  if (exchange.failure) {
    return {
      label: exchange.failure.status
        ? `HTTP ${exchange.failure.status}`
        : 'Failed',
      color: 'secondary',
    };
  }
  if (!exchange.response) return { label: 'Pending', color: 'default' };
  const { error, result } = exchange.response;
  if (error) return { label: `Error ${error.code}`, color: 'secondary' };
  const record = asRecord(result);
  const state = asString(
    asRecord(asRecord(record?.task)?.status)?.state ??
      asRecord(record?.status)?.state,
  );
  return { label: state ?? 'Result', color: 'primary' };
}

function ExchangeRow({ exchange }: { exchange: InspectorExchange }) {
  const classes = usePlaygroundStyles();
  const a2a = useA2AStyles();
  const [open, setOpen] = useState(false);
  const outcome = outcomeLabel(exchange);
  const response = exchange.failure ?? exchange.response;

  return (
    <Box className={classes.exchange}>
      <Button
        classes={{
          root: classes.exchangeSummary,
          label: classes.exchangeSummaryLabel,
        }}
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
      >
        <span className={a2a.mono}>{clockTime(exchange.startedAt)}</span>
        <Typography
          variant="body2"
          component="span"
          style={{ fontWeight: 600 }}
        >
          {exchange.method}
        </Typography>
        <Chip
          size="small"
          variant="outlined"
          color={outcome.color}
          label={outcome.label}
          className={a2a.chip}
        />
        {exchange.durationMs !== undefined && (
          <span className={a2a.caption}>{exchange.durationMs} ms</span>
        )}
        <Box flex={1} />
        <ExpandMoreIcon
          fontSize="small"
          style={{ transform: open ? 'rotate(180deg)' : undefined }}
        />
      </Button>
      {open && (
        <Box className={classes.exchangeDetails}>
          <Box minWidth={0}>
            <Box
              display="flex"
              alignItems="center"
              justifyContent="space-between"
            >
              <span className={a2a.caption}>Request</span>
              <CopyButton
                text={JSON.stringify(exchange.request, null, 2)}
                label="request JSON"
              />
            </Box>
            <JsonViewer value={exchange.request} maxHeight="320px" />
          </Box>
          <Box minWidth={0}>
            <Box
              display="flex"
              alignItems="center"
              justifyContent="space-between"
            >
              <span className={a2a.caption}>
                {exchange.failure ? 'Failure' : 'Response'}
              </span>
              {response && (
                <CopyButton
                  text={JSON.stringify(response, null, 2)}
                  label="response JSON"
                />
              )}
            </Box>
            {response ? (
              <JsonViewer value={response} maxHeight="320px" />
            ) : (
              <Typography variant="body2" color="textSecondary">
                Waiting for the agent.
              </Typography>
            )}
          </Box>
        </Box>
      )}
    </Box>
  );
}

function lookupSummary(result: LookupResult): string {
  switch (result.kind) {
    case 'task':
      return `${taskStateLabel(result.task.state)}${
        result.task.contextId ? `, context ${result.task.contextId}` : ''
      }`;
    case 'error':
      return describeJsonRpcError(result.error);
    case 'failed':
      return `${result.error.title}: ${result.error.message}`;
    case 'invalid':
      return result.reason;
    default:
      return '';
  }
}

/**
 * The raw JSON-RPC requests the Playground sent to the agent and what came
 * back, oldest first, as in the A2A Inspector. A task can also be read by
 * its id from here, for example to see how a task of an earlier visit
 * ended, as the conversation itself is not kept.
 */
export const PlaygroundInspector = ({
  exchanges,
  onLookup,
  disabled,
}: {
  exchanges: InspectorExchange[];
  onLookup: (taskId: string) => Promise<LookupResult>;
  disabled: boolean;
}) => {
  const classes = usePlaygroundStyles();
  const a2a = useA2AStyles();
  const [taskId, setTaskId] = useState('');
  const [lookup, setLookup] = useState<{
    loading: boolean;
    result?: LookupResult;
  }>({ loading: false });

  const readTask = async () => {
    if (!taskId.trim()) return;
    setLookup({ loading: true });
    const result = await onLookup(taskId);
    setLookup({ loading: false, result });
  };

  return (
    <Accordion className={classes.inspector} variant="outlined">
      <AccordionSummary
        expandIcon={<ExpandMoreIcon />}
        aria-controls="playground-inspector"
        id="playground-inspector-header"
      >
        <Box display="flex" alignItems="center" gridGap={8}>
          <Typography style={{ fontWeight: 600 }}>Inspector</Typography>
          <Chip
            size="small"
            label={`${exchanges.length} JSON-RPC ${
              exchanges.length === 1 ? 'call' : 'calls'
            }`}
            className={a2a.chip}
          />
        </Box>
      </AccordionSummary>
      {/* The Accordion gives its region the id the summary controls. */}
      <AccordionDetails>
        <Box className={classes.inspectorBody}>
          <Typography variant="body2" color="textSecondary">
            The JSON-RPC requests sent to the agent through the A2A proxy of the
            OpenChoreo API, and what came back, oldest first. The API makes a
            send return at once (returnImmediately in A2A 1.0, blocking false in
            A2A 0.3) before it passes it on, and the Playground polls the task.
          </Typography>
          {exchanges.length === 0 ? (
            <Typography variant="body2" color="textSecondary">
              Nothing sent yet.
            </Typography>
          ) : (
            exchanges.map(exchange => (
              <ExchangeRow key={exchange.id} exchange={exchange} />
            ))
          )}
          <Box className={classes.lookup} mt={1}>
            <TextField
              id="playground-inspector-task-id"
              size="small"
              variant="outlined"
              label="Task ID"
              value={taskId}
              onChange={e => setTaskId(e.target.value)}
              disabled={disabled}
              style={{ minWidth: 320 }}
            />
            <Button
              variant="outlined"
              size="small"
              onClick={readTask}
              disabled={disabled || lookup.loading || !taskId.trim()}
              startIcon={
                lookup.loading ? <CircularProgress size={14} /> : undefined
              }
              style={{ textTransform: 'none' }}
            >
              Read task
            </Button>
            {lookup.result && (
              <Typography variant="body2" role="status">
                {lookupSummary(lookup.result)}
              </Typography>
            )}
          </Box>
        </Box>
      </AccordionDetails>
    </Accordion>
  );
};
