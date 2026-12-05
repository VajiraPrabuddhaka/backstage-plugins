import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { EntityProvider } from '@backstage/plugin-catalog-react';
import type { Entity } from '@backstage/catalog-model';
import { createQueryWrapper } from '@openchoreo/test-utils';
import {
  openChoreoClientApiRef,
  type AgentDeployEnvironment,
} from '../../api/OpenChoreoClientApi';
import { bindingFixture } from '../AgentOverview/testFixtures';
import {
  BILLING_CARD_V1,
  BILLING_SERVICE,
  CARD_V03,
  responseError,
} from '../AgentA2A/testFixtures';
import { AgentConnect } from './AgentConnect';

jest.mock('@backstage/core-components', () => ({
  EmptyState: ({ title, description }: any) => (
    <div data-testid="empty-state">
      <span>{title}</span>
      <span>{description}</span>
    </div>
  ),
  Link: ({ to, children }: any) => <a href={to}>{children}</a>,
}));

jest.mock('@backstage/plugin-catalog-react', () => ({
  ...jest.requireActual('@backstage/plugin-catalog-react'),
  EntityRefLink: ({ entityRef }: any) => (
    <span>{`${entityRef.kind}:${
      entityRef.metadata?.name ?? entityRef.name
    }`}</span>
  ),
}));

jest.mock('@openchoreo/backstage-design-system', () => ({
  Card: ({ children }: any) => <div>{children}</div>,
  Skeleton: () => <div data-testid="skeleton" />,
  PageLoader: () => <div data-testid="page-loader" />,
  StatusBadge: ({ status }: any) => <span data-testid="status">{status}</span>,
  YamlViewer: ({ value }: any) => <pre data-testid="yaml">{value}</pre>,
  JsonViewer: ({ value }: any) => (
    <pre data-testid="json">{JSON.stringify(value, null, 2)}</pre>
  ),
}));

const mockInvoke = { canInvoke: true, loading: false, deniedTooltip: '' };
const mockEndpoints: { entities: Entity[]; loading: boolean; error: null } = {
  entities: [],
  loading: false,
  error: null,
};

jest.mock('@openchoreo/backstage-plugin-react', () => ({
  ...jest.requireActual('@openchoreo/backstage-plugin-react'),
  ForbiddenState: ({ message }: any) => (
    <div data-testid="forbidden">{message}</div>
  ),
  useAgentInvokePermission: () => mockInvoke,
  useRelatedEntitiesQuery: () => mockEndpoints,
}));

const ENTITY: Entity = {
  apiVersion: 'backstage.io/v1alpha1',
  kind: 'Agent',
  metadata: {
    name: 'billing-agent',
    namespace: 'default',
    annotations: {
      'openchoreo.io/namespace': 'default',
      'openchoreo.io/project': 'support-desk',
      'openchoreo.io/agent': 'billing-agent',
    },
  },
  spec: { type: 'support-desk-agent' },
};

const ENDPOINT_ENTITY: Entity = {
  apiVersion: 'backstage.io/v1alpha1',
  kind: 'Endpoint',
  metadata: {
    name: 'billing-agent-a2a',
    namespace: 'default',
    annotations: {
      'openchoreo.io/namespace': 'default',
      'openchoreo.io/project': 'support-desk',
      'openchoreo.io/endpoint': 'billing-agent-a2a',
    },
  },
  spec: { type: 'a2a-http', visibility: ['project'] },
};

const A2A_ENDPOINT = {
  name: 'a2a',
  type: 'A2A',
  serviceURL: {
    scheme: 'http',
    host: 'billing-agent.dp-default-support-desk-development-d9be60f2.svc.cluster.local',
    port: 8002,
  },
};

function devEnv(endpoints: unknown[] = [A2A_ENDPOINT]): AgentDeployEnvironment {
  return {
    name: 'Development',
    resourceName: 'development',
    bindingName: 'billing-agent-development',
    releaseName: 'billing-agent-78bdb46547',
    status: 'Ready',
    binding: bindingFixture({ endpoints: endpoints as any }),
  };
}

const stagingEnv: AgentDeployEnvironment = {
  name: 'Staging',
  resourceName: 'staging',
};

function mockClient(
  envs: AgentDeployEnvironment[],
  card: unknown = BILLING_CARD_V1,
) {
  return {
    fetchAgentEnvironmentInfo: jest.fn().mockResolvedValue(envs),
    fetchAgentReleases: jest.fn().mockResolvedValue([]),
    fetchAgentCard: jest.fn().mockResolvedValue(card),
    fetchEndpointEnvironmentInfo: jest.fn().mockResolvedValue([
      {
        name: 'Development',
        resourceName: 'development',
        bindingName: 'billing-agent-a2a-development',
        urls: {
          project: {
            scheme: 'http',
            host: 'billing-agent.dp-default-support-desk-development-d9be60f2.svc.cluster.local',
            port: 8002,
            security: { scheme: 'none' },
          },
        },
      },
      { name: 'Staging', resourceName: 'staging' },
    ]),
  };
}

function LocationProbe() {
  const location = useLocation();
  return (
    <div data-testid="location">{`${location.pathname}${location.search}`}</div>
  );
}

function renderConnect(client: ReturnType<typeof mockClient>, path = '/') {
  const Wrapper = createQueryWrapper([[openChoreoClientApiRef, client]]);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Wrapper>
        <EntityProvider entity={ENTITY}>
          <AgentConnect />
          <LocationProbe />
        </EntityProvider>
      </Wrapper>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mockInvoke.canInvoke = true;
  mockInvoke.loading = false;
  mockInvoke.deniedTooltip = '';
  mockEndpoints.entities = [ENDPOINT_ENTITY];
});

describe('AgentConnect', () => {
  it('shows how to reach the agent in the lowest environment it runs in', async () => {
    const client = mockClient([devEnv(), stagingEnv]);
    renderConnect(client);

    expect(
      await screen.findByRole('heading', { name: 'billing_agent' }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual([
      'Development',
      'Staging',
    ]);
    expect(screen.getByRole('tab', { name: /Development/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    // The A2A URL, who can reach it, and the agent card URL.
    expect(screen.getAllByText(BILLING_SERVICE).length).toBeGreaterThan(0);
    expect(
      screen.getByText(
        /Only workloads of the support-desk project in Development/,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(`${BILLING_SERVICE}/.well-known/agent-card.json`),
    ).toBeInTheDocument();
    expect(client.fetchAgentCard).toHaveBeenCalledWith(
      ENTITY,
      'billing-agent-development',
    );

    // The Endpoint that routes to the agent, with its URL here.
    expect(screen.getByText('Endpoint:billing-agent-a2a')).toBeInTheDocument();
    expect(
      await screen.findByText(
        'Project: reachable from the same project in this environment. No authentication.',
      ),
    ).toBeInTheDocument();

    // curl with the method and path of the card's A2A version.
    const curl = screen.getByLabelText('curl command').textContent ?? '';
    expect(curl).toContain(`curl -s '${BILLING_SERVICE}/a2a'`);
    expect(curl).toContain(`-H 'A2A-Version: 1.0'`);
    expect(curl).toContain('"method": "SendMessage"');
    expect(
      screen.getByText(
        /Sends a message with SendMessage \(A2A 1\.0, as the agent card says\)/,
      ),
    ).toBeInTheDocument();

    // The card, and the entry another agent adds to call this one.
    expect(screen.getByText('Version 1.0.0')).toBeInTheDocument();
    expect(screen.getByText('Skills (1)')).toBeInTheDocument();
    expect(screen.getByTestId('yaml').textContent).toContain(
      'address: BILLING_AGENT_URL',
    );
    expect(
      screen.getByRole('button', { name: /Open in Playground/ }),
    ).toHaveAttribute(
      'href',
      '/catalog/default/agent/billing-agent/playground?env=development',
    );
  });

  it('shows the card as JSON', async () => {
    renderConnect(mockClient([devEnv()]));

    fireEvent.click(await screen.findByRole('button', { name: 'JSON' }));

    expect(screen.getByTestId('json').textContent).toContain(
      '"supportedInterfaces"',
    );
    expect(
      screen.getByRole('button', { name: 'Copy agent card JSON' }),
    ).toBeInTheDocument();
  });

  it('says where the agent is not deployed, and links to the Deploy tab', async () => {
    const client = mockClient([devEnv(), stagingEnv]);
    renderConnect(client);

    fireEvent.click(await screen.findByRole('tab', { name: /Staging/ }));

    expect(screen.getByText('Not deployed to Staging')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Go to Deploy' }),
    ).toHaveAttribute(
      'href',
      '/catalog/default/agent/billing-agent/environments',
    );
    expect(screen.getByTestId('location')).toHaveTextContent('?env=staging');
  });

  it('says when a binding has no A2A endpoint yet', async () => {
    const client = mockClient([devEnv([])]);
    client.fetchAgentReleases.mockResolvedValue([
      {
        metadata: { name: 'billing-agent-78bdb46547' },
        spec: { workload: { endpoints: { a2a: { port: 8002, type: 'A2A' } } } },
      },
    ]);
    renderConnect(client);

    expect(
      await screen.findByText('No A2A endpoint in Development yet'),
    ).toBeInTheDocument();
    expect(client.fetchAgentCard).not.toHaveBeenCalled();
    // The entry still names the endpoint, from the release.
    expect(screen.getByTestId('yaml').textContent).toContain('endpoint: a2a');
  });

  it('says when the agent has no A2A endpoint at all', async () => {
    renderConnect(mockClient([devEnv([]), stagingEnv]));

    expect(
      await screen.findByText('This agent has no A2A endpoint'),
    ).toBeInTheDocument();
  });

  it.each([
    [403, 'No permission to invoke the agent'],
    [404, 'No A2A endpoint in Development'],
    [502, 'The agent is unreachable'],
  ])('explains a %s on the agent card', async (status, title) => {
    const client = mockClient([devEnv()]);
    client.fetchAgentCard.mockRejectedValue(
      await responseError(status, 'from the API'),
    );
    renderConnect(client);

    expect(await screen.findByText(title)).toBeInTheDocument();
    // Without the card, the curl example keeps to the A2A URL and 1.0.
    expect(screen.getByLabelText('curl command').textContent).toContain(
      `curl -s '${BILLING_SERVICE}'`,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(client.fetchAgentCard).toHaveBeenCalledTimes(2));
  });

  it('does not read the card without agent:invoke', async () => {
    mockInvoke.canInvoke = false;
    mockInvoke.deniedTooltip =
      'You do not have permission to invoke this agent in development';
    const client = mockClient([devEnv()]);
    renderConnect(client);

    expect(
      await screen.findByText('No permission to invoke the agent'),
    ).toBeInTheDocument();
    expect(client.fetchAgentCard).not.toHaveBeenCalled();
    expect(
      screen.getByRole('button', { name: /Open in Playground/ }),
    ).toHaveAttribute('aria-disabled', 'true');
  });

  it('shows the curl example of an A2A 0.3 agent', async () => {
    renderConnect(mockClient([devEnv()], CARD_V03));

    expect(
      await screen.findByRole('heading', { name: 'travel_agent' }),
    ).toBeInTheDocument();
    const curl = screen.getByLabelText('curl command').textContent ?? '';
    expect(curl).toContain('"method": "message/send"');
    expect(curl).not.toContain('A2A-Version');
  });

  it('shows a forbidden state when the environments cannot be read', async () => {
    const client = mockClient([]);
    client.fetchAgentEnvironmentInfo.mockRejectedValue(
      await responseError(403, 'forbidden'),
    );
    renderConnect(client);

    expect(await screen.findByTestId('forbidden')).toHaveTextContent(
      'You do not have permission to view the environments of this agent.',
    );
  });
});
