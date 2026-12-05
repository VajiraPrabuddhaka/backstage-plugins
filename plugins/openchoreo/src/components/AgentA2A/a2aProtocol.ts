import type {
  A2AAgentCard,
  A2AJsonRpcRequest,
} from '../../api/OpenChoreoClientApi';

/**
 * The A2A protocol versions that the A2A proxy of the OpenChoreo API
 * forwards. An agent card says which one an agent speaks, and the two name
 * their JSON-RPC methods and shape their messages differently.
 */
export type A2AProtocolVersion = '1.0' | '0.3';

/** The JSON-RPC methods of each version that the proxy allows. */
export const A2A_METHODS: Record<
  A2AProtocolVersion,
  { send: string; get: string; cancel: string }
> = {
  '1.0': { send: 'SendMessage', get: 'GetTask', cancel: 'CancelTask' },
  '0.3': { send: 'message/send', get: 'tasks/get', cancel: 'tasks/cancel' },
};

/** One interface of an agent card: where the agent takes which binding. */
export interface A2AInterface {
  url: string;
  /** JSONRPC, GRPC or HTTP+JSON. */
  protocolBinding: string;
  protocolVersion?: string;
}

export function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

export function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined;
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/**
 * The interfaces of an agent card. An A2A 1.0 card lists them in
 * supportedInterfaces. An A2A 0.3 card has a main url, served over its
 * preferredTransport (JSONRPC when omitted), and lists the others in
 * additionalInterfaces, all of the card's protocolVersion.
 */
export function cardInterfaces(card: A2AAgentCard): A2AInterface[] {
  const interfaces: A2AInterface[] = [];
  const add = (item: A2AInterface) => {
    const seen = interfaces.some(
      i =>
        i.url === item.url &&
        i.protocolBinding.toUpperCase() === item.protocolBinding.toUpperCase(),
    );
    if (!seen) interfaces.push(item);
  };

  for (const raw of asArray(card.supportedInterfaces)) {
    const item = asRecord(raw);
    const url = asString(item?.url);
    if (!url) continue;
    add({
      url,
      protocolBinding: asString(item?.protocolBinding) ?? '',
      protocolVersion: asString(item?.protocolVersion),
    });
  }

  const cardVersion = asString(card.protocolVersion);
  const mainUrl = asString(card.url);
  if (mainUrl) {
    add({
      url: mainUrl,
      protocolBinding: asString(card.preferredTransport) ?? 'JSONRPC',
      protocolVersion: cardVersion,
    });
  }
  for (const raw of asArray(card.additionalInterfaces)) {
    const item = asRecord(raw);
    const url = asString(item?.url);
    if (!url) continue;
    add({
      url,
      protocolBinding: asString(item?.transport) ?? '',
      protocolVersion: cardVersion,
    });
  }
  return interfaces;
}

const isJsonRpc = (i: A2AInterface) =>
  i.protocolBinding.toUpperCase() === 'JSONRPC';

const isVersion = (i: A2AInterface, version: A2AProtocolVersion) =>
  version === '1.0'
    ? /^1(\.|$)/.test(i.protocolVersion ?? '')
    : /^0\./.test(i.protocolVersion ?? '');

/**
 * The A2A version to talk to an agent in, read from its card: 1.0 when the
 * card has a JSON-RPC interface of version 1, and 0.3 when it has one of an
 * earlier version or is a 0.3 card, with a top-level url and
 * protocolVersion. A card that says neither is taken for 1.0, the current
 * version. The proxy sends a request with the A2A-Version of its method.
 */
export function detectA2AProtocol(card?: A2AAgentCard): A2AProtocolVersion {
  if (!card) return '1.0';
  const jsonRpc = cardInterfaces(card).filter(isJsonRpc);
  if (jsonRpc.some(i => isVersion(i, '1.0'))) return '1.0';
  if (jsonRpc.some(i => isVersion(i, '0.3'))) return '0.3';
  if (/^0\./.test(asString(card.protocolVersion) ?? '')) return '0.3';
  if (!Array.isArray(card.supportedInterfaces) && asString(card.url)) {
    return '0.3';
  }
  return '1.0';
}

/** How a version is named in the views. */
export function protocolLabel(version: A2AProtocolVersion): string {
  return `A2A ${version}`;
}

/**
 * The URL of the agent's JSON-RPC interface for a version, as its card
 * gives it, preferring an interface of that version. The proxy of the API
 * picks the same one.
 */
export function jsonRpcInterfaceUrl(
  card: A2AAgentCard | undefined,
  version: A2AProtocolVersion,
): string | undefined {
  if (!card) return undefined;
  const jsonRpc = cardInterfaces(card).filter(isJsonRpc);
  return (jsonRpc.find(i => isVersion(i, version)) ?? jsonRpc[0])?.url;
}

/** What a user sends: the text, and the conversation it continues. */
export interface A2AMessageInput {
  text: string;
  /** A unique id for the message, created by the sender. */
  messageId: string;
  /** The conversation the message continues: a contextId the agent gave. */
  contextId?: string;
  /** The task the message continues, when that task asked for input. */
  taskId?: string;
}

/**
 * A request that sends a user's text message to the agent: SendMessage in
 * A2A 1.0, with role ROLE_USER and a text part, or message/send in A2A 0.3,
 * with role user and a part of kind text. The proxy of the API makes the
 * send return at once, so the agent answers with a task to poll.
 */
export function buildSendMessageRequest(
  version: A2AProtocolVersion,
  id: string,
  input: A2AMessageInput,
): A2AJsonRpcRequest {
  const conversation = {
    ...(input.contextId ? { contextId: input.contextId } : {}),
    ...(input.taskId ? { taskId: input.taskId } : {}),
  };
  const message =
    version === '0.3'
      ? {
          kind: 'message',
          messageId: input.messageId,
          role: 'user',
          parts: [{ kind: 'text', text: input.text }],
          ...conversation,
        }
      : {
          messageId: input.messageId,
          role: 'ROLE_USER',
          parts: [{ text: input.text }],
          ...conversation,
        };
  return {
    jsonrpc: '2.0',
    id,
    method: A2A_METHODS[version].send,
    params: { message },
  };
}

/** A request that reads a task: GetTask in A2A 1.0, tasks/get in 0.3. */
export function buildGetTaskRequest(
  version: A2AProtocolVersion,
  id: string,
  taskId: string,
): A2AJsonRpcRequest {
  return {
    jsonrpc: '2.0',
    id,
    method: A2A_METHODS[version].get,
    params: { id: taskId },
  };
}

/** A request that cancels a task: CancelTask in A2A 1.0, tasks/cancel in 0.3. */
export function buildCancelTaskRequest(
  version: A2AProtocolVersion,
  id: string,
  taskId: string,
): A2AJsonRpcRequest {
  return {
    jsonrpc: '2.0',
    id,
    method: A2A_METHODS[version].cancel,
    params: { id: taskId },
  };
}

/** Quotes a value for a POSIX shell. */
function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/**
 * A curl command that sends a text message to the agent at url, the
 * address of its JSON-RPC interface. An A2A 1.0 request carries the
 * A2A-Version header, as an agent takes a request without one for A2A 0.3.
 * Without the proxy in between, the agent may answer only once the task is
 * done, so the reply comes back in the same call.
 */
export function buildCurlExample(
  url: string,
  version: A2AProtocolVersion,
  text: string,
): string {
  const request = buildSendMessageRequest(version, '1', {
    text,
    messageId: 'msg-1',
  });
  const lines = [
    `curl -s ${shellQuote(url)}`,
    `-H 'Content-Type: application/json'`,
    ...(version === '1.0' ? [`-H 'A2A-Version: 1.0'`] : []),
    `-d ${shellQuote(JSON.stringify(request, null, 2))}`,
  ];
  return lines.join(' \\\n  ');
}
