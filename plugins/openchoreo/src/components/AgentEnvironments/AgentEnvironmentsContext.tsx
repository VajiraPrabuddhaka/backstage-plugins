import { createContext, useContext, type ReactNode } from 'react';
import type { AgentReleaseResource } from '@openchoreo/backstage-plugin-common';
import type { AgentDeployEnvironment } from '../../api/OpenChoreoClientApi';
import type { AgentReleaseDriftInfo } from './agentEnvironmentUtils';

/**
 * How a release comes to run in an environment, which words the outcome:
 * the first deploy, a promotion from the previous environment, or a move to
 * an earlier (rollback) or later (forward) release of an environment.
 */
export type AgentDeployVerb = 'deploy' | 'promote' | 'rollback' | 'forward';

export type AgentActionKind = 'deploy' | 'undeploy';

/** What the releases dialog opens on. */
export interface OpenReleasesOptions {
  /** The release to highlight. */
  release?: string;
  /** Opens a comparison of `release` with this release. */
  compareWith?: string;
  /**
   * The environment to pick a release for. The dialog then offers to run the
   * highlighted release there.
   */
  target?: AgentDeployEnvironment;
}

export interface AgentEnvironmentsContextValue {
  /** Environments in pipeline order, so the first is where releases enter. */
  environments: AgentDeployEnvironment[];
  /**
   * Whether the Agent controller deploys each new release to the first
   * environment, and keeps it on the latest release there.
   */
  autoDeploy: boolean;
  /** The agent's releases, newest first. */
  releases: AgentReleaseResource[];
  releasesLoading: boolean;
  refetch: () => void | Promise<void>;
  /** The action in flight, keyed by the target environment's K8s name. */
  pendingAction: { env: string; kind: AgentActionKind } | null;
  /** Pipeline drift per environment display name. */
  driftByEnv: Map<string, AgentReleaseDriftInfo>;
  /**
   * Runs `releaseName` in `environment` (a K8s environment name). Resolves
   * true when it succeeded; a failure is reported to the user already.
   */
  onDeploy: (
    environment: string,
    releaseName: string,
    verb: AgentDeployVerb,
  ) => Promise<boolean>;
  onUndeployRequest: (environment: string) => void;
  onOpenReleases: (options?: OpenReleasesOptions) => void;
  /**
   * Opens the runtime of the agent in an environment: the resource tree,
   * events and pod logs of its binding.
   */
  onOpenRuntime: (env: AgentDeployEnvironment) => void;
  /**
   * Opens the overrides of the agent in an environment: the AgentType's and
   * each trait's environment configs, and the workload's env vars and files.
   */
  onOpenOverrides: (env: AgentDeployEnvironment) => void;
  /** Opens the Playground, to chat with the agent in an environment. */
  onOpenPlayground: (env: AgentDeployEnvironment) => void;
}

const AgentEnvironmentsContext =
  createContext<AgentEnvironmentsContextValue | null>(null);

export const AgentEnvironmentsProvider = ({
  value,
  children,
}: {
  value: AgentEnvironmentsContextValue;
  children: ReactNode;
}) => (
  <AgentEnvironmentsContext.Provider value={value}>
    {children}
  </AgentEnvironmentsContext.Provider>
);

/**
 * Why an environment cannot be moved to another release by hand: with auto
 * deploy on, the Agent controller puts the first environment back on the
 * latest release. Empty when it can be.
 */
export function autoDeployLock(
  ctx: Pick<AgentEnvironmentsContextValue, 'autoDeploy' | 'environments'>,
  env: AgentDeployEnvironment,
): string {
  if (!ctx.autoDeploy || ctx.environments[0]?.name !== env.name) return '';
  return `Auto deploy keeps ${env.name} on the latest release. Turn it off in Set up to deploy another release here.`;
}

export function useAgentEnvironmentsContext(): AgentEnvironmentsContextValue {
  const ctx = useContext(AgentEnvironmentsContext);
  if (!ctx) {
    throw new Error(
      'useAgentEnvironmentsContext must be called inside <AgentEnvironmentsProvider>',
    );
  }
  return ctx;
}
