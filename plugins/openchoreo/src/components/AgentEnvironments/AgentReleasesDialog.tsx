import { useEffect, useMemo, useState } from 'react';
import {
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  InputAdornment,
  List,
  ListItem,
  ListItemText,
  TextField,
  Tooltip,
  Typography,
} from '@material-ui/core';
import { makeStyles } from '@material-ui/core/styles';
import {
  Autocomplete,
  ToggleButton,
  ToggleButtonGroup,
} from '@material-ui/lab';
import CloseIcon from '@material-ui/icons/Close';
import FileCopyOutlinedIcon from '@material-ui/icons/FileCopyOutlined';
import SearchIcon from '@material-ui/icons/Search';
import YAML from 'yaml';
import { YamlViewer } from '@openchoreo/backstage-design-system';
import type { AgentReleaseResource } from '@openchoreo/backstage-plugin-common';
import {
  YamlDiffViewer,
  useAgentPromoteToEnvPermission,
  useAgentReleaseBindingUpdatePermission,
} from '@openchoreo/backstage-plugin-react';
import { DeployedEnvBadges } from '../Environments/components/DeployedEnvBadges';
import {
  formatRelativeTime,
  shortenImage,
} from '../Environments/components/releaseFormatters';
import { AgentReleaseDiffView } from './AgentReleaseDiffView';
import { releaseMove, type ReleaseDeployments } from './agentEnvironmentUtils';

const useStyles = makeStyles(theme => ({
  titleBar: {
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(2),
    paddingRight: theme.spacing(1),
  },
  titleText: {
    flexShrink: 0,
  },
  searchField: {
    flexGrow: 1,
    maxWidth: 320,
  },
  closeBtn: {
    marginLeft: 'auto',
  },
  content: {
    display: 'flex',
    padding: 0,
    height: '64vh',
    minHeight: 380,
  },
  listPane: {
    width: '34%',
    minWidth: 260,
    borderRight: `1px solid ${theme.palette.divider}`,
    overflow: 'auto',
    display: 'flex',
    flexDirection: 'column',
  },
  countLine: {
    padding: theme.spacing(1, 2),
    color: theme.palette.text.secondary,
    fontSize: 12,
  },
  listItem: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: theme.spacing(0.5),
    minWidth: 0,
  },
  listItemName: {
    fontWeight: 500,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    width: '100%',
  },
  listItemMeta: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: theme.spacing(0.75),
    color: theme.palette.text.secondary,
    fontSize: 12,
  },
  tag: {
    height: 18,
    fontSize: 11,
  },
  detailPane: {
    flexGrow: 1,
    minWidth: 0,
    overflow: 'auto',
    padding: theme.spacing(2),
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(2),
  },
  detailHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing(1),
    flexWrap: 'wrap',
  },
  detailHeaderTitle: {
    display: 'flex',
    alignItems: 'baseline',
    gap: theme.spacing(1),
    flexWrap: 'wrap',
    minWidth: 0,
  },
  modeButton: {
    padding: theme.spacing(0.25, 1.25),
    fontSize: 12,
    lineHeight: 1.4,
    textTransform: 'none',
  },
  metaGrid: {
    display: 'grid',
    gridTemplateColumns: 'auto 1fr',
    columnGap: theme.spacing(2),
    rowGap: theme.spacing(0.5),
    fontSize: 13,
  },
  metaKey: {
    color: theme.palette.text.secondary,
  },
  metaValue: {
    wordBreak: 'break-all',
  },
  compareBar: {
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1),
    flexWrap: 'wrap',
  },
  compareLabel: {
    color: theme.palette.text.secondary,
    fontSize: 12,
    flexShrink: 0,
  },
  compareSelector: {
    flexGrow: 1,
    minWidth: 240,
  },
  yamlHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  empty: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    height: '100%',
    color: theme.palette.text.secondary,
    gap: theme.spacing(1),
    padding: theme.spacing(3),
    textAlign: 'center',
  },
  footerNote: {
    marginRight: 'auto',
    paddingLeft: theme.spacing(1),
    color: theme.palette.text.secondary,
  },
}));

const formatAbsoluteTime = (iso?: string): string => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString();
};

const imageOf = (release: AgentReleaseResource) =>
  release.spec?.workload?.container?.image;

/** The environment the dialog picks a release for. */
export interface ReleaseTarget {
  /** Display name. */
  name: string;
  /** K8s name, which bindings and ABAC key on. */
  resourceName: string;
  /** The release the environment runs now, if any. */
  currentRelease?: string;
  /** Why the environment cannot be moved to another release now, if so. */
  lockedReason?: string;
}

export interface AgentReleasesDialogProps {
  open: boolean;
  onClose: () => void;
  /** The agent's releases, newest first. */
  releases: AgentReleaseResource[];
  loading?: boolean;
  /** Release name → environments that run it. */
  deployments: ReleaseDeployments;
  /** The latest release the Agent controller cut. */
  latestRelease?: string;
  /** The release to highlight when the dialog opens. */
  initialRelease?: string;
  /** Opens a comparison of the highlighted release with this one. */
  initialCompareWith?: string;
  /** When set, the dialog offers to run the highlighted release here. */
  target?: ReleaseTarget;
  /** Runs the highlighted release in the target environment. */
  onConfirm?: (releaseName: string) => void;
  isConfirming?: boolean;
}

interface CompareOption {
  releaseName: string;
  group: 'Running now' | 'Other releases';
  label: string;
  sublabel?: string;
}

/**
 * The releases of an agent, newest first, with the environments each runs
 * in. View shows a release's manifest, and Compare shows what changes from
 * another release to it: its image, prompt, models, tools and workspace, or
 * the whole manifest as a YAML diff. With a target environment the dialog
 * also runs the highlighted release there, which is how an environment is
 * rolled back to an earlier release or moved forward to a later one.
 */
export const AgentReleasesDialog = ({
  open,
  onClose,
  releases,
  loading,
  deployments,
  latestRelease,
  initialRelease,
  initialCompareWith,
  target,
  onConfirm,
  isConfirming,
}: AgentReleasesDialogProps) => {
  const classes = useStyles();
  const [query, setQuery] = useState('');
  const [highlightedName, setHighlightedName] = useState<string | null>(null);
  const [mode, setMode] = useState<'view' | 'compare'>('view');
  const [compareView, setCompareView] = useState<'changes' | 'yaml'>('changes');
  const [compareWith, setCompareWith] = useState<string | null>(null);

  // Reset on every open so reopening doesn't keep a stale browse position.
  useEffect(() => {
    if (!open) return;
    setQuery('');
    const first =
      initialRelease ??
      target?.currentRelease ??
      latestRelease ??
      releases[0]?.metadata.name ??
      null;
    setHighlightedName(first);
    setCompareView('changes');
    if (initialCompareWith && initialCompareWith !== first) {
      setMode('compare');
      setCompareWith(initialCompareWith);
    } else {
      setMode('view');
      setCompareWith(null);
    }
    // Only on open: later changes to the list must not reset the selection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const byName = useMemo(
    () => new Map(releases.map(r => [r.metadata.name, r] as const)),
    [releases],
  );
  const highlighted = highlightedName ? byName.get(highlightedName) : undefined;
  const compared = compareWith ? byName.get(compareWith) : undefined;

  const highlight = (name: string) => {
    setHighlightedName(name);
    // When picking a release for an environment, show what would change
    // there; the release it runs already has nothing to compare.
    const current = target?.currentRelease;
    if (current && name !== current && byName.has(current)) {
      setMode('compare');
      setCompareWith(current);
    } else if (compareWith === name) {
      setCompareWith(null);
      if (target) setMode('view');
    }
  };

  /**
   * What Compare starts from: the release the dialog opened on (such as the
   * one an environment runs), else one running somewhere, else the newest
   * other release.
   */
  const defaultCompareWith = (): string | null => {
    const others = [
      initialRelease,
      target?.currentRelease,
      ...Object.keys(deployments),
      ...releases.map(r => r.metadata.name),
    ];
    return (
      others.find(
        name => !!name && name !== highlightedName && byName.has(name),
      ) ?? null
    );
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return releases;
    return releases.filter(r => {
      const name = r.metadata.name.toLowerCase();
      const image = imageOf(r)?.toLowerCase() ?? '';
      const envs = (deployments[r.metadata.name] ?? []).join(' ').toLowerCase();
      return name.includes(q) || image.includes(q) || envs.includes(q);
    });
  }, [releases, deployments, query]);

  const compareOptions = useMemo<CompareOption[]>(() => {
    const options: CompareOption[] = [];
    const running = new Set<string>();
    for (const [releaseName, envs] of Object.entries(deployments)) {
      if (releaseName === highlightedName) continue;
      for (const env of envs) {
        options.push({
          releaseName,
          group: 'Running now',
          label: `Running in ${env}`,
          sublabel: releaseName,
        });
      }
      running.add(releaseName);
    }
    for (const release of releases) {
      const name = release.metadata.name;
      if (name === highlightedName || running.has(name)) continue;
      options.push({
        releaseName: name,
        group: 'Other releases',
        label: name,
        sublabel: formatRelativeTime(release.metadata.creationTimestamp),
      });
    }
    return options;
  }, [deployments, releases, highlightedName]);
  const selectedCompareOption =
    compareOptions.find(o => o.releaseName === compareWith) ?? null;

  const copyManifest = async () => {
    if (!highlighted) return;
    try {
      await navigator.clipboard.writeText(YAML.stringify(highlighted));
    } catch {
      // Best effort: the clipboard may be unavailable.
    }
  };

  const noReleases = !loading && releases.length === 0;
  const counts = (release: AgentReleaseResource) => {
    const agent = release.spec?.agent;
    return [
      [
        'Models',
        (agent?.models?.resources?.length ?? 0) +
          (agent?.models?.endpoints?.length ?? 0),
      ],
      ['MCP servers', agent?.tools?.mcp?.length ?? 0],
      ['A2A peers', agent?.tools?.a2a?.length ?? 0],
      ['Workspace volumes', release.spec?.workspace?.volumes?.length ?? 0],
    ] as const;
  };

  let title = 'Releases';
  if (target) {
    title = target.currentRelease
      ? `Change the release of ${target.name}`
      : `Deploy a release to ${target.name}`;
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="lg"
      fullWidth
      aria-labelledby="agent-releases-dialog-title"
    >
      <DialogTitle disableTypography id="agent-releases-dialog-title">
        <Box className={classes.titleBar}>
          <Typography variant="h6" className={classes.titleText}>
            {title}
          </Typography>
          <TextField
            className={classes.searchField}
            size="small"
            variant="outlined"
            placeholder="Search by name, image or environment"
            value={query}
            onChange={e => setQuery(e.target.value)}
            disabled={noReleases}
            inputProps={{ 'aria-label': 'Search releases' }}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon fontSize="small" />
                </InputAdornment>
              ),
            }}
          />
          <IconButton
            size="small"
            onClick={onClose}
            aria-label="Close"
            className={classes.closeBtn}
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        </Box>
      </DialogTitle>

      <DialogContent dividers className={classes.content}>
        {loading && releases.length === 0 && (
          <Box className={classes.empty}>
            <CircularProgress size={24} />
          </Box>
        )}
        {noReleases && (
          <Box className={classes.empty}>
            <Typography variant="subtitle1">No releases yet</Typography>
            <Typography variant="body2">
              The Agent controller cuts a release each time the agent or its
              workload changes, such as after a build.
            </Typography>
          </Box>
        )}
        {releases.length > 0 && (
          <>
            <Box className={classes.listPane}>
              <Typography className={classes.countLine}>
                Showing {filtered.length} of {releases.length}, newest first
              </Typography>
              <List dense disablePadding>
                {filtered.map(release => {
                  const name = release.metadata.name;
                  const image = imageOf(release);
                  const envs = deployments[name] ?? [];
                  return (
                    <ListItem
                      key={name}
                      button
                      selected={highlightedName === name}
                      onClick={() => highlight(name)}
                      data-testid={`agent-release-row-${name}`}
                    >
                      <ListItemText
                        disableTypography
                        primary={
                          <Box className={classes.listItem}>
                            <Typography
                              className={classes.listItemName}
                              variant="body2"
                            >
                              {name}
                            </Typography>
                            <Box className={classes.listItemMeta}>
                              <span>
                                {formatRelativeTime(
                                  release.metadata.creationTimestamp,
                                )}
                              </span>
                              {image && <span>img: {shortenImage(image)}</span>}
                              {name === latestRelease && (
                                <Chip
                                  size="small"
                                  label="Latest"
                                  color="primary"
                                  className={classes.tag}
                                />
                              )}
                              {target?.currentRelease === name && (
                                <Chip
                                  size="small"
                                  variant="outlined"
                                  label={`Current in ${target.name}`}
                                  className={classes.tag}
                                />
                              )}
                            </Box>
                            {envs.length > 0 && (
                              <DeployedEnvBadges
                                envs={envs}
                                primaryEnv={target?.name}
                              />
                            )}
                          </Box>
                        }
                      />
                    </ListItem>
                  );
                })}
                {filtered.length === 0 && (
                  <Box p={2}>
                    <Typography variant="body2" color="textSecondary">
                      No matches.
                    </Typography>
                  </Box>
                )}
              </List>
            </Box>

            <Box className={classes.detailPane}>
              {highlighted ? (
                <>
                  <Box className={classes.detailHeader}>
                    <Box className={classes.detailHeaderTitle}>
                      <Typography variant="h6">
                        {highlighted.metadata.name}
                      </Typography>
                      <DeployedEnvBadges
                        envs={deployments[highlighted.metadata.name] ?? []}
                        primaryEnv={target?.name}
                      />
                    </Box>
                    <ToggleButtonGroup
                      size="small"
                      exclusive
                      value={mode}
                      onChange={(_, next) => {
                        if (next === 'view') setMode(next);
                        if (next === 'compare') {
                          setMode(next);
                          if (!compareWith)
                            setCompareWith(defaultCompareWith());
                        }
                      }}
                      aria-label="Detail pane mode"
                    >
                      <ToggleButton
                        value="view"
                        className={classes.modeButton}
                        aria-label="View release"
                      >
                        View
                      </ToggleButton>
                      <ToggleButton
                        value="compare"
                        className={classes.modeButton}
                        aria-label="Compare with another release"
                      >
                        Compare
                      </ToggleButton>
                    </ToggleButtonGroup>
                  </Box>

                  <Box className={classes.metaGrid}>
                    <span className={classes.metaKey}>Created</span>
                    <span>
                      {formatAbsoluteTime(
                        highlighted.metadata.creationTimestamp,
                      )}{' '}
                      (
                      {formatRelativeTime(
                        highlighted.metadata.creationTimestamp,
                      )}
                      )
                    </span>
                    {imageOf(highlighted) && (
                      <>
                        <span className={classes.metaKey}>Image</span>
                        <span className={classes.metaValue}>
                          {imageOf(highlighted)}
                        </span>
                      </>
                    )}
                    {highlighted.spec?.agentType && (
                      <>
                        <span className={classes.metaKey}>Type</span>
                        <span>
                          {highlighted.spec.agentType.kind}{' '}
                          {highlighted.spec.agentType.name}
                        </span>
                      </>
                    )}
                    {counts(highlighted).map(([label, count]) => (
                      <Box key={label} display="contents">
                        <span className={classes.metaKey}>{label}</span>
                        <span>{count}</span>
                      </Box>
                    ))}
                  </Box>

                  {mode === 'view' ? (
                    <>
                      <Box className={classes.yamlHeader}>
                        <Typography variant="subtitle2">Manifest</Typography>
                        <Button
                          size="small"
                          startIcon={<FileCopyOutlinedIcon />}
                          onClick={copyManifest}
                        >
                          Copy
                        </Button>
                      </Box>
                      <YamlViewer
                        value={YAML.stringify(highlighted)}
                        maxHeight="40vh"
                        showLineNumbers
                      />
                    </>
                  ) : (
                    <>
                      <Box className={classes.compareBar}>
                        <Typography
                          variant="body2"
                          className={classes.compareLabel}
                        >
                          Compare with
                        </Typography>
                        <Autocomplete<CompareOption, false, false, false>
                          className={classes.compareSelector}
                          size="small"
                          options={compareOptions}
                          value={selectedCompareOption}
                          getOptionLabel={o => o.label}
                          groupBy={o => o.group}
                          getOptionSelected={(o, v) =>
                            o.releaseName === v.releaseName &&
                            o.label === v.label
                          }
                          renderOption={o => (
                            <Box
                              display="flex"
                              flexDirection="column"
                              minWidth={0}
                            >
                              <Typography variant="body2">{o.label}</Typography>
                              {o.sublabel && (
                                <Typography
                                  variant="caption"
                                  color="textSecondary"
                                >
                                  {o.sublabel}
                                </Typography>
                              )}
                            </Box>
                          )}
                          onChange={(_, next) =>
                            setCompareWith(next?.releaseName ?? null)
                          }
                          renderInput={params => (
                            <TextField
                              {...params}
                              variant="outlined"
                              placeholder="Pick a release or an environment"
                              inputProps={{
                                ...params.inputProps,
                                'aria-label': 'Compare with',
                              }}
                            />
                          )}
                        />
                        <ToggleButtonGroup
                          size="small"
                          exclusive
                          value={compareView}
                          onChange={(_, next) => {
                            if (next === 'changes' || next === 'yaml')
                              setCompareView(next);
                          }}
                          aria-label="Comparison view"
                        >
                          <ToggleButton
                            value="changes"
                            className={classes.modeButton}
                          >
                            Changes
                          </ToggleButton>
                          <ToggleButton
                            value="yaml"
                            className={classes.modeButton}
                          >
                            YAML
                          </ToggleButton>
                        </ToggleButtonGroup>
                      </Box>
                      {!compared && (
                        <Box className={classes.empty}>
                          <Typography variant="body2">
                            Pick a release or an environment to compare against.
                          </Typography>
                        </Box>
                      )}
                      {compared && compareView === 'changes' && (
                        <AgentReleaseDiffView
                          base={compared}
                          target={highlighted}
                        />
                      )}
                      {compared && compareView === 'yaml' && (
                        <YamlDiffViewer
                          original={YAML.stringify(compared)}
                          modified={YAML.stringify(highlighted)}
                          originalLabel={
                            selectedCompareOption?.sublabel &&
                            selectedCompareOption.group === 'Running now'
                              ? `${selectedCompareOption.label} (${compared.metadata.name})`
                              : compared.metadata.name
                          }
                          modifiedLabel={highlighted.metadata.name}
                          height="50vh"
                        />
                      )}
                    </>
                  )}
                </>
              ) : (
                <Box className={classes.empty}>
                  <Typography variant="body2">
                    Pick a release on the left to see its details.
                  </Typography>
                </Box>
              )}
            </Box>
          </>
        )}
      </DialogContent>

      <DialogActions>
        {target && highlighted && (
          <Typography variant="body2" className={classes.footerNote}>
            {target.lockedReason ||
              describeMove(releases, target, highlighted.metadata.name)}
          </Typography>
        )}
        <Button onClick={onClose}>{target ? 'Cancel' : 'Close'}</Button>
        {target && onConfirm && (
          <ConfirmButton
            releases={releases}
            target={target}
            releaseName={highlighted?.metadata.name}
            isConfirming={!!isConfirming}
            onConfirm={onConfirm}
          />
        )}
      </DialogActions>
    </Dialog>
  );
};

/** What running `releaseName` in the target environment would do. */
function describeMove(
  releases: AgentReleaseResource[],
  target: ReleaseTarget,
  releaseName: string,
): string {
  const move = releaseMove(releases, target.currentRelease, releaseName);
  if (move === 'same') return `${target.name} already runs this release.`;
  if (!target.currentRelease) {
    return `Deploys ${releaseName} to ${target.name}.`;
  }
  return move === 'rollback'
    ? `Rolls ${target.name} back from ${target.currentRelease} to this earlier release.`
    : `Moves ${target.name} forward from ${target.currentRelease} to this later release.`;
}

interface ConfirmButtonProps {
  releases: AgentReleaseResource[];
  target: ReleaseTarget;
  releaseName?: string;
  isConfirming: boolean;
  onConfirm: (releaseName: string) => void;
}

/**
 * Runs the highlighted release in the target environment. Moving an existing
 * binding to another release needs `agentreleasebinding:update` there, and
 * the first deploy needs `create` as well, so each case checks its own.
 */
function ConfirmButton(props: ConfirmButtonProps) {
  return props.target.currentRelease ? (
    <MoveBindingButton {...props} />
  ) : (
    <CreateBindingButton {...props} />
  );
}

function MoveBindingButton(props: ConfirmButtonProps) {
  const { canUpdate, loading, deniedTooltip } =
    useAgentReleaseBindingUpdatePermission(props.target.resourceName);
  return (
    <ConfirmButtonView
      {...props}
      allowed={canUpdate}
      loading={loading}
      deniedTooltip={deniedTooltip}
    />
  );
}

function CreateBindingButton(props: ConfirmButtonProps) {
  const { canPromote, loading, deniedTooltip } = useAgentPromoteToEnvPermission(
    props.target.resourceName,
  );
  return (
    <ConfirmButtonView
      {...props}
      allowed={canPromote}
      loading={loading}
      deniedTooltip={deniedTooltip}
    />
  );
}

function ConfirmButtonView({
  releases,
  target,
  releaseName,
  isConfirming,
  onConfirm,
  allowed,
  loading,
  deniedTooltip,
}: ConfirmButtonProps & {
  allowed: boolean;
  loading: boolean;
  deniedTooltip: string;
}) {
  const move = releaseName
    ? releaseMove(releases, target.currentRelease, releaseName)
    : 'same';
  let label = `Deploy to ${target.name}`;
  if (move === 'rollback') label = `Roll back ${target.name}`;
  if (isConfirming)
    label = move === 'rollback' ? 'Rolling back...' : 'Deploying...';

  let tooltip = '';
  if (target.lockedReason) tooltip = target.lockedReason;
  else if (!allowed && !loading) tooltip = deniedTooltip;
  else if (move === 'same' && releaseName)
    tooltip = `${target.name} already runs this release`;

  return (
    <Tooltip title={tooltip}>
      <span>
        <Button
          variant="contained"
          color="primary"
          disabled={
            !releaseName ||
            move === 'same' ||
            !!target.lockedReason ||
            isConfirming ||
            loading ||
            !allowed
          }
          onClick={() => releaseName && onConfirm(releaseName)}
        >
          {label}
        </Button>
      </span>
    </Tooltip>
  );
}
