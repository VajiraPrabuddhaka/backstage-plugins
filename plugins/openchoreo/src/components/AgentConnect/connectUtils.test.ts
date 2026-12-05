import type { AgentReleaseResource } from '@openchoreo/backstage-plugin-common';
import type { AgentDeployEnvironment } from '../../api/OpenChoreoClientApi';
import { bindingFixture } from '../AgentOverview/testFixtures';
import { BILLING_CARD_V1, BILLING_SERVICE } from '../AgentA2A/testFixtures';
import {
  a2aEndpointName,
  a2aEndpointOf,
  a2aEnvVarName,
  a2aToolSnippet,
  agentCardUrl,
  jsonRpcUrl,
  selectEnvironment,
} from './connectUtils';

const A2A_ENDPOINT = {
  name: 'a2a',
  type: 'A2A',
  serviceURL: {
    scheme: 'http',
    host: 'billing-agent.dp-default-support-desk-development-d9be60f2.svc.cluster.local',
    port: 8002,
  },
};

function env(name: string, endpoints?: unknown[]): AgentDeployEnvironment {
  return {
    name,
    resourceName: name.toLowerCase(),
    ...(endpoints
      ? {
          bindingName: `billing-agent-${name.toLowerCase()}`,
          binding: bindingFixture({ endpoints: endpoints as any }),
          status: 'Ready' as const,
        }
      : {}),
  };
}

describe('a2aEndpointOf', () => {
  it('finds the A2A endpoint of a binding, with its Service URL', () => {
    expect(a2aEndpointOf(env('Development', [A2A_ENDPOINT]))).toMatchObject({
      name: 'a2a',
      serviceUrl: BILLING_SERVICE,
    });
  });

  it('is undefined without a binding or an A2A endpoint with an address', () => {
    expect(a2aEndpointOf(env('Staging'))).toBeUndefined();
    expect(
      a2aEndpointOf(
        env('Development', [{ ...A2A_ENDPOINT, type: 'HTTP', name: 'web' }]),
      ),
    ).toBeUndefined();
    expect(
      a2aEndpointOf(env('Development', [{ name: 'a2a', type: 'A2A' } as any])),
    ).toBeUndefined();
  });
});

describe('a2aEndpointName', () => {
  it('takes the name from a binding', () => {
    expect(
      a2aEndpointName([env('Staging'), env('Development', [A2A_ENDPOINT])]),
    ).toBe('a2a');
  });

  it('takes it from the latest release of an agent that is not deployed', () => {
    const release = {
      metadata: { name: 'billing-agent-78bdb46547' },
      spec: {
        workload: {
          container: { image: 'x' },
          endpoints: {
            web: { port: 80, type: 'HTTP' },
            agent: { port: 8002, protocol: 'A2A', type: 'A2A' },
          },
        },
      },
    } as unknown as AgentReleaseResource;
    expect(a2aEndpointName([env('Development')], release)).toBe('agent');
    expect(a2aEndpointName([env('Development')])).toBeUndefined();
  });
});

describe('URLs', () => {
  it('serves the agent card on the host and port of the A2A URL', () => {
    expect(agentCardUrl(BILLING_SERVICE)).toBe(
      `${BILLING_SERVICE}/.well-known/agent-card.json`,
    );
    expect(agentCardUrl(`${BILLING_SERVICE}/a2a/`)).toBe(
      `${BILLING_SERVICE}/.well-known/agent-card.json`,
    );
  });

  it('sends JSON-RPC to the path of the card on the same Service', () => {
    expect(jsonRpcUrl(BILLING_SERVICE, BILLING_CARD_V1, '1.0')).toBe(
      `${BILLING_SERVICE}/a2a`,
    );
    // A card that names the Service by its short name works the same.
    expect(
      jsonRpcUrl(
        BILLING_SERVICE,
        {
          supportedInterfaces: [
            {
              protocolBinding: 'JSONRPC',
              protocolVersion: '1.0',
              url: 'http://billing-agent:8002/rpc',
            },
          ],
        },
        '1.0',
      ),
    ).toBe(`${BILLING_SERVICE}/rpc`);
  });

  it('keeps the A2A URL for a card elsewhere, or none', () => {
    expect(
      jsonRpcUrl(
        BILLING_SERVICE,
        {
          supportedInterfaces: [
            {
              protocolBinding: 'JSONRPC',
              protocolVersion: '1.0',
              url: 'https://agents.example.com/billing',
            },
          ],
        },
        '1.0',
      ),
    ).toBe(BILLING_SERVICE);
    expect(jsonRpcUrl(BILLING_SERVICE, undefined, '1.0')).toBe(BILLING_SERVICE);
  });
});

describe('the tools.a2a entry', () => {
  it('names the env var after the agent', () => {
    expect(a2aEnvVarName('billing-agent')).toBe('BILLING_AGENT_URL');
    expect(a2aEnvVarName('support-triage')).toBe('SUPPORT_TRIAGE_URL');
    expect(a2aEnvVarName('7-day-agent')).toBe('AGENT_7_DAY_AGENT_URL');
  });

  it('is the entry of the support-desk sample', () => {
    expect(
      a2aToolSnippet({
        project: 'support-desk',
        agent: 'billing-agent',
        endpoint: 'a2a',
      }),
    ).toBe(
      [
        'tools:',
        '  a2a:',
        '    - agent:',
        '        project: support-desk',
        '        name: billing-agent',
        '        endpoint: a2a',
        '      envBindings:',
        '        address: BILLING_AGENT_URL',
        '',
      ].join('\n'),
    );
  });
});

describe('selectEnvironment', () => {
  const envs = [
    env('Development'),
    env('Staging', [A2A_ENDPOINT]),
    env('Production', [{ ...A2A_ENDPOINT, type: 'HTTP' }]),
  ];

  it('shows the environment the URL names', () => {
    expect(selectEnvironment(envs, 'production')?.name).toBe('Production');
  });

  it('else the lowest one with an A2A endpoint, else the first', () => {
    expect(selectEnvironment(envs)?.name).toBe('Staging');
    expect(selectEnvironment(envs, 'qa')?.name).toBe('Staging');
    expect(selectEnvironment([env('Development')])?.name).toBe('Development');
    expect(selectEnvironment([])).toBeUndefined();
  });
});
