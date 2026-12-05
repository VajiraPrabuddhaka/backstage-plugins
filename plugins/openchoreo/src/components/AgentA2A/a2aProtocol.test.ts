import {
  buildCancelTaskRequest,
  buildCurlExample,
  buildGetTaskRequest,
  buildSendMessageRequest,
  cardInterfaces,
  detectA2AProtocol,
  jsonRpcInterfaceUrl,
  protocolLabel,
} from './a2aProtocol';
import { BILLING_CARD_V1, BILLING_SERVICE, CARD_V03 } from './testFixtures';

const SERVICE = BILLING_SERVICE;

describe('detectA2AProtocol', () => {
  it('reads A2A 1.0 from the JSON-RPC interface of a 1.0 card', () => {
    expect(detectA2AProtocol(BILLING_CARD_V1)).toBe('1.0');
  });

  it('reads A2A 0.3 from a card with a top-level url and protocolVersion', () => {
    expect(detectA2AProtocol(CARD_V03)).toBe('0.3');
    expect(
      detectA2AProtocol({ url: 'http://agent:80/', protocolVersion: '0.2.5' }),
    ).toBe('0.3');
  });

  it('prefers 1.0 when a card offers both versions', () => {
    expect(
      detectA2AProtocol({
        supportedInterfaces: [
          {
            protocolBinding: 'JSONRPC',
            protocolVersion: '0.3',
            url: 'http://a/v03',
          },
          {
            protocolBinding: 'JSONRPC',
            protocolVersion: '1.0',
            url: 'http://a/v1',
          },
        ],
      }),
    ).toBe('1.0');
  });

  it('takes 0.3 from a 1.0-shaped card that only has a 0.3 JSON-RPC interface', () => {
    expect(
      detectA2AProtocol({
        supportedInterfaces: [
          {
            protocolBinding: 'GRPC',
            protocolVersion: '1.0',
            url: 'http://a:1',
          },
          {
            protocolBinding: 'JSONRPC',
            protocolVersion: '0.3',
            url: 'http://a:2',
          },
        ],
      }),
    ).toBe('0.3');
  });

  it('falls back to 1.0 for a card that says neither, or none', () => {
    expect(detectA2AProtocol({ name: 'mystery' })).toBe('1.0');
    expect(detectA2AProtocol(undefined)).toBe('1.0');
    expect(protocolLabel('0.3')).toBe('A2A 0.3');
  });
});

describe('cardInterfaces and jsonRpcInterfaceUrl', () => {
  it('lists the interfaces of a 0.3 card once each, with its version', () => {
    expect(cardInterfaces(CARD_V03)).toEqual([
      {
        url: 'http://travel-agent.ns.svc.cluster.local:9999/',
        protocolBinding: 'JSONRPC',
        protocolVersion: '0.3.0',
      },
      {
        url: 'http://travel-agent.ns.svc.cluster.local:9998',
        protocolBinding: 'GRPC',
        protocolVersion: '0.3.0',
      },
    ]);
  });

  it('finds the JSON-RPC URL of the version', () => {
    expect(jsonRpcInterfaceUrl(BILLING_CARD_V1, '1.0')).toBe(`${SERVICE}/a2a`);
    expect(jsonRpcInterfaceUrl(CARD_V03, '0.3')).toBe(
      'http://travel-agent.ns.svc.cluster.local:9999/',
    );
    expect(jsonRpcInterfaceUrl(undefined, '1.0')).toBeUndefined();
  });
});

describe('request builders', () => {
  it('builds a SendMessage of A2A 1.0 with a text part', () => {
    expect(
      buildSendMessageRequest('1.0', 'req-1', {
        text: 'In one sentence, what can you help with?',
        messageId: 'msg-1',
      }),
    ).toEqual({
      jsonrpc: '2.0',
      id: 'req-1',
      method: 'SendMessage',
      params: {
        message: {
          messageId: 'msg-1',
          role: 'ROLE_USER',
          parts: [{ text: 'In one sentence, what can you help with?' }],
        },
      },
    });
  });

  it('continues the conversation and a paused task', () => {
    const request = buildSendMessageRequest('1.0', 'req-2', {
      text: 'Account 42',
      messageId: 'msg-2',
      contextId: 'ctx-1',
      taskId: 'task-1',
    });
    expect(request.params.message).toMatchObject({
      contextId: 'ctx-1',
      taskId: 'task-1',
    });
  });

  it('builds a message/send of A2A 0.3 with a part of kind text', () => {
    expect(
      buildSendMessageRequest('0.3', 'req-3', {
        text: 'Hello',
        messageId: 'msg-3',
        contextId: 'ctx-1',
      }),
    ).toEqual({
      jsonrpc: '2.0',
      id: 'req-3',
      method: 'message/send',
      params: {
        message: {
          kind: 'message',
          messageId: 'msg-3',
          role: 'user',
          parts: [{ kind: 'text', text: 'Hello' }],
          contextId: 'ctx-1',
        },
      },
    });
  });

  it('reads and cancels a task with the methods of each version', () => {
    expect(buildGetTaskRequest('1.0', 'r', 't')).toEqual({
      jsonrpc: '2.0',
      id: 'r',
      method: 'GetTask',
      params: { id: 't' },
    });
    expect(buildGetTaskRequest('0.3', 'r', 't').method).toBe('tasks/get');
    expect(buildCancelTaskRequest('1.0', 'r', 't').method).toBe('CancelTask');
    expect(buildCancelTaskRequest('0.3', 'r', 't')).toEqual({
      jsonrpc: '2.0',
      id: 'r',
      method: 'tasks/cancel',
      params: { id: 't' },
    });
  });
});

describe('buildCurlExample', () => {
  it('sends a SendMessage with the A2A-Version header of 1.0', () => {
    const curl = buildCurlExample(`${SERVICE}/a2a`, '1.0', 'Hello');
    expect(curl).toContain(`curl -s '${SERVICE}/a2a'`);
    expect(curl).toContain(`-H 'A2A-Version: 1.0'`);
    expect(curl).toContain('"method": "SendMessage"');
    expect(curl).toContain('"role": "ROLE_USER"');
  });

  it('sends a message/send without the header for 0.3', () => {
    const curl = buildCurlExample('http://agent:9999/', '0.3', 'Hello');
    expect(curl).not.toContain('A2A-Version');
    expect(curl).toContain('"method": "message/send"');
  });

  it('quotes a single quote in the message for the shell', () => {
    const curl = buildCurlExample('http://agent/', '1.0', "What's up?");
    expect(curl).toContain(`What'\\''s up?`);
  });
});
