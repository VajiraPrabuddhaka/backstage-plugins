import { Entity } from '@backstage/catalog-model';

/**
 * Backstage catalog AgentType kind Entity. Represents an OpenChoreo
 * namespaced agent type: the template that decides how the Agents naming it
 * run.
 *
 * @public
 */
export interface AgentTypeEntityV1alpha1 extends Entity {
  /**
   * The apiVersion string of the AgentType.
   */
  apiVersion: 'backstage.io/v1alpha1';
  /**
   * The kind of the entity
   */
  kind: 'AgentType';
  /**
   * The specification of the AgentType Entity
   */
  spec: {
    /**
     * The domain this agent type belongs to
     */
    domain?: string;
    /**
     * Where an agent of this type runs: deployment, agent-sandbox or
     * agent-substrate.
     */
    workloadType?: string;
    /**
     * Ids of the resources the type renders per environment.
     */
    resources?: string[];
  };
}
