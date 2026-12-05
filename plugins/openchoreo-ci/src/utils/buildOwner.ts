import type { Entity } from '@backstage/catalog-model';
import {
  CHOREO_ANNOTATIONS,
  type ModelsBuild,
} from '@openchoreo/backstage-plugin-common';

/**
 * Whether an entity is an Agent. An Agent's builds come from its own routes
 * rather than from its project's workflow runs, and it is built from its
 * spec.workflow as it is, with no custom parameters.
 */
export function isAgentEntity(entity: Entity): boolean {
  return entity.kind.toLowerCase() === 'agent';
}

/** The agent, project and namespace of an Agent entity, from its annotations. */
export interface AgentEntityDetails {
  agentName: string;
  projectName: string;
  namespaceName: string;
}

export function agentEntityDetails(entity: Entity): AgentEntityDetails {
  const annotations = entity.metadata.annotations ?? {};
  const agentName = annotations[CHOREO_ANNOTATIONS.AGENT];
  const projectName = annotations[CHOREO_ANNOTATIONS.PROJECT];
  const namespaceName = annotations[CHOREO_ANNOTATIONS.NAMESPACE];
  if (!agentName || !projectName || !namespaceName) {
    throw new Error(
      'Missing required OpenChoreo annotations on Agent entity. ' +
        `Required: ${CHOREO_ANNOTATIONS.AGENT}, ${CHOREO_ANNOTATIONS.PROJECT}, ${CHOREO_ANNOTATIONS.NAMESPACE}`,
    );
  }
  return { agentName, projectName, namespaceName };
}

/**
 * The query parameter that names what a run builds, for the CI backend's run
 * routes: the agent of an agent's build run, else its component.
 */
export function buildOwnerParams(
  build: Pick<ModelsBuild, 'componentName' | 'agentName'>,
): Record<string, string> {
  return build.agentName
    ? { agentName: build.agentName }
    : { componentName: build.componentName };
}
