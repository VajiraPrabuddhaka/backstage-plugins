import {
  CatalogProcessor,
  CatalogProcessorEmit,
  processingResult,
} from '@backstage/plugin-catalog-node';
import {
  CompoundEntityRef,
  RELATION_DEPENDENCY_OF,
  RELATION_DEPENDS_ON,
  RELATION_HAS_PART,
  RELATION_OWNED_BY,
  RELATION_OWNER_OF,
  RELATION_PART_OF,
  parseEntityRef,
} from '@backstage/catalog-model';
import { LocationSpec } from '@backstage/plugin-catalog-common';
import {
  CHOREO_ANNOTATIONS,
  RELATION_HAS_INSTANCE,
  RELATION_INSTANCE_OF,
} from '@openchoreo/backstage-plugin-common';
import { AgentEntityV1alpha1 } from '../kinds/AgentEntityV1alpha1';

/**
 * Processor for Agent entities. Agent is a custom kind, so the relations the
 * built-in processor emits for Components (owner, system, dependsOn) are
 * emitted here, alongside instanceOf to the (Cluster)AgentType.
 */
export class AgentEntityProcessor implements CatalogProcessor {
  getProcessorName(): string {
    return 'AgentEntityProcessor';
  }

  async validateEntityKind(entity: AgentEntityV1alpha1): Promise<boolean> {
    return entity.kind === 'Agent';
  }

  async postProcessEntity(
    entity: AgentEntityV1alpha1,
    _location: LocationSpec,
    emit: CatalogProcessorEmit,
  ): Promise<AgentEntityV1alpha1> {
    if (entity.kind !== 'Agent') {
      return entity;
    }

    const namespace = entity.metadata.namespace || 'default';
    const selfRef: CompoundEntityRef = {
      kind: 'agent',
      namespace,
      name: entity.metadata.name,
    };
    const emitPair = (
      target: CompoundEntityRef,
      forward: string,
      inverse: string,
    ) => {
      emit(
        processingResult.relation({ source: selfRef, target, type: forward }),
      );
      emit(
        processingResult.relation({
          source: target,
          target: selfRef,
          type: inverse,
        }),
      );
    };

    if (entity.spec.owner) {
      emitPair(
        parseEntityRef(entity.spec.owner, {
          defaultKind: 'group',
          defaultNamespace: namespace,
        }),
        RELATION_OWNED_BY,
        RELATION_OWNER_OF,
      );
    }

    if (entity.spec.system) {
      emitPair(
        parseEntityRef(entity.spec.system, {
          defaultKind: 'system',
          defaultNamespace: namespace,
        }),
        RELATION_PART_OF,
        RELATION_HAS_PART,
      );
    }

    const typeName =
      entity.metadata.annotations?.[CHOREO_ANNOTATIONS.AGENT_TYPE];
    if (typeName) {
      const isClusterType =
        entity.metadata.annotations?.[CHOREO_ANNOTATIONS.AGENT_TYPE_KIND] ===
        'ClusterAgentType';
      emitPair(
        {
          kind: isClusterType ? 'clusteragenttype' : 'agenttype',
          namespace: isClusterType ? 'openchoreo-cluster' : namespace,
          name: typeName,
        },
        RELATION_INSTANCE_OF,
        RELATION_HAS_INSTANCE,
      );
    }

    for (const ref of entity.spec.dependsOn ?? []) {
      emitPair(
        parseEntityRef(ref, {
          defaultKind: 'component',
          defaultNamespace: namespace,
        }),
        RELATION_DEPENDS_ON,
        RELATION_DEPENDENCY_OF,
      );
    }

    return entity;
  }
}
