import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import {
  Box,
  Button,
  Chip,
  CircularProgress,
  IconButton,
  MenuItem,
  TextField,
  Tooltip,
  Typography,
} from '@material-ui/core';
import AddCommentOutlinedIcon from '@material-ui/icons/AddCommentOutlined';
import SendIcon from '@material-ui/icons/Send';
import StopIcon from '@material-ui/icons/Stop';
import { EmptyState, MarkdownContent } from '@backstage/core-components';
import { useApi } from '@backstage/core-plugin-api';
import { useEntity } from '@backstage/plugin-catalog-react';
import { stringifyEntityRef, type Entity } from '@backstage/catalog-model';
import { Link as RouterLink } from 'react-router-dom';
import {
  Card,
  PageLoader,
  Skeleton,
  StatusBadge,
  type StatusType,
} from '@openchoreo/backstage-design-system';
import {
  ForbiddenState,
  useAgentInvokePermission,
  useEntityPagePath,
  useOpenChoreoQuery,
  useQueryParams,
} from '@openchoreo/backstage-plugin-react';
import {
  openChoreoClientApiRef,
  type AgentDeployEnvironment,
} from '../../api/OpenChoreoClientApi';
import { getErrorMessage, isForbiddenError } from '../../utils/errorUtils';
import { NoEnvironmentsEmptyState } from '../Environments/components/NoEnvironmentsEmptyState';
import { useOverviewCardStyles } from '../Environments/OverviewCard/styles';
import { envResourceName } from '../AgentEnvironments/agentEnvironmentUtils';
import { agentEnvironmentsQueryKey } from '../AgentEnvironments/queryKeys';
import { a2aEndpointOf } from '../AgentConnect/connectUtils';
import {
  CopyButton,
  Notice,
  describeA2AError,
  detectA2AProtocol,
  protocolLabel,
  summarizeAgentCard,
  useA2AStyles,
  useAgentCard,
} from '../AgentA2A';
import { taskStateLabel } from '../AgentA2A/a2aTask';
import { formatElapsed, isActivePhase, type Turn } from './conversation';
import {
  POLL_TIMEOUT_MS,
  usePlaygroundConversation,
} from './usePlaygroundConversation';
import { PlaygroundInspector } from './PlaygroundInspector';
import { usePlaygroundStyles } from './styles';

/** The badge of a turn: the state of its task, or where the turn is. */
function turnBadge(turn: Turn): { status: StatusType; label: string } {
  if (turn.phase === 'sending') return { status: 'info', label: 'Sending' };
  if (turn.phase === 'canceling') {
    return { status: 'info', label: 'Canceling' };
  }
  if (turn.phase === 'stopped') {
    return { status: 'warning', label: 'Stopped waiting' };
  }
  if (!turn.task) {
    return turn.phase === 'failed'
      ? { status: 'failed', label: 'Failed' }
      : { status: 'success', label: 'Replied' };
  }
  const label = taskStateLabel(turn.task.state);
  switch (turn.task.state) {
    case 'completed':
      return { status: 'success', label };
    case 'failed':
    case 'rejected':
      return { status: 'failed', label };
    case 'input-required':
    case 'auth-required':
      return { status: 'warning', label };
    case 'canceled':
      return { status: 'default', label };
    case 'unknown':
      return { status: 'unknown', label };
    default:
      return turn.phase === 'failed'
        ? { status: 'failed', label: 'Failed' }
        : { status: 'info', label };
  }
}

/** The time now, ticking every second while active. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

/** One message of the user, and the reply and task state of the agent. */
function TurnView({
  turn,
  isLast,
  onCancel,
  onCheckAgain,
}: {
  turn: Turn;
  isLast: boolean;
  onCancel: () => void;
  onCheckAgain: () => void;
}) {
  const classes = usePlaygroundStyles();
  const a2a = useA2AStyles();
  const active = isActivePhase(turn.phase);
  const now = useNow(active);
  const elapsed = (turn.endedAt ?? now) - turn.startedAt;
  const badge = turnBadge(turn);
  const canCheckAgain =
    isLast &&
    !!turn.task &&
    (turn.phase === 'stopped' || turn.phase === 'failed');

  return (
    <>
      <Box className={classes.userBubble} aria-label="Your message">
        {turn.text}
      </Box>
      <Box className={classes.agentBlock} aria-label="Agent reply">
        {turn.reply && (
          <Box className={classes.agentBubble}>
            {/* CommonMark, so raw HTML in a reply shows as text. Images are
                not loaded, as a reply could point them at anything. */}
            <MarkdownContent
              content={turn.reply}
              dialect="common-mark"
              linkTarget="_blank"
              transformImageUri={() => ''}
            />
          </Box>
        )}
        {!turn.reply && active && (
          <Box className={`${classes.agentBubble} ${classes.working}`}>
            <CircularProgress size={14} />
            <Typography variant="body2" component="span">
              {turn.phase === 'sending'
                ? 'Sending the message'
                : 'The agent is working on it'}
            </Typography>
          </Box>
        )}
        {!!turn.otherParts && (
          <Typography className={a2a.caption}>
            The reply has {turn.otherParts} part
            {turn.otherParts === 1 ? '' : 's'} that are not text; see them in
            the Inspector.
          </Typography>
        )}
        {turn.error && (
          <Notice severity="error" title={turn.error.title}>
            {turn.error.message}
          </Notice>
        )}
        {turn.phase === 'stopped' && (
          <Notice severity="warning" title="Stopped waiting for the agent">
            The task took longer than {POLL_TIMEOUT_MS / 60_000} minutes. It may
            still be running: check it again, or cancel it.
          </Notice>
        )}
        {turn.notice && (
          <Typography className={classes.turnNotice}>{turn.notice}</Typography>
        )}
        <Box className={classes.statusLine}>
          <StatusBadge status={badge.status} label={badge.label} />
          <span>{formatElapsed(elapsed)}</span>
          {turn.task && (
            <Box display="flex" alignItems="center">
              <span>
                Task <span className={a2a.mono}>{turn.task.id}</span>
              </span>
              <CopyButton text={turn.task.id} label="task ID" />
            </Box>
          )}
          {(turn.phase === 'waiting' || turn.phase === 'stopped') &&
            turn.task &&
            isLast && (
              <Button
                size="small"
                variant="outlined"
                className={classes.smallButton}
                startIcon={<StopIcon fontSize="small" />}
                onClick={onCancel}
              >
                Cancel
              </Button>
            )}
          {canCheckAgain && (
            <Button
              size="small"
              variant="outlined"
              color="primary"
              className={classes.smallButton}
              onClick={onCheckAgain}
            >
              Check again
            </Button>
          )}
        </Box>
      </Box>
    </>
  );
}

/** The chat with the agent in one environment. */
function PlaygroundSession({
  entity,
  env,
  envs,
  onSelectEnv,
}: {
  entity: Entity;
  env: AgentDeployEnvironment;
  envs: AgentDeployEnvironment[];
  onSelectEnv: (env: AgentDeployEnvironment) => void;
}) {
  const classes = usePlaygroundStyles();
  const cardClasses = useOverviewCardStyles();
  const a2a = useA2AStyles();
  const client = useApi(openChoreoClientApiRef);
  const environment = envResourceName(env);
  const permission = useAgentInvokePermission(environment);
  const cardQuery = useAgentCard(entity, env.bindingName, permission.canInvoke);
  const card = cardQuery.data;
  const summary = useMemo(
    () => (card ? summarizeAgentCard(card) : undefined),
    [card],
  );
  const version = detectA2AProtocol(card);
  const conversation = usePlaygroundConversation({
    client,
    entity,
    bindingName: env.bindingName!,
    environment: env.name,
    version,
  });
  const { state, busy } = conversation;
  const [draft, setDraft] = useState('');
  const chatRef = useRef<HTMLDivElement>(null);
  const ready = permission.canInvoke && !!card;

  useEffect(() => {
    const chat = chatRef.current;
    if (chat) chat.scrollTop = chat.scrollHeight;
  }, [state.turns]);

  const send = () => {
    const text = draft.trim();
    if (!text || busy || !ready) return;
    setDraft('');
    void conversation.send(text);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      send();
    }
  };

  const examples = (summary?.skills ?? []).flatMap(s => s.examples).slice(0, 6);

  let body;
  if (permission.loading || cardQuery.loading) {
    body = <Skeleton variant="rect" height={320} />;
  } else if (!permission.canInvoke) {
    body = (
      <ForbiddenState
        variant="compact"
        title="No permission to invoke the agent"
        message={`You do not have permission to talk to this agent in ${env.name}.`}
        guidance="The Playground needs the agent:invoke action on the agent. Contact your administrator to request access."
      />
    );
  } else if (cardQuery.error || !card) {
    const view = describeA2AError(cardQuery.error, env.name);
    body = (
      <Notice
        severity={view.kind === 'unreachable' ? 'warning' : 'error'}
        title={view.title}
        action={
          <Button size="small" onClick={() => void cardQuery.refetch()}>
            Retry
          </Button>
        }
      >
        The Playground reads the agent card first, to know how to talk to the
        agent. {view.message}
      </Notice>
    );
  } else {
    body = (
      <>
        <div className={classes.chat} ref={chatRef} aria-live="polite">
          {state.turns.length === 0 ? (
            <Box className={classes.emptyChat}>
              <Typography variant="body2">
                Send a message to {summary?.name ?? 'the agent'} in {env.name}.
                The conversation is kept until you start a new one or leave the
                page.
              </Typography>
              {examples.length > 0 && (
                <Box className={classes.suggestions}>
                  {examples.map(example => (
                    <Chip
                      key={example}
                      label={example}
                      variant="outlined"
                      size="small"
                      clickable
                      className={classes.suggestion}
                      onClick={() => setDraft(example)}
                    />
                  ))}
                </Box>
              )}
            </Box>
          ) : (
            state.turns.map((turn, index) => (
              <TurnView
                key={turn.id}
                turn={turn}
                isLast={index === state.turns.length - 1}
                onCancel={() => void conversation.cancel()}
                onCheckAgain={() => void conversation.checkAgain()}
              />
            ))
          )}
        </div>
        <Box className={classes.composer}>
          <TextField
            fullWidth
            multiline
            maxRows={6}
            variant="outlined"
            size="small"
            placeholder={`Message ${summary?.name ?? 'the agent'}`}
            value={draft}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={onKeyDown}
            disabled={busy}
            inputProps={{ 'aria-label': 'Message' }}
          />
          <Tooltip title="Send (Enter)">
            <span>
              <IconButton
                color="primary"
                onClick={send}
                disabled={busy || !draft.trim()}
                aria-label="Send message"
              >
                <SendIcon />
              </IconButton>
            </span>
          </Tooltip>
        </Box>
      </>
    );
  }

  return (
    <>
      <Card padding={16} className={classes.card}>
        <Box className={classes.toolbar}>
          <Typography className={cardClasses.cardTitle}>Playground</Typography>
          <Box flex={1} />
          <TextField
            id="playground-environment"
            select
            size="small"
            variant="outlined"
            label="Environment"
            value={env.name}
            className={classes.envSelect}
            onChange={e => {
              const next = envs.find(x => x.name === e.target.value);
              if (next) onSelectEnv(next);
            }}
            SelectProps={{ renderValue: value => String(value) }}
          >
            {envs.map(option => {
              let reason = '';
              if (!option.bindingName) reason = 'Not deployed';
              else if (!a2aEndpointOf(option)) reason = 'No A2A endpoint yet';
              return (
                <MenuItem
                  key={option.name}
                  value={option.name}
                  disabled={!!reason}
                >
                  <Box className={classes.envOption}>
                    {option.name}
                    {reason && <span className={a2a.caption}>{reason}</span>}
                  </Box>
                </MenuItem>
              );
            })}
          </TextField>
          <Tooltip title="Forget this conversation and start a new one">
            <span>
              <Button
                variant="outlined"
                color="primary"
                size="small"
                startIcon={<AddCommentOutlinedIcon fontSize="small" />}
                onClick={() => {
                  conversation.reset();
                  setDraft('');
                }}
                disabled={state.turns.length === 0}
                style={{ textTransform: 'none' }}
              >
                New conversation
              </Button>
            </span>
          </Tooltip>
        </Box>
        {summary && (
          <Box className={classes.agentLine}>
            <Typography variant="body2" style={{ fontWeight: 600 }}>
              {summary.name ?? 'Unnamed agent'}
            </Typography>
            {summary.version && (
              <Chip
                size="small"
                variant="outlined"
                label={`Version ${summary.version}`}
                className={a2a.chip}
              />
            )}
            <Chip
              size="small"
              variant="outlined"
              color="primary"
              label={protocolLabel(version)}
              className={a2a.chip}
            />
            {state.contextId && (
              <Box display="flex" alignItems="center">
                <span className={a2a.caption}>
                  Context <span className={a2a.mono}>{state.contextId}</span>
                </span>
                <CopyButton text={state.contextId} label="context ID" />
              </Box>
            )}
          </Box>
        )}
        {body}
      </Card>
      <PlaygroundInspector
        exchanges={conversation.exchanges}
        onLookup={conversation.lookupTask}
        disabled={!ready}
      />
    </>
  );
}

/**
 * The Playground tab of an Agent: chat with the agent in one environment
 * over A2A, through the proxy of the API. A message is sent without
 * waiting, and its task is polled until it ends or pauses, with its state,
 * the time it took and a way to cancel it. The next message continues the
 * same conversation until a new one is started, and an inspector shows the
 * raw JSON-RPC calls. Gated by `openchoreo.agent.invoke`.
 */
export const AgentPlayground = () => {
  const { entity } = useEntity();
  const client = useApi(openChoreoClientApiRef);
  const pagePath = useEntityPagePath(entity);
  const ref = stringifyEntityRef(entity);
  const envQuery = useOpenChoreoQuery(
    agentEnvironmentsQueryKey(ref),
    () => client.fetchAgentEnvironmentInfo(entity),
    { staleTime: 5_000 },
  );
  const [params, setParams] = useQueryParams<{ env?: string }>({
    env: {},
  });

  const envs = useMemo(() => envQuery.data ?? [], [envQuery.data]);
  const reachable = envs.filter(env => !!a2aEndpointOf(env));
  const selected =
    reachable.find(env => envResourceName(env) === params.env) ?? reachable[0];

  if (isForbiddenError(envQuery.error)) {
    return (
      <ForbiddenState
        message="You do not have permission to view the environments of this agent."
        minHeight="400px"
      />
    );
  }
  if (envQuery.loading) return <PageLoader />;
  if (envQuery.error) {
    return (
      <EmptyState
        missing="data"
        title="Failed to load environments"
        description={getErrorMessage(envQuery.error)}
      />
    );
  }
  if (envs.length === 0) return <NoEnvironmentsEmptyState />;
  if (!selected) {
    return (
      <EmptyState
        missing="data"
        title="Nowhere to chat with the agent yet"
        description="The agent has no A2A endpoint in any environment. Deploy a release of the agent with an endpoint of type A2A, and chat with it here once its binding is ready."
        action={
          <Button
            variant="outlined"
            color="primary"
            component={RouterLink}
            to={`${pagePath}/environments`}
          >
            Go to Deploy
          </Button>
        }
      />
    );
  }

  return (
    <PlaygroundSession
      key={selected.bindingName}
      entity={entity}
      env={selected}
      envs={envs}
      onSelectEnv={env => setParams({ env: envResourceName(env) })}
    />
  );
};
