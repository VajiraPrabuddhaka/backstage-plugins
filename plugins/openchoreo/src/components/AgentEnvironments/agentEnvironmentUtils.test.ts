import type { AgentDeployEnvironment } from '../../api/OpenChoreoClientApi';
import { bindingFixture } from '../AgentOverview/testFixtures';
import {
  agentBindingChangeOf,
  agentEndpointInfos,
  agentEndpointUrls,
  computeAgentReleaseDrift,
  deriveAgentEnvBadgeStatus,
  overridesActionFor,
  pendingItems,
  releaseDeployments,
  releaseMove,
  resolveDefaultAgentSelection,
  shortReleaseName,
} from './agentEnvironmentUtils';

function env(
  name: string,
  overrides: Partial<AgentDeployEnvironment> = {},
): AgentDeployEnvironment {
  return { name, resourceName: name.toLowerCase(), ...overrides };
}

const deployed = (
  releaseName: string,
  status: 'Ready' | 'NotReady' | 'Failed',
) => ({
  bindingName: `support-triage-${releaseName}`,
  releaseName,
  status,
});

describe('deriveAgentEnvBadgeStatus', () => {
  it('maps the binding state to a badge', () => {
    expect(deriveAgentEnvBadgeStatus(env('Development'))).toBe('not-deployed');
    expect(
      deriveAgentEnvBadgeStatus(env('Development', deployed('r1', 'Ready'))),
    ).toBe('active');
    expect(
      deriveAgentEnvBadgeStatus(env('Development', deployed('r1', 'NotReady'))),
    ).toBe('pending');
    expect(
      deriveAgentEnvBadgeStatus(env('Development', deployed('r1', 'Failed'))),
    ).toBe('failed');
  });

  it('reads the reasons of an undeployed or suspended binding as a Component does', () => {
    expect(
      deriveAgentEnvBadgeStatus(
        env('Development', {
          ...deployed('r1', 'NotReady'),
          statusReason: 'ResourcesUndeployed',
        }),
      ),
    ).toBe('undeployed');
    expect(
      deriveAgentEnvBadgeStatus(
        env('Development', {
          ...deployed('r1', 'Ready'),
          statusReason: 'ReadyWithSuspendedResources',
        }),
      ),
    ).toBe('suspended');
  });
});

describe('resolveDefaultAgentSelection', () => {
  it('selects the lowest environment the agent runs in', () => {
    expect(
      resolveDefaultAgentSelection([
        env('Development', deployed('r1', 'Failed')),
        env('Staging', deployed('r1', 'NotReady')),
      ]),
    ).toEqual({ kind: 'env', name: 'Staging' });
  });

  it('falls back to Set up when the agent runs nowhere', () => {
    expect(resolveDefaultAgentSelection([env('Development')])).toEqual({
      kind: 'setup',
    });
    expect(resolveDefaultAgentSelection([])).toBeNull();
  });
});

describe('computeAgentReleaseDrift', () => {
  it('is behind when an upstream environment runs another release', () => {
    const development = env('Development', {
      ...deployed('r2', 'Ready'),
      promotionTargets: [{ name: 'Staging', resourceName: 'staging' }],
    });
    const staging = env('Staging', deployed('r1', 'Ready'));

    expect(computeAgentReleaseDrift(staging, [development, staging])).toEqual({
      isBehind: true,
      aheadUpstreams: [{ envName: 'Development', releaseName: 'r2' }],
    });
    expect(
      computeAgentReleaseDrift(development, [development, staging]).isBehind,
    ).toBe(false);
  });
});

describe('releaseDeployments', () => {
  it('lists the environments each release runs in', () => {
    expect(
      releaseDeployments([
        env('Development', deployed('r2', 'Ready')),
        env('Staging', deployed('r2', 'NotReady')),
        env('Production'),
      ]),
    ).toEqual({ r2: ['Development', 'Staging'] });
  });
});

describe('releaseMove', () => {
  const releases = [
    { metadata: { name: 'new', creationTimestamp: '2026-12-05T10:02:56Z' } },
    { metadata: { name: 'old', creationTimestamp: '2026-12-05T07:32:11Z' } },
  ] as any;

  it('orders releases by when they were cut', () => {
    expect(releaseMove(releases, 'new', 'old')).toBe('rollback');
    expect(releaseMove(releases, 'old', 'new')).toBe('forward');
    expect(releaseMove(releases, 'new', 'new')).toBe('same');
    expect(releaseMove(releases, undefined, 'old')).toBe('forward');
  });
});

describe('shortReleaseName', () => {
  it('drops the agent name in front of the release name', () => {
    expect(shortReleaseName('support-triage-8bbc496dd', 'support-triage')).toBe(
      '8bbc496dd',
    );
    expect(shortReleaseName('other-8bbc496dd', 'support-triage')).toBe(
      'other-8bbc496dd',
    );
    expect(shortReleaseName('support-triage-8bbc496dd')).toBe(
      'support-triage-8bbc496dd',
    );
  });
});

describe('agentEndpointUrls', () => {
  it('formats the Service and gateway URLs of each endpoint', () => {
    const binding = bindingFixture({
      endpoints: [
        {
          name: 'a2a',
          type: 'A2A',
          serviceURL: {
            scheme: 'http',
            host: 'support-triage.dp-dev.svc.cluster.local',
            port: 8001,
          },
          externalURLs: {
            https: {
              scheme: 'https',
              host: 'triage.example.com',
              path: '/a2a',
            },
          },
        },
      ],
    });

    expect(agentEndpointUrls(binding)).toEqual([
      {
        name: 'a2a',
        type: 'A2A',
        serviceUrl: 'http://support-triage.dp-dev.svc.cluster.local:8001',
        urls: [
          { label: 'External (https)', url: 'https://triage.example.com/a2a' },
        ],
      },
    ]);
  });
});

describe('agentEndpointInfos', () => {
  it('maps each endpoint to the shape the Component panel reads, https first', () => {
    const binding = bindingFixture({
      endpoints: [
        {
          name: 'a2a',
          type: 'A2A',
          serviceURL: {
            scheme: 'http',
            host: 'support-triage.dp-dev.svc.cluster.local',
            port: 8001,
          },
          externalURLs: {
            http: { scheme: 'http', host: 'triage.example.com', port: 80 },
            https: {
              scheme: 'https',
              host: 'triage.example.com',
              path: '/a2a',
            },
          },
        },
      ],
    });

    const [endpoint] = agentEndpointInfos(binding);
    expect(endpoint).toEqual({
      name: 'a2a',
      type: 'A2A',
      serviceURL: {
        scheme: 'http',
        host: 'support-triage.dp-dev.svc.cluster.local',
        port: 8001,
        path: undefined,
      },
      internalURLs: undefined,
      externalURLs: {
        https: {
          scheme: 'https',
          host: 'triage.example.com',
          port: 0,
          path: '/a2a',
        },
        http: {
          scheme: 'http',
          host: 'triage.example.com',
          port: 80,
          path: undefined,
        },
      },
    });
    expect(Object.keys(endpoint.externalURLs!)).toEqual(['https', 'http']);
    expect(agentEndpointInfos(undefined)).toEqual([]);
  });
});

describe('pendingItems', () => {
  it('lists the pending connections and resource dependencies', () => {
    const binding = bindingFixture(
      {
        pendingConnections: [
          {
            namespace: 'default',
            project: 'support-desk',
            agent: 'billing-agent',
            endpoint: 'a2a',
            reason: 'billing-agent is not deployed in staging',
          },
          {
            namespace: 'default',
            project: 'shared',
            component: 'gitea-mcp',
            endpoint: 'mcp',
            reason: 'gitea-mcp is not deployed in staging',
          },
        ],
        pendingResourceDependencies: [
          {
            namespace: 'default',
            project: 'support-desk',
            resourceName: 'openrouter',
            reason: 'openrouter has no binding in staging',
          },
        ],
      },
      'staging',
    );

    expect(pendingItems(binding)).toEqual([
      {
        key: 'connection:0',
        kind: 'agent',
        name: 'billing-agent',
        detail: 'endpoint a2a',
        reason: 'billing-agent is not deployed in staging',
      },
      {
        key: 'connection:1',
        kind: 'component',
        name: 'gitea-mcp',
        detail: 'endpoint mcp in shared',
        reason: 'gitea-mcp is not deployed in staging',
      },
      {
        key: 'resource:0',
        kind: 'resource',
        name: 'openrouter',
        detail: undefined,
        reason: 'openrouter has no binding in staging',
      },
    ]);
    expect(pendingItems(undefined)).toEqual([]);
    expect(pendingItems(bindingFixture())).toEqual([]);
  });
});

describe('overridesActionFor', () => {
  const envs = [
    env('Development', {
      ...deployed('r2', 'Ready'),
      promotionTargets: [{ name: 'Staging', resourceName: 'staging' }],
    }),
    env('Staging', deployed('r1', 'Ready')),
  ];

  it('promotes from the environment that runs the release', () => {
    expect(overridesActionFor(envs, 'staging', 'r2', true)).toEqual({
      type: 'promote',
      releaseName: 'r2',
      sourceEnvironment: 'Development',
      targetEnvironment: 'Staging',
    });
  });

  it('deploys a release no environment promotes from, and any other move', () => {
    expect(overridesActionFor(envs, 'staging', 'r3', true)).toEqual({
      type: 'deploy',
      releaseName: 'r3',
      targetEnvironment: 'Staging',
    });
    expect(overridesActionFor(envs, 'staging', 'r2', false)).toEqual({
      type: 'deploy',
      releaseName: 'r2',
      targetEnvironment: 'Staging',
    });
  });
});

describe('agentBindingChangeOf', () => {
  it('reads the change the overrides page hands over', () => {
    const change = { environment: 'development', observedBefore: 8 };
    expect(agentBindingChangeOf({ agentBindingChange: change })).toEqual(
      change,
    );
    expect(agentBindingChangeOf(null)).toBeUndefined();
    expect(agentBindingChangeOf({ other: true })).toBeUndefined();
  });
});
