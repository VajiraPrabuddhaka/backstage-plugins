import type { ReactNode } from 'react';
import type { JSONSchema7 } from 'json-schema';
import type {
  EndpointFollowResult,
  ModelsWorkload,
} from '@openchoreo/backstage-plugin-common';
import type { ComponentTrait } from '../../api/OpenChoreoClientApi';
import type { PendingAction } from './types';

/** The overrides of a binding in one environment, as the overrides page edits them. */
export interface OverrideValues {
  /** Values for the environmentConfigs schema of the ComponentType or AgentType. */
  typeEnvironmentConfigs: Record<string, unknown>;
  /** Values for the environmentConfigs schema of each trait, keyed by instance name. */
  traitEnvironmentConfigs: Record<string, Record<string, unknown>>;
  /** The env vars and files that override those of the release's workload. */
  workloadOverrides: any;
}

/** What the overrides page loads for an environment and the release it configures. */
export interface OverridesSnapshot {
  /** Schema of the type's environmentConfigs; absent when it declares none. */
  typeSchema?: JSONSchema7;
  /** Schema of each trait instance's environmentConfigs, keyed by instance name. */
  traitSchemas?: Record<string, JSONSchema7>;
  /**
   * The overrides of the binding in the environment: null when there is no
   * binding there yet, undefined when the bindings could not be read.
   */
  binding: Partial<OverrideValues> | null | undefined;
  /** The workload the release froze; null when it could not be read. */
  baseWorkload: ModelsWorkload | null;
}

/**
 * A save refused because the binding's overrides changed since the page
 * loaded them. Retrying then loads them again, rather than sending the same
 * stale change once more.
 */
export class StaleOverridesError extends Error {
  name = 'StaleOverridesError';
}

/** Props of the comparison of a pending action's release with the environment's. */
export interface ReleaseDiffProps {
  open: boolean;
  onClose: () => void;
  /** Where the release comes from: the source environment of a promotion. */
  upstreamEnvName: string;
  upstreamReleaseName?: string;
  environmentName: string;
  releaseName?: string;
}

/**
 * What the overrides page needs from the kind whose binding it configures: a
 * Component's ReleaseBinding or an Agent's AgentReleaseBinding. Both set the
 * same three overrides, against schemas their release froze.
 */
export interface OverridesAdapter {
  /** The kind, as labels name it: Component or Agent. */
  kindLabel: string;
  /** Loads the schemas, the overrides in an environment and the release's workload. */
  load(
    environmentName: string,
    releaseName: string,
  ): Promise<OverridesSnapshot>;
  /** Loads the trait instances, for the type and parameters each trait tab shows. */
  loadTraits(): Promise<ComponentTrait[]>;
  /** Saves the overrides of the binding in an environment. */
  saveOverrides(environmentName: string, values: OverrideValues): Promise<void>;
  /**
   * Deploys or promotes the pending action's release to an environment,
   * with the overrides when given. Resolves with how the kind's Endpoints
   * followed, when they do.
   */
  runPendingAction(
    environmentName: string,
    action: PendingAction,
    values?: OverrideValues,
  ): Promise<{ endpoints?: EndpointFollowResult } | undefined>;
  /** Whether the user may run a pending action in the environment. */
  pendingActionPermission: { allowed: boolean; loading: boolean };
  /** Whether the user may save overrides there. The page does not check when absent. */
  savePermission?: {
    allowed: boolean;
    loading: boolean;
    deniedTooltip: string;
  };
  /** Renders the comparison of a pending action's release with the environment's. */
  renderReleaseDiff?: (props: ReleaseDiffProps) => ReactNode;
}
