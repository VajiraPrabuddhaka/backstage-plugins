import { ResponseError } from '@backstage/errors';
import { getErrorMessage } from '../../utils/errorUtils';

/** Why a call to the A2A proxy of the API failed. */
export type A2AErrorKind =
  | 'forbidden'
  | 'not-found'
  | 'unreachable'
  | 'rejected'
  | 'failed';

/** A failed call to the A2A proxy, worded for the user. */
export interface A2AErrorView {
  kind: A2AErrorKind;
  title: string;
  message: string;
}

/**
 * Describes a failed call to the A2A proxy of the API, by its status: no
 * agent:invoke on the agent (403), no A2A endpoint in the environment yet
 * (404), an agent that cannot be reached or answered with an HTTP error
 * (502), and a request the API refused (400).
 */
export function describeA2AError(
  error: unknown,
  environment: string,
): A2AErrorView {
  const status = error instanceof ResponseError ? error.statusCode : undefined;
  const detail = getErrorMessage(error);
  switch (status) {
    case 403:
      return {
        kind: 'forbidden',
        title: 'No permission to invoke the agent',
        message: `You do not have permission to talk to this agent in ${environment}. Reading its agent card and sending it messages need the agent:invoke action on the agent.`,
      };
    case 404:
      return {
        kind: 'not-found',
        title: `No A2A endpoint in ${environment}`,
        message: `The agent has no A2A endpoint in ${environment} yet, or it is not deployed there any more (${detail}).`,
      };
    case 502: {
      // The title says it already; keep what the API found out.
      const reason = detail.replace(/^The agent is unreachable(: )?/, '');
      const sentence = reason
        ? `${reason.charAt(0).toUpperCase()}${reason.slice(1)}. `
        : '';
      return {
        kind: 'unreachable',
        title: 'The agent is unreachable',
        message: `${sentence}Check that the agent runs in ${environment}, for example with View K8s Artifacts on the Deploy tab.`,
      };
    }
    case 400:
      return {
        kind: 'rejected',
        title: 'The request was refused',
        message: detail,
      };
    default:
      return { kind: 'failed', title: 'The request failed', message: detail };
  }
}
