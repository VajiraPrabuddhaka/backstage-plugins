import { fireEvent, render, screen, within } from '@testing-library/react';
import { EntityProvider } from '@backstage/plugin-catalog-react';
import type { Entity } from '@backstage/catalog-model';
import { AgentSummaryCard } from './AgentSummaryCard';
import { AgentWiringCard } from './AgentWiringCard';
import { AgentSystemPromptCard } from './AgentSystemPromptCard';
import { AgentWorkspaceCard } from './AgentWorkspaceCard';
import { agentFixture, bindingFixture, releaseFixture } from './testFixtures';
import type { AgentEnvironment } from './agentOverviewUtils';
import { AgentTypeOverviewCard } from '../AgentTypeOverview';

jest.mock('@backstage/plugin-catalog-react', () => ({
  ...jest.requireActual('@backstage/plugin-catalog-react'),
  EntityRefLink: ({ entityRef }: any) => (
    <span>{`${entityRef.kind}:${entityRef.namespace}/${entityRef.name}`}</span>
  ),
}));

jest.mock('@backstage/core-components', () => ({
  Link: ({ children, to }: any) => <a href={to}>{children}</a>,
}));

jest.mock('@openchoreo/backstage-design-system', () => ({
  Card: ({ children }: any) => <div data-testid="card">{children}</div>,
  Skeleton: () => <div data-testid="skeleton" />,
  StatusBadge: ({ label, status }: any) => (
    <span data-testid="status">{label ?? status}</span>
  ),
}));

jest.mock('../Environments/OverviewCard/styles', () => ({
  useOverviewCardStyles: () => ({}),
}));

jest.mock('../DataplaneOverview/styles', () => ({
  useDataplaneOverviewStyles: () => ({}),
}));

const mockUseAgent = jest.fn();
const mockUseAgentEnvironments = jest.fn();
jest.mock('./useAgentOverviewData', () => ({
  useAgent: () => mockUseAgent(),
  useAgentEnvironments: () => mockUseAgentEnvironments(),
}));

const entity: Entity = {
  apiVersion: 'backstage.io/v1alpha1',
  kind: 'Agent',
  metadata: {
    name: 'support-triage',
    namespace: 'default',
    annotations: {
      'openchoreo.io/namespace': 'default',
      'openchoreo.io/project': 'support-desk',
      'openchoreo.io/agent': 'support-triage',
      'openchoreo.io/agent-type': 'support-desk-agent',
      'openchoreo.io/agent-type-kind': 'AgentType',
    },
  },
  spec: { type: 'support-desk-agent' },
};

function environment(
  overrides: Partial<AgentEnvironment> = {},
): AgentEnvironment {
  return {
    name: 'development',
    displayName: 'Development',
    binding: bindingFixture(),
    release: releaseFixture(),
    ...overrides,
  };
}

function withAgent(agent = agentFixture()) {
  mockUseAgent.mockReturnValue({ data: agent, loading: false, error: null });
}

function withEnvironments(environments: AgentEnvironment[]) {
  mockUseAgentEnvironments.mockReturnValue({
    environments,
    loading: false,
    releasesLoading: false,
    error: null,
    refetch: jest.fn(),
  });
}

function renderCard(card: JSX.Element) {
  return render(<EntityProvider entity={entity}>{card}</EntityProvider>);
}

beforeEach(() => {
  jest.clearAllMocks();
  withAgent();
  withEnvironments([environment()]);
});

describe('AgentSummaryCard', () => {
  it('shows the type, project, readiness and build of the agent', () => {
    renderCard(<AgentSummaryCard />);

    expect(
      screen.getByText('agenttype:default/support-desk-agent'),
    ).toBeInTheDocument();
    expect(screen.getByText('system:default/support-desk')).toBeInTheDocument();
    expect(screen.getByTestId('status')).toHaveTextContent('Ready');
    expect(screen.getByText('On')).toBeInTheDocument();
    expect(
      screen.getByRole('link', {
        name: /github\.com\/\s?acme\/\s?support-desk/,
      }),
    ).toHaveAttribute(
      'href',
      'https://github.com/acme/support-desk/tree/main/agents/support-triage',
    );
    expect(
      screen.getByText('Built with ClusterWorkflow dockerfile-builder'),
    ).toBeInTheDocument();
    expect(screen.getByText('support-triage-bcff8f7d8')).toBeInTheDocument();
    expect(screen.getByText('Workload file prompt.md')).toBeInTheDocument();
  });

  it('explains why an agent is not ready', () => {
    withAgent(
      agentFixture(
        { workflow: undefined },
        {
          conditions: [
            {
              type: 'Ready',
              status: 'False',
              reason: 'ReleasePending',
              message: 'Waiting for the first build',
              lastTransitionTime: '2026-12-05T07:21:43Z',
            },
          ],
        },
      ),
    );
    renderCard(<AgentSummaryCard />);

    expect(screen.getByTestId('status')).toHaveTextContent(
      'Not ready: ReleasePending',
    );
    expect(screen.getByText('Waiting for the first build')).toBeInTheDocument();
    expect(screen.getByText('Not built by OpenChoreo')).toBeInTheDocument();
    expect(screen.getByText('None yet')).toBeInTheDocument();
  });
});

describe('AgentWiringCard', () => {
  it('shows what the agent is wired to in its environment', () => {
    renderCard(<AgentWiringCard />);

    expect(
      screen.getByRole('tab', { name: 'Development' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/\(latest\)/)).toBeInTheDocument();
    expect(
      screen.getByText('registry/support-triage:v1-b3b828d3'),
    ).toBeInTheDocument();

    expect(screen.getByText('Models (1)')).toBeInTheDocument();
    expect(screen.getByText('resource:default/openrouter')).toBeInTheDocument();
    expect(screen.getByText('llm-model')).toBeInTheDocument();

    expect(screen.getByText('Outputs bound')).toBeInTheDocument();
    expect(
      screen.getByText('as OPENROUTER_API_KEY, OPENROUTER_MODEL'),
    ).toBeInTheDocument();

    expect(screen.getByText('MCP servers (1)')).toBeInTheDocument();
    expect(screen.getByText('component:default/gitea-mcp')).toBeInTheDocument();
    const tools = screen.getByLabelText('Allowed tools');
    expect(within(tools).queryAllByRole('button')).toHaveLength(0);
    expect(within(tools).getByText('issue_write')).toBeInTheDocument();
    expect(within(tools).getAllByText(/_/)).toHaveLength(5);
    expect(screen.getByText('5 allowed tools')).toBeInTheDocument();
    expect(
      screen.getByText('http://gitea-mcp.dp-dev.svc.cluster.local:8080/mcp'),
    ).toBeInTheDocument();
    expect(screen.getByText('as GITEA_MCP_URL')).toBeInTheDocument();

    expect(screen.getByText('A2A peers (1)')).toBeInTheDocument();
    expect(screen.getByText('agent:default/billing-agent')).toBeInTheDocument();
    expect(
      screen.getByText('http://billing-agent.dp-dev.svc.cluster.local:8002'),
    ).toBeInTheDocument();
  });

  it('links to the Deploy tab', () => {
    renderCard(<AgentWiringCard />);

    expect(screen.getByRole('link', { name: 'Go to Deploy' })).toHaveAttribute(
      'href',
      'environments',
    );
  });

  it('shows the reason a peer is pending', () => {
    withEnvironments([
      environment({
        binding: bindingFixture({
          resolvedConnections: [],
          pendingConnections: [
            {
              namespace: 'default',
              project: 'support-desk',
              agent: 'billing-agent',
              endpoint: 'a2a',
              reason: 'billing-agent is not deployed in development',
            },
          ],
        }),
      }),
    ]);
    renderCard(<AgentWiringCard />);

    expect(
      screen.getByText('billing-agent is not deployed in development'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Pending')).toBeInTheDocument();
  });

  it('switches between environments', () => {
    withEnvironments([
      environment(),
      environment({
        name: 'staging',
        displayName: 'Staging',
        binding: bindingFixture({}, 'staging'),
        release: releaseFixture({ tools: {} }, 'support-triage-older'),
      }),
    ]);
    renderCard(<AgentWiringCard />);

    fireEvent.click(screen.getByRole('tab', { name: 'Staging' }));

    expect(screen.getByText('MCP servers (0)')).toBeInTheDocument();
    expect(screen.getByText('No MCP servers.')).toBeInTheDocument();
  });

  it('says when the agent is not deployed', () => {
    withEnvironments([]);
    renderCard(<AgentWiringCard />);

    expect(
      screen.getByText('Not deployed to any environment'),
    ).toBeInTheDocument();
  });
});

describe('AgentSystemPromptCard', () => {
  it('shows the prompt of the release in the first environment', () => {
    renderCard(<AgentSystemPromptCard />);

    expect(
      screen.getByText(
        'Release support-triage-bcff8f7d8, running in Development',
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('System prompt')).toHaveTextContent(
      'You are the support triage agent. Be brief.',
    );
    expect(screen.queryByText(/Show all/)).not.toBeInTheDocument();
  });

  it('copies the prompt', () => {
    const writeText = jest.fn();
    Object.assign(navigator, { clipboard: { writeText } });
    renderCard(<AgentSystemPromptCard />);

    fireEvent.click(screen.getByRole('button', { name: 'Copy system prompt' }));

    expect(writeText).toHaveBeenCalledWith(
      'You are the support triage agent.\nBe brief.',
    );
  });

  it('collapses a long prompt until it is expanded', () => {
    const prompt = Array.from({ length: 20 }, (_, i) => `Line ${i + 1}`).join(
      '\n',
    );
    withEnvironments([
      environment({ release: releaseFixture({ systemPrompt: prompt }) }),
    ]);
    renderCard(<AgentSystemPromptCard />);

    const toggle = screen.getByRole('button', { name: 'Show all 20 lines' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  it("says where an undeployed agent's prompt will come from", () => {
    withEnvironments([]);
    renderCard(<AgentSystemPromptCard />);

    expect(
      screen.getByText(
        'Read from the workload file prompt.md when a release is cut. The agent is not deployed yet.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('System prompt')).not.toBeInTheDocument();
  });
});

describe('AgentWorkspaceCard', () => {
  it('lists each volume with its type and parameters', () => {
    renderCard(<AgentWorkspaceCard />);

    expect(screen.getByText('triage-rubric')).toBeInTheDocument();
    expect(screen.getByText('skill')).toBeInTheDocument();
    expect(screen.getByText('Image')).toBeInTheDocument();
    expect(
      screen.getByText('registry/skills/triage-rubric:v1'),
    ).toBeInTheDocument();
    expect(screen.getByText('1 volume')).toBeInTheDocument();
  });

  it('says when the agent has no workspace', () => {
    withAgent(agentFixture({ workspace: undefined }));
    renderCard(<AgentWorkspaceCard />);

    expect(screen.getByText('No workspace volumes')).toBeInTheDocument();
  });
});

describe('AgentTypeOverviewCard', () => {
  it('shows the workload type, what the type renders and its agents', () => {
    const agentType: Entity = {
      apiVersion: 'backstage.io/v1alpha1',
      kind: 'AgentType',
      metadata: {
        name: 'support-desk-agent',
        namespace: 'default',
        annotations: { 'openchoreo.io/created-at': '2026-12-05T06:58:16Z' },
      },
      spec: {
        workloadType: 'deployment',
        resources: ['deployment', 'service'],
      },
      relations: [
        { type: 'hasInstance', targetRef: 'agent:default/support-triage' },
        { type: 'hasInstance', targetRef: 'agent:default/billing-agent' },
        { type: 'partOf', targetRef: 'domain:default/default' },
      ],
    };
    render(
      <EntityProvider entity={agentType}>
        <AgentTypeOverviewCard />
      </EntityProvider>,
    );

    expect(screen.getAllByText('deployment')).toHaveLength(2);
    expect(screen.getByText('Renders (2)')).toBeInTheDocument();
    expect(screen.getByText('Agents (2)')).toBeInTheDocument();
    expect(
      screen.getByText('agent:default/support-triage'),
    ).toBeInTheDocument();
    expect(screen.getByText('agent:default/billing-agent')).toBeInTheDocument();
  });
});
