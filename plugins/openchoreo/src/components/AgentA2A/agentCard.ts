import type { A2AAgentCard } from '../../api/OpenChoreoClientApi';
import {
  asArray,
  asRecord,
  asString,
  cardInterfaces,
  detectA2AProtocol,
  type A2AInterface,
  type A2AProtocolVersion,
} from './a2aProtocol';

/** A skill an agent card lists: something the agent can do. */
export interface AgentCardSkill {
  id: string;
  name: string;
  description?: string;
  tags: string[];
  /** Example requests for the skill. */
  examples: string[];
  /** Media types the skill takes, when they differ from the card's. */
  inputModes: string[];
  /** Media types the skill returns, when they differ from the card's. */
  outputModes: string[];
}

/** A capability of the agent, and whether it has it. */
export interface AgentCardCapability {
  label: string;
  enabled: boolean;
}

/** A security scheme of the card, as a caller has to meet it. */
export interface AgentCardSecurityScheme {
  name: string;
  summary: string;
  description?: string;
}

/** The fields of an agent card that the card view shows. */
export interface AgentCardSummary {
  name?: string;
  description?: string;
  version?: string;
  provider?: { organization?: string; url?: string };
  documentationUrl?: string;
  protocol: A2AProtocolVersion;
  interfaces: A2AInterface[];
  capabilities: AgentCardCapability[];
  /** URIs of the protocol extensions the agent supports. */
  extensions: string[];
  defaultInputModes: string[];
  defaultOutputModes: string[];
  skills: AgentCardSkill[];
  securitySchemes: AgentCardSecurityScheme[];
}

function strings(value: unknown): string[] {
  return asArray(value).filter((v): v is string => typeof v === 'string');
}

function skillOf(raw: unknown, index: number): AgentCardSkill {
  const skill = asRecord(raw) ?? {};
  const id = asString(skill.id) ?? `skill-${index + 1}`;
  return {
    id,
    name: asString(skill.name) ?? id,
    description: asString(skill.description),
    tags: strings(skill.tags),
    examples: strings(skill.examples),
    inputModes: strings(skill.inputModes),
    outputModes: strings(skill.outputModes),
  };
}

/**
 * What a caller has to present for a security scheme. An A2A 1.0 card names
 * the kind of scheme by its key, such as apiKeySecurityScheme, and an A2A 0.3
 * card has an OpenAPI security scheme with a type.
 */
export function describeSecurityScheme(raw: unknown): {
  summary: string;
  description?: string;
} {
  const scheme = asRecord(raw) ?? {};
  const apiKey = asRecord(scheme.apiKeySecurityScheme);
  const httpAuth = asRecord(scheme.httpAuthSecurityScheme);
  const oauth2 = asRecord(scheme.oauth2SecurityScheme);
  const oidc = asRecord(scheme.openIdConnectSecurityScheme);
  const mtls = asRecord(scheme.mtlsSecurityScheme);
  const inner = apiKey ?? httpAuth ?? oauth2 ?? oidc ?? mtls ?? scheme;
  const description = asString(inner.description);

  const apiKeyIn = (location?: string, name?: string) =>
    ['API key', location && `in ${location}`, name].filter(Boolean).join(' ');
  const http = (authScheme?: string, bearerFormat?: string) =>
    `HTTP ${authScheme ?? 'auth'}${bearerFormat ? ` (${bearerFormat})` : ''}`;
  const openIdConnect = (url?: string) =>
    url ? `OpenID Connect (${url})` : 'OpenID Connect';

  let summary = 'Unknown scheme';
  if (apiKey) {
    summary = apiKeyIn(asString(apiKey.location), asString(apiKey.name));
  } else if (httpAuth) {
    summary = http(asString(httpAuth.scheme), asString(httpAuth.bearerFormat));
  } else if (oauth2) {
    summary = 'OAuth 2.0';
  } else if (oidc) {
    summary = openIdConnect(asString(oidc.openIdConnectUrl));
  } else if (mtls) {
    summary = 'Mutual TLS';
  } else {
    switch (scheme.type) {
      case 'apiKey':
        summary = apiKeyIn(asString(scheme.in), asString(scheme.name));
        break;
      case 'http':
        summary = http(asString(scheme.scheme), asString(scheme.bearerFormat));
        break;
      case 'oauth2':
        summary = 'OAuth 2.0';
        break;
      case 'openIdConnect':
        summary = openIdConnect(asString(scheme.openIdConnectUrl));
        break;
      case 'mutualTLS':
        summary = 'Mutual TLS';
        break;
      default:
        break;
    }
  }
  return { summary, description };
}

/**
 * The fields of an agent card that the card view shows, from an A2A 1.0 or
 * 0.3 card. Missing fields stay empty rather than failing the view, as an
 * agent writes its own card.
 */
export function summarizeAgentCard(card: A2AAgentCard): AgentCardSummary {
  const capabilities = asRecord(card.capabilities) ?? {};
  const provider = asRecord(card.provider);

  const capabilityList: AgentCardCapability[] = [
    { label: 'Streaming', enabled: capabilities.streaming === true },
    {
      label: 'Push notifications',
      enabled: capabilities.pushNotifications === true,
    },
  ];
  if ('stateTransitionHistory' in capabilities) {
    capabilityList.push({
      label: 'State transition history',
      enabled: capabilities.stateTransitionHistory === true,
    });
  }
  const extendedCard =
    capabilities.extendedAgentCard ?? card.supportsAuthenticatedExtendedCard;
  if (extendedCard !== undefined) {
    capabilityList.push({
      label: 'Extended agent card',
      enabled: extendedCard === true,
    });
  }

  return {
    name: asString(card.name),
    description: asString(card.description),
    version: asString(card.version),
    provider: provider
      ? {
          organization: asString(provider.organization),
          url: asString(provider.url),
        }
      : undefined,
    documentationUrl: asString(card.documentationUrl),
    protocol: detectA2AProtocol(card),
    interfaces: cardInterfaces(card),
    capabilities: capabilityList,
    extensions: asArray(capabilities.extensions)
      .map(e => asString(asRecord(e)?.uri))
      .filter((uri): uri is string => !!uri),
    defaultInputModes: strings(card.defaultInputModes),
    defaultOutputModes: strings(card.defaultOutputModes),
    skills: asArray(card.skills).map(skillOf),
    securitySchemes: Object.entries(asRecord(card.securitySchemes) ?? {}).map(
      ([name, scheme]) => ({ name, ...describeSecurityScheme(scheme) }),
    ),
  };
}
