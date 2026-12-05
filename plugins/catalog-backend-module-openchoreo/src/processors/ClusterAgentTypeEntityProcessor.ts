import { CatalogProcessor } from '@backstage/plugin-catalog-node';
import { ClusterAgentTypeEntityV1alpha1 } from '../kinds/ClusterAgentTypeEntityV1alpha1';

/**
 * Processor for ClusterAgentType entities.
 * Cluster-scoped: no domain relationships, so the processor only validates
 * the kind. The instanceOf relations come from AgentEntityProcessor.
 */
export class ClusterAgentTypeEntityProcessor implements CatalogProcessor {
  getProcessorName(): string {
    return 'ClusterAgentTypeEntityProcessor';
  }

  async validateEntityKind(
    entity: ClusterAgentTypeEntityV1alpha1,
  ): Promise<boolean> {
    return entity.kind === 'ClusterAgentType';
  }
}
