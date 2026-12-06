import type { AgentReleaseResource } from '@openchoreo/backstage-plugin-common';
import { releaseFixture } from '../AgentOverview/testFixtures';
import { diffAgentReleases, diffLines, countChanges } from './agentReleaseDiff';

/** A release like releaseFixture, with its image and workspace set. */
function release(
  name: string,
  agent: Parameters<typeof releaseFixture>[0] = {},
  extra: {
    image?: string;
    volumes?: NonNullable<
      NonNullable<AgentReleaseResource['spec']>['workspace']
    >['volumes'];
  } = {},
): AgentReleaseResource {
  const base = releaseFixture(agent, name);
  return {
    ...base,
    spec: {
      ...base.spec!,
      workload: {
        container: {
          image: extra.image ?? 'registry/support-triage:v1-b3b828d3',
        },
      },
      workspace: { volumes: extra.volumes ?? [] },
    },
  };
}

describe('diffLines', () => {
  it('keeps shared lines and marks the others removed or added', () => {
    expect(diffLines('a\nb\nc', 'a\nB\nc\nd')).toEqual([
      { kind: 'same', text: 'a' },
      { kind: 'removed', text: 'b' },
      { kind: 'added', text: 'B' },
      { kind: 'same', text: 'c' },
      { kind: 'added', text: 'd' },
    ]);
  });

  it('handles an empty side', () => {
    expect(diffLines('', 'one\ntwo')).toEqual([
      { kind: 'added', text: 'one' },
      { kind: 'added', text: 'two' },
    ]);
    expect(diffLines('one', '')).toEqual([{ kind: 'removed', text: 'one' }]);
    expect(diffLines('', '')).toEqual([]);
  });
});

describe('diffAgentReleases', () => {
  it('finds no changes between a release and itself', () => {
    const r = release('support-triage-a');
    const diff = diffAgentReleases(r, r);

    expect(diff.hasChanges).toBe(false);
    expect(diff.image.changed).toBe(false);
    expect(diff.prompt.changed).toBe(false);
    expect(countChanges(diff.mcp).unchanged).toBe(1);
  });

  it('reports a new image', () => {
    const diff = diffAgentReleases(
      release('a'),
      release('b', {}, { image: 'registry/support-triage:v2' }),
    );

    expect(diff.hasChanges).toBe(true);
    expect(diff.image).toEqual({
      before: 'registry/support-triage:v1-b3b828d3',
      after: 'registry/support-triage:v2',
      changed: true,
    });
  });

  it('diffs the system prompt by line', () => {
    const diff = diffAgentReleases(
      release('a', { systemPrompt: 'You triage tickets.\nBe brief.' }),
      release('b', {
        systemPrompt: 'You triage tickets.\nBe brief and kind.\nAsk billing.',
      }),
    );

    expect(diff.prompt).toMatchObject({ changed: true, added: 2, removed: 1 });
    expect(diff.prompt.lines).toEqual([
      { kind: 'same', text: 'You triage tickets.' },
      { kind: 'removed', text: 'Be brief.' },
      { kind: 'added', text: 'Be brief and kind.' },
      { kind: 'added', text: 'Ask billing.' },
    ]);
  });

  it('reports the tools added to and removed from an MCP server', () => {
    const base = release('a');
    const mcp = base.spec!.agent!.tools!.mcp![0];
    const target = release('b', {
      tools: {
        mcp: [
          {
            ...mcp,
            tools: [
              'list_issues',
              'issue_read',
              'search_issues',
              'label_write',
            ],
          },
        ],
        a2a: base.spec!.agent!.tools!.a2a,
      },
    });

    const [entry] = diffAgentReleases(base, target).mcp;
    expect(entry).toMatchObject({
      name: 'gitea-mcp',
      detail: 'endpoint mcp',
      kind: 'changed',
    });
    expect(entry.tools).toEqual({
      allBefore: false,
      allAfter: false,
      kept: ['list_issues', 'issue_read', 'search_issues'],
      added: ['label_write'],
      removed: ['issue_write', 'label_read'],
    });
  });

  it('reports an MCP server that now allows every tool', () => {
    const base = release('a');
    const mcp = base.spec!.agent!.tools!.mcp![0];
    const target = release('b', {
      tools: { mcp: [{ ...mcp, tools: undefined }] },
    });

    const [entry] = diffAgentReleases(base, target).mcp;
    expect(entry.kind).toBe('changed');
    expect(entry.tools).toMatchObject({
      allBefore: false,
      allAfter: true,
      added: [],
    });
  });

  it('reports peers and models added and removed', () => {
    const base = release('a');
    const target = release('b', {
      models: {
        resources: [
          {
            ref: 'openrouter',
            resourceType: 'llm-model-v2',
            envBindings: { apiKey: 'OPENROUTER_API_KEY' },
          },
        ],
      },
      tools: {
        mcp: base.spec!.agent!.tools!.mcp,
        a2a: [
          {
            agent: {
              project: 'support-desk',
              name: 'refund-agent',
              endpoint: 'a2a',
            },
            envBindings: { address: 'REFUND_AGENT_URL' },
          },
        ],
      },
    });

    const diff = diffAgentReleases(base, target);
    expect(diff.a2a.map(e => [e.name, e.kind])).toEqual([
      ['refund-agent', 'added'],
      ['billing-agent', 'removed'],
    ]);
    expect(diff.models).toHaveLength(1);
    expect(diff.models[0]).toMatchObject({
      name: 'openrouter',
      kind: 'changed',
    });
    expect(diff.models[0].changes).toEqual([
      'Resource type: llm-model → llm-model-v2',
      'Env vars: apiKey as OPENROUTER_API_KEY, model as OPENROUTER_MODEL → apiKey as OPENROUTER_API_KEY',
    ]);
  });

  it('names a model endpoint by the component or the agent it targets', () => {
    const modelEndpoint = (target: { component?: string; agent?: string }) => ({
      ...target,
      name: 'http',
      visibility: 'project' as const,
      envBindings: {},
    });
    const base = release('a', {
      models: { endpoints: [modelEndpoint({ component: 'llm-proxy' })] },
    });
    const target = release('b', {
      models: { endpoints: [modelEndpoint({ agent: 'llm-proxy' })] },
    });

    // A component and an agent of one name are different targets.
    expect(
      diffAgentReleases(base, target).models.map(e => [e.name, e.kind]),
    ).toEqual([
      ['llm-proxy', 'added'],
      ['llm-proxy', 'removed'],
    ]);
  });

  it('compares workspace volumes by name, with their parameters', () => {
    const skill = (image: string) => ({
      name: 'triage-rubric',
      type: 'skill',
      parameters: { image },
    });
    const diff = diffAgentReleases(
      release('a', {}, { volumes: [skill('registry/skills/rubric:v1')] }),
      release(
        'b',
        {},
        {
          volumes: [
            skill('registry/skills/rubric:v2'),
            { name: 'runbooks', type: 'git', parameters: { url: 'https://x' } },
          ],
        },
      ),
    );

    expect(diff.workspace.map(e => [e.name, e.kind])).toEqual([
      ['triage-rubric', 'changed'],
      ['runbooks', 'added'],
    ]);
    expect(diff.workspace[0].changes).toEqual([
      'image: registry/skills/rubric:v1 → registry/skills/rubric:v2',
    ]);
  });
});
