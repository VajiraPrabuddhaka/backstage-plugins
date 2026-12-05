import { Entity } from '@backstage/catalog-model';

/**
 * Backstage catalog Agent kind Entity. Represents an OpenChoreo Agent: an AI
 * agent in a project, run through an (Cluster)AgentType, with its system
 * prompt, models, tools and workspace. The prompt, models, tools and
 * workspace are read live from the OpenChoreo API, so only the references
 * that relations are built from are kept here.
 *
 * @public
 */
export interface AgentEntityV1alpha1 extends Entity {
  /**
   * The apiVersion string of the Agent.
   */
  apiVersion: 'backstage.io/v1alpha1';
  /**
   * The kind of the entity
   */
  kind: 'Agent';
  /**
   * The specification of the Agent Entity
   */
  spec: {
    /** Name of the referenced (Cluster)AgentType. */
    type: string;
    /** Owner entity ref. */
    owner: string;
    /** The owning project, as a System entity ref. */
    system: string;
    /**
     * Entity refs of what the agent calls: the components serving its MCP
     * servers, the agents it calls over A2A, the Endpoints it reaches tools
     * or models through, and its model Resources.
     */
    dependsOn?: string[];
  };
}
