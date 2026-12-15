// Copyright 2026 The OpenChoreo Authors
// SPDX-License-Identifier: Apache-2.0

import type { Entity } from '@backstage/catalog-model';
import { CHOREO_ANNOTATIONS } from '@openchoreo/backstage-plugin-common';

/** True for a Resource entity, whether or not it names its OpenChoreo Resource. */
export function isResourceEntity(entity: Entity): boolean {
  return entity.kind.toLocaleLowerCase('en-US') === 'resource';
}

/** The OpenChoreo Resource a Resource entity's observability views cover. */
export function entityResourceName(entity: Entity): string | undefined {
  if (!isResourceEntity(entity)) return undefined;
  return entity.metadata.annotations?.[CHOREO_ANNOTATIONS.RESOURCE];
}

/** The OpenChoreo Agent an Agent entity's observability views cover. */
export function entityAgentName(entity: Entity): string | undefined {
  if (entity.kind.toLocaleLowerCase('en-US') !== 'agent') return undefined;
  return entity.metadata.annotations?.[CHOREO_ANNOTATIONS.AGENT];
}

/** How an observability view names the kind of entity it shows. */
export function entityKindNoun(
  entity: Entity,
): 'component' | 'resource' | 'agent' {
  if (entityResourceName(entity)) return 'resource';
  if (entityAgentName(entity)) return 'agent';
  return 'component';
}

/** The OpenChoreo object that a log or event entry belongs to. */
export interface EntryOwner {
  /** The kind, as the details of the entry label it. */
  kind: 'Component' | 'Resource' | 'Agent';
  name?: string;
  uid?: string;
}

/**
 * The Resource, agent or component that a log or event entry belongs to, read
 * from the metadata of the entry. A component entry without a name falls back
 * to `componentName`, the component of the page.
 */
export function entryOwner(
  metadata:
    | {
        componentName?: string;
        componentUid?: string;
        resourceName?: string;
        resourceUid?: string;
        agentName?: string;
        agentUid?: string;
      }
    | undefined,
  componentName?: string,
): EntryOwner {
  if (metadata?.resourceName) {
    return {
      kind: 'Resource',
      name: metadata.resourceName,
      uid: metadata.resourceUid,
    };
  }
  if (metadata?.agentName) {
    return { kind: 'Agent', name: metadata.agentName, uid: metadata.agentUid };
  }
  return {
    kind: 'Component',
    name: metadata?.componentName ?? componentName,
    uid: metadata?.componentUid,
  };
}
