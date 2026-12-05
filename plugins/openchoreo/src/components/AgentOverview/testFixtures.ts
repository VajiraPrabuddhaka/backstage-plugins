import type {
  AgentReleaseBindingResource,
  AgentReleaseResource,
  AgentResource,
} from '@openchoreo/backstage-plugin-common';

/** An Agent shaped like the support-desk sample's support-triage. */
export function agentFixture(
  spec: Partial<NonNullable<AgentResource['spec']>> = {},
  status?: AgentResource['status'],
): AgentResource {
  return {
    apiVersion: 'openchoreo.dev/v1alpha1',
    kind: 'Agent',
    metadata: { name: 'support-triage', namespace: 'default' },
    spec: {
      owner: { projectName: 'support-desk' },
      agentType: { kind: 'AgentType', name: 'support-desk-agent' },
      autoDeploy: true,
      systemPrompt: { valueFrom: { workloadFile: 'prompt.md' } },
      workflow: {
        kind: 'ClusterWorkflow',
        name: 'dockerfile-builder',
        parameters: {
          repository: {
            url: 'https://github.com/acme/support-desk',
            revision: { branch: 'main' },
            appPath: '/agents/support-triage',
          },
        },
      },
      workspace: {
        volumes: [
          {
            name: 'triage-rubric',
            type: 'skill',
            parameters: { image: 'registry/skills/triage-rubric:v1' },
          },
        ],
      },
      ...spec,
    },
    status: status ?? {
      conditions: [
        {
          type: 'Ready',
          status: 'True',
          reason: 'AgentReleaseReady',
          message: 'ready',
          lastTransitionTime: '2026-12-05T07:21:43Z',
        },
      ],
      latestRelease: { name: 'support-triage-bcff8f7d8' },
    },
  } as AgentResource;
}

/** The release support-triage runs in development. */
export function releaseFixture(
  agent: Partial<
    NonNullable<NonNullable<AgentReleaseResource['spec']>['agent']>
  > = {},
  name = 'support-triage-bcff8f7d8',
): AgentReleaseResource {
  return {
    metadata: { name, namespace: 'default' },
    spec: {
      owner: { projectName: 'support-desk', agentName: 'support-triage' },
      agentType: {
        kind: 'AgentType',
        name: 'support-desk-agent',
        spec: { workloadType: 'deployment', resources: [] },
      },
      workload: {
        container: { image: 'registry/support-triage:v1-b3b828d3' },
      },
      agent: {
        systemPrompt: 'You are the support triage agent.\nBe brief.',
        models: {
          resources: [
            {
              ref: 'openrouter',
              resourceType: 'llm-model',
              envBindings: {
                apiKey: 'OPENROUTER_API_KEY',
                model: 'OPENROUTER_MODEL',
              },
            },
          ],
        },
        tools: {
          mcp: [
            {
              component: {
                project: 'support-desk',
                name: 'gitea-mcp',
                endpoint: 'mcp',
              },
              envBindings: { address: 'GITEA_MCP_URL' },
              tools: [
                'list_issues',
                'issue_read',
                'issue_write',
                'search_issues',
                'label_read',
              ],
            },
          ],
          a2a: [
            {
              agent: {
                project: 'support-desk',
                name: 'billing-agent',
                endpoint: 'a2a',
              },
              envBindings: { address: 'BILLING_AGENT_URL' },
            },
          ],
        },
        ...agent,
      },
    },
  } as AgentReleaseResource;
}

/** The development binding of support-triage, with every target resolved. */
export function bindingFixture(
  status: Partial<NonNullable<AgentReleaseBindingResource['status']>> = {},
  environment = 'development',
): AgentReleaseBindingResource {
  return {
    metadata: { name: `support-triage-${environment}`, namespace: 'default' },
    spec: {
      owner: { projectName: 'support-desk', agentName: 'support-triage' },
      environment,
      releaseName: 'support-triage-bcff8f7d8',
      state: 'Active',
    },
    status: {
      conditions: [
        {
          type: 'Ready',
          status: 'True',
          reason: 'Ready',
          message: 'AgentReleaseBinding is ready',
          lastTransitionTime: '2026-12-05T07:32:12Z',
        },
      ],
      resolvedConnections: [
        {
          namespace: 'default',
          project: 'support-desk',
          component: 'gitea-mcp',
          endpoint: 'mcp',
          visibility: 'project',
          url: {
            scheme: 'http',
            host: 'gitea-mcp.dp-dev.svc.cluster.local',
            port: 8080,
            path: '/mcp',
          },
        },
        {
          namespace: 'default',
          project: 'support-desk',
          agent: 'billing-agent',
          endpoint: 'a2a',
          visibility: 'project',
          url: {
            scheme: 'http',
            host: 'billing-agent.dp-dev.svc.cluster.local',
            port: 8002,
          },
        },
      ],
      resourceDependencyTargets: [
        {
          namespace: 'default',
          project: 'support-desk',
          resourceName: 'openrouter',
          environment,
        },
      ],
      ...status,
    },
  } as AgentReleaseBindingResource;
}
