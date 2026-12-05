import { describeA2AError } from './a2aErrors';
import { describeSecurityScheme, summarizeAgentCard } from './agentCard';
import {
  BILLING_CARD_V1,
  BILLING_SERVICE,
  CARD_V03,
  responseError,
} from './testFixtures';

describe('summarizeAgentCard', () => {
  it('reads an A2A 1.0 card', () => {
    expect(summarizeAgentCard(BILLING_CARD_V1)).toEqual({
      name: 'billing_agent',
      description: 'GeoGrid billing specialist.',
      version: '1.0.0',
      provider: undefined,
      documentationUrl: undefined,
      protocol: '1.0',
      interfaces: [
        {
          url: `${BILLING_SERVICE}/a2a`,
          protocolBinding: 'JSONRPC',
          protocolVersion: '1.0',
        },
      ],
      capabilities: [
        { label: 'Streaming', enabled: true },
        { label: 'Push notifications', enabled: false },
      ],
      extensions: [],
      defaultInputModes: ['text/plain'],
      defaultOutputModes: ['text/plain'],
      skills: [
        {
          id: 'billing_agent',
          name: 'model',
          description: 'GeoGrid billing specialist.',
          tags: ['llm'],
          examples: [],
          inputModes: [],
          outputModes: [],
        },
      ],
      securitySchemes: [],
    });
  });

  it('reads an A2A 0.3 card with a provider, skills and security', () => {
    const summary = summarizeAgentCard(CARD_V03);
    expect(summary.protocol).toBe('0.3');
    expect(summary.provider).toEqual({
      organization: 'Acme',
      url: 'https://acme.example',
    });
    expect(summary.capabilities).toContainEqual({
      label: 'State transition history',
      enabled: true,
    });
    expect(summary.skills[0]).toMatchObject({
      name: 'Plan a trip',
      examples: ['Plan a weekend in Kandy'],
      outputModes: ['application/json'],
    });
    expect(summary.securitySchemes).toEqual([
      { name: 'apiKey', summary: 'API key in header X-API-Key' },
      { name: 'bearer', summary: 'HTTP bearer (JWT)' },
    ]);
  });

  it('keeps going on a card with fields of the wrong type', () => {
    const summary = summarizeAgentCard({
      name: 42,
      skills: [{ tags: 'llm' }, 'nonsense'],
      capabilities: 'all',
    });
    expect(summary.name).toBeUndefined();
    expect(summary.skills.map(s => s.id)).toEqual(['skill-1', 'skill-2']);
    expect(summary.skills[0].tags).toEqual([]);
  });
});

describe('describeSecurityScheme', () => {
  it('describes the schemes of an A2A 1.0 card by their key', () => {
    expect(
      describeSecurityScheme({
        apiKeySecurityScheme: { location: 'header', name: 'api-key' },
      }),
    ).toEqual({ summary: 'API key in header api-key' });
    expect(
      describeSecurityScheme({
        httpAuthSecurityScheme: { scheme: 'Bearer', description: 'A JWT' },
      }),
    ).toEqual({ summary: 'HTTP Bearer', description: 'A JWT' });
    expect(
      describeSecurityScheme({
        openIdConnectSecurityScheme: {
          openIdConnectUrl: 'https://idp/.well-known/openid-configuration',
        },
      }).summary,
    ).toBe('OpenID Connect (https://idp/.well-known/openid-configuration)');
    expect(describeSecurityScheme({ mtlsSecurityScheme: {} }).summary).toBe(
      'Mutual TLS',
    );
    expect(describeSecurityScheme({ oauth2SecurityScheme: {} }).summary).toBe(
      'OAuth 2.0',
    );
    expect(describeSecurityScheme({ type: 'weird' }).summary).toBe(
      'Unknown scheme',
    );
  });
});

describe('describeA2AError', () => {
  it('explains a missing agent:invoke', async () => {
    const view = describeA2AError(
      await responseError(403, 'forbidden', 'NotAllowedError'),
      'development',
    );
    expect(view.kind).toBe('forbidden');
    expect(view.message).toContain('agent:invoke');
    expect(view.message).toContain('development');
  });

  it('explains an environment without an A2A endpoint', async () => {
    const view = describeA2AError(
      await responseError(404, 'A2A endpoint not found', 'NotFoundError'),
      'staging',
    );
    expect(view).toMatchObject({
      kind: 'not-found',
      title: 'No A2A endpoint in staging',
    });
    expect(view.message).toContain('A2A endpoint not found');
  });

  it('says the agent is unreachable on a 502', async () => {
    const view = describeA2AError(
      await responseError(
        502,
        'The agent is unreachable: the agent could not be reached',
        'AgentUnreachableError',
      ),
      'development',
    );
    expect(view).toEqual({
      kind: 'unreachable',
      title: 'The agent is unreachable',
      message:
        'The agent could not be reached. Check that the agent runs in development, for example with View K8s Artifacts on the Deploy tab.',
    });
  });

  it('passes other failures on', async () => {
    expect(describeA2AError(new Error('offline'), 'development')).toEqual({
      kind: 'failed',
      title: 'The request failed',
      message: 'offline',
    });
    expect(
      describeA2AError(
        await responseError(400, 'method not allowed', 'InputError'),
        'dev',
      ).kind,
    ).toBe('rejected');
  });
});
