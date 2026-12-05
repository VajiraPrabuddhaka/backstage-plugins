import { Entity } from '@backstage/catalog-model';

/**
 * Backstage catalog ClusterAgentType kind Entity. Represents an OpenChoreo
 * cluster-scoped agent type, which an Agent in any namespace can name.
 *
 * @public
 */
export interface ClusterAgentTypeEntityV1alpha1 extends Entity {
  /**
   * The apiVersion string of the ClusterAgentType.
   */
  apiVersion: 'backstage.io/v1alpha1';
  /**
   * The kind of the entity
   */
  kind: 'ClusterAgentType';
  /**
   * The specification of the ClusterAgentType Entity
   */
  spec: {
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
