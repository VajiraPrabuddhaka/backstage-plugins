/**
 * Query keys of an agent's deploy state. The Overview cards and the views of
 * the Deploy tab read the same cached queries, so a change made on one shows
 * on the others.
 */
export const agentEnvironmentsQueryKey = (ref: string) => [
  'agent-environment-info',
  ref,
];

export const agentReleasesQueryKey = (ref: string) => ['agent-releases', ref];
