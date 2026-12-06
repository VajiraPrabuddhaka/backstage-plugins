import type { AgentReleaseResource } from '@openchoreo/backstage-plugin-common';

type ReleaseAgent = NonNullable<
  NonNullable<AgentReleaseResource['spec']>['agent']
>;
type ModelResource = NonNullable<
  NonNullable<ReleaseAgent['models']>['resources']
>[number];
type ModelEndpoint = NonNullable<
  NonNullable<ReleaseAgent['models']>['endpoints']
>[number];
type McpTool = NonNullable<NonNullable<ReleaseAgent['tools']>['mcp']>[number];
type A2ATool = NonNullable<NonNullable<ReleaseAgent['tools']>['a2a']>[number];
type WorkspaceVolume = NonNullable<
  NonNullable<NonNullable<AgentReleaseResource['spec']>['workspace']>['volumes']
>[number];

/** One line of a line diff. */
export interface DiffLine {
  kind: 'same' | 'added' | 'removed';
  text: string;
}

/**
 * Past this many line pairs, the prompts are compared as a whole (every old
 * line removed, every new line added) rather than line by line, to keep the
 * diff cheap for very long prompts.
 */
const MAX_LCS_CELLS = 4_000_000;

/**
 * A line diff of two texts, from their longest common subsequence of lines.
 * Lines both texts share are `same`; the others are `removed` from `before`
 * or `added` in `after`, with removals ahead of the additions they replace.
 */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before === '' ? [] : before.split('\n');
  const b = after === '' ? [] : after.split('\n');

  if (a.length * b.length > MAX_LCS_CELLS) {
    return [
      ...a.map(text => ({ kind: 'removed' as const, text })),
      ...b.map(text => ({ kind: 'added' as const, text })),
    ];
  }

  // lcs[i][j] is the length of the LCS of a[i..] and b[j..].
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i][j] =
        a[i] === b[j]
          ? lcs[i + 1][j + 1] + 1
          : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }

  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      lines.push({ kind: 'same', text: a[i] });
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      lines.push({ kind: 'removed', text: a[i] });
      i++;
    } else {
      lines.push({ kind: 'added', text: b[j] });
      j++;
    }
  }
  for (; i < a.length; i++) lines.push({ kind: 'removed', text: a[i] });
  for (; j < b.length; j++) lines.push({ kind: 'added', text: b[j] });
  return lines;
}

/** How an entry of a release changed from one release to another. */
export type ChangeKind = 'added' | 'removed' | 'changed' | 'unchanged';

/** The tools of an MCP server an agent may use, in the two releases. */
export interface ToolsChange {
  /** No list means the agent may use every tool of the server. */
  allBefore: boolean;
  allAfter: boolean;
  kept: string[];
  added: string[];
  removed: string[];
}

/**
 * One model, MCP server, A2A peer or workspace volume, as it is in the two
 * releases.
 */
export interface EntryChange {
  /** Identifies the entry in both releases. */
  key: string;
  /** The model Resource, component, agent or volume the entry names. */
  name: string;
  /** What else identifies it: an endpoint, a resource type, a volume type. */
  detail?: string;
  kind: ChangeKind;
  /** What changed in a `changed` entry, one line each. */
  changes: string[];
  /** The allowed tools of an MCP server. */
  tools?: ToolsChange;
}

/** What changed from a base release to a target release of an agent. */
export interface AgentReleaseDiff {
  image: { before?: string; after?: string; changed: boolean };
  prompt: {
    changed: boolean;
    lines: DiffLine[];
    added: number;
    removed: number;
  };
  models: EntryChange[];
  mcp: EntryChange[];
  a2a: EntryChange[];
  workspace: EntryChange[];
  /** Whether anything above changed. */
  hasChanges: boolean;
}

/** JSON with sorted keys, so equal objects compare equal as strings. */
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([x], [y]) => x.localeCompare(y));
    return `{${entries
      .map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** Env var or file bindings, such as `address as BILLING_AGENT_URL`. */
function formatBindings(bindings?: Record<string, string | undefined>): string {
  const entries = Object.entries(bindings ?? {}).filter(
    (entry): entry is [string, string] => !!entry[1],
  );
  if (entries.length === 0) return 'none';
  return entries
    .sort(([x], [y]) => x.localeCompare(y))
    .map(([key, env]) => `${key} as ${env}`)
    .join(', ');
}

/** A line saying how a field changed, when it did. */
function fieldChange(
  label: string,
  before: unknown,
  after: unknown,
  format: (value: any) => string = v =>
    v === undefined || v === '' ? 'none' : String(v),
): string[] {
  if (stableStringify(before) === stableStringify(after)) return [];
  return [`${label}: ${format(before)} → ${format(after)}`];
}

interface Keyed<T> {
  key: string;
  name: string;
  detail?: string;
  value: T;
}

/**
 * Pairs the entries of the two releases by key, in the target's order with
 * removed entries after, and lets `compare` say what changed in each pair.
 */
function diffEntries<T>(
  before: Keyed<T>[],
  after: Keyed<T>[],
  compare: (a: T, b: T) => Omit<EntryChange, 'key' | 'name' | 'kind'>,
): EntryChange[] {
  const beforeByKey = new Map(before.map(e => [e.key, e]));
  const afterKeys = new Set(after.map(e => e.key));
  const changes: EntryChange[] = after.map(entry => {
    const old = beforeByKey.get(entry.key);
    if (!old) {
      return {
        key: entry.key,
        name: entry.name,
        detail: entry.detail,
        kind: 'added',
        ...compare(entry.value, entry.value),
        changes: [],
      };
    }
    const compared = compare(old.value, entry.value);
    const toolsChanged =
      !!compared.tools &&
      (compared.tools.added.length > 0 ||
        compared.tools.removed.length > 0 ||
        compared.tools.allBefore !== compared.tools.allAfter);
    return {
      key: entry.key,
      name: entry.name,
      detail: entry.detail,
      kind:
        compared.changes.length > 0 || toolsChanged ? 'changed' : 'unchanged',
      ...compared,
    };
  });
  for (const entry of before) {
    if (afterKeys.has(entry.key)) continue;
    changes.push({
      key: entry.key,
      name: entry.name,
      detail: entry.detail,
      kind: 'removed',
      ...compare(entry.value, entry.value),
      changes: [],
    });
  }
  return changes;
}

type Model = { resource: ModelResource } | { endpoint: ModelEndpoint };

function keyedModels(agent?: ReleaseAgent): Keyed<Model>[] {
  return [
    ...(agent?.models?.resources ?? []).map(resource => ({
      key: `resource:${resource.ref}`,
      name: resource.ref,
      detail: resource.resourceType
        ? `Resource of type ${resource.resourceType}`
        : 'Resource',
      value: { resource } as Model,
    })),
    // A model endpoint names a component, or an agent in its place.
    ...(agent?.models?.endpoints ?? []).map(endpoint => ({
      key: `endpoint:${endpoint.project ?? ''}/${
        endpoint.agent ? `agent:${endpoint.agent}` : endpoint.component ?? ''
      }/${endpoint.releaseLine ?? ''}/${endpoint.name}`,
      name: endpoint.agent || endpoint.component || '',
      detail: `endpoint ${endpoint.name}`,
      value: { endpoint } as Model,
    })),
  ];
}

function compareModels(a: Model, b: Model) {
  if ('resource' in a && 'resource' in b) {
    return {
      changes: [
        ...fieldChange(
          'Resource type',
          a.resource.resourceType,
          b.resource.resourceType,
        ),
        ...fieldChange(
          'Env vars',
          a.resource.envBindings,
          b.resource.envBindings,
          formatBindings,
        ),
        ...fieldChange(
          'Files',
          a.resource.fileBindings,
          b.resource.fileBindings,
          formatBindings,
        ),
      ],
    };
  }
  if ('endpoint' in a && 'endpoint' in b) {
    return {
      changes: [
        ...fieldChange(
          'Visibility',
          a.endpoint.visibility,
          b.endpoint.visibility,
        ),
        ...fieldChange(
          'Env vars',
          a.endpoint.envBindings,
          b.endpoint.envBindings,
          formatBindings,
        ),
      ],
    };
  }
  return { changes: [] };
}

function keyedMcp(agent?: ReleaseAgent): Keyed<McpTool>[] {
  return (agent?.tools?.mcp ?? []).map(tool => {
    if (tool.component) {
      const c = tool.component;
      return {
        key: `component:${c.project ?? ''}/${c.name}/${c.releaseLine ?? ''}/${
          c.endpoint
        }`,
        name: c.name,
        detail: c.releaseLine
          ? `endpoint ${c.endpoint} @ ${c.releaseLine}`
          : `endpoint ${c.endpoint}`,
        value: tool,
      };
    }
    const e = tool.endpoint;
    return {
      key: `endpoint:${e?.project ?? ''}/${e?.name ?? ''}`,
      name: e?.name ?? '',
      detail: 'Endpoint',
      value: tool,
    };
  });
}

function compareMcp(a: McpTool, b: McpTool) {
  const before = a.tools ?? [];
  const after = b.tools ?? [];
  const beforeSet = new Set(before);
  const afterSet = new Set(after);
  return {
    changes: fieldChange(
      'Env vars',
      a.envBindings,
      b.envBindings,
      formatBindings,
    ),
    tools: {
      allBefore: before.length === 0,
      allAfter: after.length === 0,
      kept: after.filter(t => beforeSet.has(t)),
      added: after.filter(t => !beforeSet.has(t)),
      removed: before.filter(t => !afterSet.has(t)),
    },
  };
}

function keyedA2A(agent?: ReleaseAgent): Keyed<A2ATool>[] {
  return (agent?.tools?.a2a ?? []).map(tool => {
    if (tool.agent) {
      const peer = tool.agent;
      return {
        key: `agent:${peer.project ?? ''}/${peer.name}/${peer.endpoint}`,
        name: peer.name,
        detail: `endpoint ${peer.endpoint}`,
        value: tool,
      };
    }
    const e = tool.endpoint;
    return {
      key: `endpoint:${e?.project ?? ''}/${e?.name ?? ''}`,
      name: e?.name ?? '',
      detail: 'Endpoint',
      value: tool,
    };
  });
}

function compareA2A(a: A2ATool, b: A2ATool) {
  return {
    changes: fieldChange(
      'Env vars',
      a.envBindings,
      b.envBindings,
      formatBindings,
    ),
  };
}

function keyedVolumes(
  release?: AgentReleaseResource,
): Keyed<WorkspaceVolume>[] {
  return (release?.spec?.workspace?.volumes ?? []).map(volume => ({
    key: volume.name,
    name: volume.name,
    detail: volume.type,
    value: volume,
  }));
}

function compareVolumes(a: WorkspaceVolume, b: WorkspaceVolume) {
  const changes = fieldChange('Type', a.type, b.type);
  const before = (a.parameters ?? {}) as Record<string, unknown>;
  const after = (b.parameters ?? {}) as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  for (const key of keys.sort()) {
    changes.push(
      ...fieldChange(key, before[key], after[key], v =>
        v === undefined ? 'none' : stableStringify(v).replace(/^"|"$/g, ''),
      ),
    );
  }
  return { changes };
}

function imageOf(release?: AgentReleaseResource): string | undefined {
  return release?.spec?.workload?.container?.image;
}

/**
 * Compares two releases of an agent in what they make the agent do: its
 * image, its system prompt (as a line diff), its models, its MCP servers with
 * the tools it may use, the agents it calls and its workspace volumes. The
 * diff reads from `base` to `target`: an entry only `target` has is `added`.
 */
export function diffAgentReleases(
  base: AgentReleaseResource | undefined,
  target: AgentReleaseResource | undefined,
): AgentReleaseDiff {
  const beforeAgent = base?.spec?.agent;
  const afterAgent = target?.spec?.agent;

  const beforeImage = imageOf(base);
  const afterImage = imageOf(target);
  const image = {
    before: beforeImage,
    after: afterImage,
    changed: beforeImage !== afterImage,
  };

  const lines = diffLines(
    beforeAgent?.systemPrompt ?? '',
    afterAgent?.systemPrompt ?? '',
  );
  const added = lines.filter(l => l.kind === 'added').length;
  const removed = lines.filter(l => l.kind === 'removed').length;
  const prompt = { changed: added + removed > 0, lines, added, removed };

  const models = diffEntries(
    keyedModels(beforeAgent),
    keyedModels(afterAgent),
    compareModels,
  );
  const mcp = diffEntries(
    keyedMcp(beforeAgent),
    keyedMcp(afterAgent),
    compareMcp,
  );
  const a2a = diffEntries(
    keyedA2A(beforeAgent),
    keyedA2A(afterAgent),
    compareA2A,
  );
  const workspace = diffEntries(
    keyedVolumes(base),
    keyedVolumes(target),
    compareVolumes,
  );

  const anyEntryChanged = [...models, ...mcp, ...a2a, ...workspace].some(
    e => e.kind !== 'unchanged',
  );
  return {
    image,
    prompt,
    models,
    mcp,
    a2a,
    workspace,
    hasChanges: image.changed || prompt.changed || anyEntryChanged,
  };
}

/** Counts the entries of each kind of change, for a section's summary. */
export function countChanges(
  entries: EntryChange[],
): Record<ChangeKind, number> {
  const counts: Record<ChangeKind, number> = {
    added: 0,
    removed: 0,
    changed: 0,
    unchanged: 0,
  };
  for (const entry of entries) counts[entry.kind]++;
  return counts;
}
