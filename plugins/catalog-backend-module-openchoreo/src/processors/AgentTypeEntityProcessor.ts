import {
  CatalogProcessor,
  CatalogProcessorEmit,
  processingResult,
} from '@backstage/plugin-catalog-node';
import { LocationSpec } from '@backstage/plugin-catalog-common';
import {
  RELATION_HAS_PART,
  RELATION_PART_OF,
  parseEntityRef,
} from '@backstage/catalog-model';
import { AgentTypeEntityV1alpha1 } from '../kinds/AgentTypeEntityV1alpha1';

/**
 * Processor for AgentType entities.
 * Namespaced: emits partOf Domain relation, mirroring EndpointTypeEntityProcessor.
 */
export class AgentTypeEntityProcessor implements CatalogProcessor {
  getProcessorName(): string {
    return 'AgentTypeEntityProcessor';
  }

  async validateEntityKind(entity: AgentTypeEntityV1alpha1): Promise<boolean> {
    return entity.kind === 'AgentType';
  }

  async postProcessEntity(
    entity: AgentTypeEntityV1alpha1,
    _location: LocationSpec,
    emit: CatalogProcessorEmit,
  ): Promise<AgentTypeEntityV1alpha1> {
    if (entity.kind !== 'AgentType' || !entity.spec.domain) {
      return entity;
    }

    const sourceRef = {
      kind: 'agenttype',
      namespace: entity.metadata.namespace || 'default',
      name: entity.metadata.name,
    };
    const domainRef = parseEntityRef(entity.spec.domain, {
      defaultKind: 'domain',
      defaultNamespace: entity.metadata.namespace || 'default',
    });
    emit(
      processingResult.relation({
        source: sourceRef,
        target: domainRef,
        type: RELATION_PART_OF,
      }),
    );
    emit(
      processingResult.relation({
        source: domainRef,
        target: sourceRef,
        type: RELATION_HAS_PART,
      }),
    );

    return entity;
  }
}
