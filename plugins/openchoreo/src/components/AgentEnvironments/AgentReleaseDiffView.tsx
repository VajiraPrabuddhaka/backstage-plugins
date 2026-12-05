import { useMemo } from 'react';
import { Box, Chip, Typography } from '@material-ui/core';
import clsx from 'clsx';
import type { AgentReleaseResource } from '@openchoreo/backstage-plugin-common';
import {
  countChanges,
  diffAgentReleases,
  type AgentReleaseDiff,
  type ChangeKind,
  type DiffLine,
  type EntryChange,
} from './agentReleaseDiff';
import { useAgentReleaseDiffStyles } from './styles';

/** Unchanged prompt lines kept around each change, as in a unified diff. */
const PROMPT_CONTEXT_LINES = 2;

type PromptRow =
  | { type: 'line'; line: DiffLine; key: number }
  | { type: 'gap'; count: number; key: number };

/**
 * The prompt diff as it is shown: the changed lines with a little context,
 * and each longer run of unchanged lines folded into a gap.
 */
export function promptRows(lines: DiffLine[]): PromptRow[] {
  const keep = lines.map(() => false);
  lines.forEach((line, i) => {
    if (line.kind === 'same') return;
    const from = Math.max(0, i - PROMPT_CONTEXT_LINES);
    const to = Math.min(lines.length - 1, i + PROMPT_CONTEXT_LINES);
    for (let k = from; k <= to; k++) keep[k] = true;
  });
  const rows: PromptRow[] = [];
  let gap = 0;
  lines.forEach((line, i) => {
    if (keep[i]) {
      if (gap > 0) rows.push({ type: 'gap', count: gap, key: i - 0.5 });
      gap = 0;
      rows.push({ type: 'line', line, key: i });
    } else {
      gap++;
    }
  });
  if (gap > 0) rows.push({ type: 'gap', count: gap, key: lines.length });
  return rows;
}

const KIND_LABEL: Record<ChangeKind, string> = {
  added: 'Added',
  removed: 'Removed',
  changed: 'Changed',
  unchanged: 'Unchanged',
};

function KindChip({ kind }: { kind: ChangeKind }) {
  const classes = useAgentReleaseDiffStyles();
  return (
    <Chip
      size="small"
      label={KIND_LABEL[kind]}
      className={clsx(classes.kindChip, {
        [classes.kindAdded]: kind === 'added',
        [classes.kindRemoved]: kind === 'removed',
        [classes.kindChanged]: kind === 'changed',
        [classes.kindUnchanged]: kind === 'unchanged',
      })}
    />
  );
}

function summarize(entries: EntryChange[]): string {
  const counts = countChanges(entries);
  const parts = (['changed', 'added', 'removed'] as const)
    .filter(kind => counts[kind] > 0)
    .map(kind => `${counts[kind]} ${kind}`);
  return parts.length > 0 ? parts.join(', ') : 'no changes';
}

/**
 * The tools of an MCP server the agent may use: the ones both releases allow,
 * then the ones added and removed. No list allows every tool of the server.
 */
function Tools({ entry }: { entry: EntryChange }) {
  const classes = useAgentReleaseDiffStyles();
  const tools = entry.tools;
  if (!tools) return null;
  const listed = tools.kept.length + tools.added.length + tools.removed.length;
  if (listed === 0) {
    return (
      <Typography className={classes.change}>
        All tools of the server
      </Typography>
    );
  }
  return (
    <Box className={classes.tools} aria-label="Allowed tools">
      {tools.allBefore !== tools.allAfter && (
        <Typography className={classes.change}>
          {tools.allAfter
            ? 'Now allows every tool of the server'
            : 'Now allows only the tools listed'}
        </Typography>
      )}
      {tools.kept.map(tool => (
        <Chip
          key={`kept-${tool}`}
          size="small"
          variant="outlined"
          label={tool}
          className={classes.tool}
        />
      ))}
      {tools.added.map(tool => (
        <Chip
          key={`added-${tool}`}
          size="small"
          variant="outlined"
          label={`+ ${tool}`}
          aria-label={`Tool added: ${tool}`}
          className={clsx(classes.tool, classes.toolAdded)}
        />
      ))}
      {tools.removed.map(tool => (
        <Chip
          key={`removed-${tool}`}
          size="small"
          variant="outlined"
          label={tool}
          aria-label={`Tool removed: ${tool}`}
          className={clsx(classes.tool, classes.toolRemoved)}
        />
      ))}
    </Box>
  );
}

function EntrySection({
  title,
  entries,
  empty,
}: {
  title: string;
  entries: EntryChange[];
  empty: string;
}) {
  const classes = useAgentReleaseDiffStyles();
  return (
    <Box className={classes.section} component="section" aria-label={title}>
      <Box className={classes.sectionTitleRow}>
        <Typography className={classes.sectionTitle} component="h3">
          {title}
        </Typography>
        {entries.length > 0 && (
          <Typography className={classes.sectionMeta}>
            {summarize(entries)}
          </Typography>
        )}
      </Box>
      {entries.length === 0 ? (
        <Typography className={classes.empty}>{empty}</Typography>
      ) : (
        entries.map(entry => (
          <Box
            key={entry.key}
            className={clsx(
              classes.entry,
              entry.kind === 'unchanged' && classes.entryUnchanged,
            )}
            data-testid={`diff-entry-${entry.key}`}
          >
            <Box className={classes.entryHeader}>
              <KindChip kind={entry.kind} />
              <Typography className={classes.entryName}>
                {entry.name}
              </Typography>
              {entry.detail && (
                <Typography className={classes.entryDetail}>
                  {entry.detail}
                </Typography>
              )}
            </Box>
            {entry.changes.map(change => (
              <Typography key={change} className={classes.change}>
                {change}
              </Typography>
            ))}
            <Tools entry={entry} />
          </Box>
        ))
      )}
    </Box>
  );
}

function PromptSection({ prompt }: { prompt: AgentReleaseDiff['prompt'] }) {
  const classes = useAgentReleaseDiffStyles();
  const rows = useMemo(() => promptRows(prompt.lines), [prompt.lines]);
  return (
    <Box
      className={classes.section}
      component="section"
      aria-label="System prompt"
    >
      <Box className={classes.sectionTitleRow}>
        <Typography className={classes.sectionTitle} component="h3">
          System prompt
        </Typography>
        <Typography className={classes.sectionMeta}>
          {prompt.changed
            ? `+${prompt.added} −${prompt.removed} lines`
            : 'no changes'}
        </Typography>
      </Box>
      {prompt.changed && (
        <Box className={classes.promptBox} data-testid="prompt-diff">
          {rows.map(row =>
            row.type === 'gap' ? (
              <Box key={row.key} className={classes.promptGap}>
                {`⋯ ${row.count} unchanged ${
                  row.count === 1 ? 'line' : 'lines'
                }`}
              </Box>
            ) : (
              <Box
                key={row.key}
                className={clsx(classes.promptLine, {
                  [classes.promptAdded]: row.line.kind === 'added',
                  [classes.promptRemoved]: row.line.kind === 'removed',
                })}
                data-kind={row.line.kind}
              >
                <span className={classes.promptMarker} aria-hidden>
                  {row.line.kind === 'added' && '+'}
                  {row.line.kind === 'removed' && '−'}
                </span>
                <span>{row.line.text || ' '}</span>
              </Box>
            ),
          )}
        </Box>
      )}
    </Box>
  );
}

function ImageSection({ image }: { image: AgentReleaseDiff['image'] }) {
  const classes = useAgentReleaseDiffStyles();
  return (
    <Box className={classes.section} component="section" aria-label="Image">
      <Box className={classes.sectionTitleRow}>
        <Typography className={classes.sectionTitle} component="h3">
          Image
        </Typography>
        <Typography className={classes.sectionMeta}>
          {image.changed ? 'changed' : 'no changes'}
        </Typography>
      </Box>
      {image.changed ? (
        <>
          {image.before && (
            <Typography className={clsx(classes.image, classes.imageRemoved)}>
              {image.before}
            </Typography>
          )}
          {image.after && (
            <Typography className={clsx(classes.image, classes.imageAdded)}>
              {image.after}
            </Typography>
          )}
        </>
      ) : (
        <Typography className={classes.image}>{image.after ?? '-'}</Typography>
      )}
    </Box>
  );
}

/** The areas of the agent that differ, for the one-line summary. */
export function changedAreas(diff: AgentReleaseDiff): string[] {
  const changed = (entries: EntryChange[]) =>
    entries.some(e => e.kind !== 'unchanged');
  return [
    ...(diff.image.changed ? ['image'] : []),
    ...(diff.prompt.changed ? ['system prompt'] : []),
    ...(changed(diff.models) ? ['models'] : []),
    ...(changed(diff.mcp) ? ['MCP servers'] : []),
    ...(changed(diff.a2a) ? ['A2A peers'] : []),
    ...(changed(diff.workspace) ? ['workspace volumes'] : []),
  ];
}

function joinList(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

export interface AgentReleaseDiffViewProps {
  /** The release the comparison starts from. */
  base: AgentReleaseResource;
  /** The release it is compared with. */
  target: AgentReleaseResource;
}

/**
 * What changes when an agent moves from one release to another: its image,
 * its system prompt as a line diff, its models, its MCP servers with the
 * tools it may use, the agents it calls and its workspace volumes.
 */
export const AgentReleaseDiffView = ({
  base,
  target,
}: AgentReleaseDiffViewProps) => {
  const classes = useAgentReleaseDiffStyles();
  const diff = useMemo(() => diffAgentReleases(base, target), [base, target]);
  const areas = changedAreas(diff);

  return (
    <Box className={classes.root} data-testid="agent-release-diff">
      <Typography variant="body2" className={classes.summary}>
        {areas.length > 0 ? (
          <>
            From <strong>{base.metadata.name}</strong> to{' '}
            <strong>{target.metadata.name}</strong>, the {joinList(areas)}{' '}
            {areas.length === 1 ? 'changes' : 'change'}.
          </>
        ) : (
          <>
            <strong>{base.metadata.name}</strong> and{' '}
            <strong>{target.metadata.name}</strong> give the agent the same
            image, prompt, models, tools and workspace.
          </>
        )}
      </Typography>
      <ImageSection image={diff.image} />
      <PromptSection prompt={diff.prompt} />
      {(
        [
          ['Models', diff.models, 'No models.'],
          ['MCP servers', diff.mcp, 'No MCP servers.'],
          ['A2A peers', diff.a2a, 'No other agents.'],
          ['Workspace volumes', diff.workspace, 'No workspace volumes.'],
        ] as const
      ).map(([title, entries, empty]) => (
        <EntrySection
          key={title}
          title={title}
          entries={entries}
          empty={empty}
        />
      ))}
    </Box>
  );
};
