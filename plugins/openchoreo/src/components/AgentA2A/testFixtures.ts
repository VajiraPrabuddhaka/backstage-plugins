import { ResponseError } from '@backstage/errors';

/**
 * The error the client throws for a failed call to the backend, with the
 * error body the backend sends.
 */
export function responseError(
  statusCode: number,
  message: string,
  name = 'Error',
): Promise<ResponseError> {
  return ResponseError.fromResponse(
    new Response(
      JSON.stringify({ error: { name, message }, response: { statusCode } }),
      { status: statusCode, headers: { 'Content-Type': 'application/json' } },
    ) as any,
  );
}

/** The Service of billing-agent in development, on the kind test bed. */
export const BILLING_SERVICE =
  'http://billing-agent.dp-default-support-desk-development-d9be60f2.svc.cluster.local:8002';

/** The card billing-agent serves in development: an A2A 1.0 card. */
export const BILLING_CARD_V1 = {
  name: 'billing_agent',
  version: '1.0.0',
  description: 'GeoGrid billing specialist.',
  capabilities: { pushNotifications: false, streaming: true },
  defaultInputModes: ['text/plain'],
  defaultOutputModes: ['text/plain'],
  skills: [
    {
      id: 'billing_agent',
      name: 'model',
      description: 'GeoGrid billing specialist.',
      tags: ['llm'],
    },
  ],
  supportedInterfaces: [
    {
      protocolBinding: 'JSONRPC',
      protocolVersion: '1.0',
      url: `${BILLING_SERVICE}/a2a`,
    },
  ],
};

/** An A2A 0.3 card, with a main url, a provider and security schemes. */
export const CARD_V03 = {
  name: 'travel_agent',
  version: '0.4.2',
  description: 'Plans trips.',
  protocolVersion: '0.3.0',
  url: 'http://travel-agent.ns.svc.cluster.local:9999/',
  preferredTransport: 'JSONRPC',
  additionalInterfaces: [
    {
      url: 'http://travel-agent.ns.svc.cluster.local:9999/',
      transport: 'JSONRPC',
    },
    { url: 'http://travel-agent.ns.svc.cluster.local:9998', transport: 'GRPC' },
  ],
  provider: { organization: 'Acme', url: 'https://acme.example' },
  capabilities: {
    streaming: false,
    pushNotifications: true,
    stateTransitionHistory: true,
  },
  defaultInputModes: ['text/plain'],
  defaultOutputModes: ['text/plain', 'application/json'],
  securitySchemes: {
    apiKey: { type: 'apiKey', in: 'header', name: 'X-API-Key' },
    bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
  },
  skills: [
    {
      id: 'plan_trip',
      name: 'Plan a trip',
      description: 'Plans a trip from a city to a city.',
      tags: ['travel'],
      examples: ['Plan a weekend in Kandy'],
      inputModes: ['text/plain'],
      outputModes: ['application/json'],
    },
  ],
};

/** A task of A2A 1.0 in a state, with an answer when it has one. */
export function taskV1(
  state: string,
  options: { answer?: string; status?: string; id?: string } = {},
) {
  return {
    id: options.id ?? 'task-1',
    contextId: 'ctx-1',
    status: {
      state,
      ...(options.status
        ? {
            message: {
              messageId: 'm-status',
              role: 'ROLE_AGENT',
              parts: [{ text: options.status }],
            },
          }
        : {}),
    },
    ...(options.answer
      ? {
          artifacts: [{ artifactId: 'a-1', parts: [{ text: options.answer }] }],
        }
      : {}),
  };
}
