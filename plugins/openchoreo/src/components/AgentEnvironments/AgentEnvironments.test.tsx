import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { EntityProvider } from '@backstage/plugin-catalog-react';
import type { Entity } from '@backstage/catalog-model';
import { ResponseError } from '@backstage/errors';
import { createQueryWrapper } from '@openchoreo/test-utils';
import type { AgentReleaseResource } from '@openchoreo/backstage-plugin-common';
import {
  openChoreoClientApiRef,
  type AgentDeployEnvironment,
} from '../../api/OpenChoreoClientApi';
import {
  agentFixture,
  bindingFixture,
  releaseFixture,
} from '../AgentOverview/testFixtures';
import { AgentEnvironmentsList } from './AgentEnvironmentsList';

jest.mock('@backstage/core-components', () => ({
  EmptyState: ({ title, description }: any) => (
    <div data-testid="error-state">
      <span>{title}</span>
      <span>{typeof description === 'string' ? description : ''}</span>
    </div>
  ),
}));

jest.mock('@backstage/plugin-catalog-react', () => ({
  ...jest.requireActual('@backstage/plugin-catalog-react'),
  EntityRefLink: ({ entityRef }: any) => (
    <span>{`${entityRef.kind}:${entityRef.namespace}/${entityRef.name}`}</span>
  ),
}));

jest.mock('@openchoreo/backstage-design-system', () => ({
  YamlViewer: () => <div data-testid="yaml-viewer" />,
  StatusBadge: ({ status }: any) => (
    <span data-testid="status-badge">{status}</span>
  ),
  PageLoader: () => <div data-testid="page-loader" />,
  useChoreoTokens: () => ({ graph: { canvasDotPattern: '' } }),
}));

const mockPermissions = {
  promote: { canPromote: true, loading: false, deniedTooltip: '' },
  update: { canUpdate: true, loading: false, deniedTooltip: '' },
  remove: { canDelete: true, loading: false, deniedTooltip: '' },
  invoke: { canInvoke: true, loading: false, deniedTooltip: '' },
  agent: {
    canUpdate: true,
    canDelete: true,
    loading: false,
    updateDeniedTooltip: '',
    deleteDeniedTooltip: '',
  },
};

jest.mock('@openchoreo/backstage-plugin-react', () => ({
  ...jest.requireActual('@openchoreo/backstage-plugin-react'),
  ForbiddenState: ({ message }: any) => (
    <div data-testid="forbidden">{message}</div>
  ),
  YamlDiffViewer: () => <div data-testid="yaml-diff" />,
  useAgentPromoteToEnvPermission: () => mockPermissions.promote,
  useAgentReleaseBindingUpdatePermission: () => mockPermissions.update,
  useAgentReleaseBindingDeletePermission: () => mockPermissions.remove,
  useAgentInvokePermission: () => mockPermissions.invoke,
  useResourceDefinitionPermission: () => mockPermissions.agent,
  // The canvas internals have their own tests; stub the graph layout so
  // jsdom needs no dagre or zoom. The Set up node comes first, as in the
  // real buildEnvPipelineNodes.
  buildEnvPipelineNodes: (envs: any[]) => [
    { id: '__setup__', isSetup: true, data: undefined, parents: [] },
    ...envs.map((e: any) => ({
      id: e.name,
      isSetup: false,
      data: e,
      parents: [],
    })),
  ],
  computePipelineLayout: (nodes: any[]) => ({
    width: 200,
    height: 200,
    nodes: nodes.map(n => ({ ...n, x: 0, y: 0, width: 100, height: 100 })),
    edges: [],
  }),
  GraphControls: () => null,
  PipelineEdge: () => null,
  useHtmlGraphZoom: () => ({
    containerRef: { current: null },
    contentRef: { current: null },
    containerSize: { width: 500, height: 500 },
    zoomIn: () => {},
    zoomOut: () => {},
    fitToView: () => {},
    resetZoom: () => {},
  }),
}));

jest.mock('../Environments/components', () => ({
  NotificationBanner: ({ notification }: any) =>
    notification ? (
      <div data-testid="notification" data-type={notification.type}>
        {notification.message}
      </div>
    ) : null,
}));

jest.mock('../Environments/components/NoEnvironmentsEmptyState', () => ({
  NoEnvironmentsEmptyState: () => <div>No environments</div>,
}));

const ENTITY: Entity = {
  apiVersion: 'backstage.io/v1alpha1',
  kind: 'Agent',
  metadata: {
    name: 'support-triage',
    namespace: 'default',
    annotations: {
      'openchoreo.io/namespace': 'default',
      'openchoreo.io/project': 'support-desk',
      'openchoreo.io/agent': 'support-triage',
    },
  },
  spec: { type: 'support-desk-agent' },
};

const OLD = 'support-triage-bcff8f7d8';
const NEW = 'support-triage-8bbc496dd';

function release(name: string, createdAt: string, prompt: string) {
  const r = releaseFixture({ systemPrompt: prompt }, name);
  return {
    ...r,
    metadata: { ...r.metadata, creationTimestamp: createdAt },
  } as AgentReleaseResource;
}

// Newest first, as the BFF returns them.
const RELEASES = [
  release(NEW, '2026-12-05T10:02:56Z', 'You triage tickets.\nBe kind.'),
  release(OLD, '2026-12-05T07:32:11Z', 'You triage tickets.'),
];

function devEnv(
  overrides: Partial<AgentDeployEnvironment> = {},
): AgentDeployEnvironment {
  const binding = bindingFixture({
    endpoints: [
      {
        name: 'a2a',
        type: 'A2A',
        serviceURL: {
          scheme: 'http',
          host: 'support-triage.dp-dev.svc.cluster.local',
          port: 8001,
        },
      },
    ],
  });
  binding.spec!.releaseName = NEW;
  return {
    name: 'Development',
    resourceName: 'development',
    bindingName: 'support-triage-development',
    releaseName: NEW,
    status: 'Ready',
    lastDeployed: '2026-12-05T10:03:00Z',
    binding,
    latestRelease: NEW,
    promotionTargets: [{ name: 'Staging', resourceName: 'staging' }],
    ...overrides,
  };
}

function stagingEnv(
  overrides: Partial<AgentDeployEnvironment> = {},
): AgentDeployEnvironment {
  return {
    name: 'Staging',
    resourceName: 'staging',
    latestRelease: NEW,
    ...overrides,
  };
}

function mockClient(
  envs: AgentDeployEnvironment[],
  { autoDeploy = false }: { autoDeploy?: boolean } = {},
) {
  return {
    fetchAgentEnvironmentInfo: jest.fn().mockResolvedValue(envs),
    fetchAgentReleases: jest.fn().mockResolvedValue(RELEASES),
    fetchAgent: jest.fn().mockResolvedValue(agentFixture({ autoDeploy })),
    setAgentAutoDeploy: jest.fn().mockResolvedValue({}),
    updateAgentReleaseBinding: jest.fn().mockResolvedValue({}),
    deleteAgentReleaseBinding: jest.fn().mockResolvedValue({ success: true }),
  };
}

function LocationProbe() {
  const location = useLocation();
  return (
    <div data-testid="location">{`${location.pathname}${location.search}`}</div>
  );
}

function renderList(
  client: ReturnType<typeof mockClient>,
  initialState?: unknown,
) {
  const Wrapper = createQueryWrapper([[openChoreoClientApiRef, client]]);
  return render(
    <MemoryRouter initialEntries={[{ pathname: '/', state: initialState }]}>
      <Wrapper>
        <EntityProvider entity={ENTITY}>
          <AgentEnvironmentsList />
          <LocationProbe />
        </EntityProvider>
      </Wrapper>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mockPermissions.promote = {
    canPromote: true,
    loading: false,
    deniedTooltip: '',
  };
  mockPermissions.update = {
    canUpdate: true,
    loading: false,
    deniedTooltip: '',
  };
  mockPermissions.remove = {
    canDelete: true,
    loading: false,
    deniedTooltip: '',
  };
  mockPermissions.invoke = {
    canInvoke: true,
    loading: false,
    deniedTooltip: '',
  };
});

describe('AgentEnvironmentsList', () => {
  it('opens the Playground for an environment with an A2A endpoint', async () => {
    renderList(mockClient([devEnv(), stagingEnv()]));

    fireEvent.click(await screen.findByRole('button', { name: 'Chat' }));

    expect(screen.getByTestId('location')).toHaveTextContent(
      '/catalog/default/agent/support-triage/playground?env=development',
    );
  });

  it('keeps Chat closed without agent:invoke', async () => {
    mockPermissions.invoke = {
      canInvoke: false,
      loading: false,
      deniedTooltip:
        'You do not have permission to invoke this agent in development',
    };
    renderList(mockClient([devEnv(), stagingEnv()]));

    expect(await screen.findByRole('button', { name: 'Chat' })).toBeDisabled();
  });

  it('offers no Chat where the agent has no A2A endpoint', async () => {
    const env = devEnv();
    env.binding!.status!.endpoints = [];
    renderList(mockClient([env, stagingEnv()]));

    expect(
      await screen.findByRole('button', { name: /View K8s Artifacts/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Chat' }),
    ).not.toBeInTheDocument();
  });

  it('shows each environment and the details of the one the agent runs in', async () => {
    renderList(mockClient([devEnv(), stagingEnv()]));

    expect(
      await screen.findByTestId('agent-deploy-flow-canvas'),
    ).toBeInTheDocument();
    const devTile = screen.getByRole('button', {
      name: 'Select environment Development',
    });
    expect(within(devTile).getByText('8bbc496dd')).toBeInTheDocument();

    // Development is selected by default, as the agent runs there. The panel
    // is laid out as the Component's: no Conditions section or failure
    // banner for a healthy binding, and one endpoint URL with the rest
    // behind View All.
    expect(
      await screen.findByRole('button', { name: 'View release' }),
    ).toBeInTheDocument();
    expect(screen.getAllByText(NEW).length).toBeGreaterThan(0);
    expect(screen.queryByText('Latest')).not.toBeInTheDocument();
    expect(screen.queryByText('Conditions')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('Project:')).toBeInTheDocument();
    expect(
      screen.getByRole('link', {
        name: 'http://support-triage.dp-dev.svc.cluster.local:8001',
      }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'View All' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Endpoint URLs')).toBeInTheDocument();
    expect(within(dialog).getByText('a2a')).toBeInTheDocument();
  });

  it('opens the release an environment runs', async () => {
    renderList(mockClient([devEnv(), stagingEnv()]));

    fireEvent.click(
      await screen.findByRole('button', { name: 'View release' }),
    );

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Releases')).toBeInTheDocument();
  });

  it('shows the controller message of a failed binding', async () => {
    renderList(
      mockClient([
        devEnv({
          status: 'Failed',
          statusReason: 'RenderingFailed',
          statusMessage: "Invalid trait configuration for 'auth'",
        }),
        stagingEnv(),
      ]),
    );

    const banner = await screen.findByRole('alert');
    expect(banner).toHaveTextContent("Invalid trait configuration for 'auth'");
    expect(banner).toHaveTextContent('Reason: RenderingFailed');
  });

  it('falls back to the message of the Ready condition for a failed binding', async () => {
    const env = devEnv({
      status: 'Failed',
      statusReason: 'ResourceApplyFailed',
    });
    env.binding!.status!.conditions = [
      {
        type: 'Ready',
        status: 'False',
        reason: 'ResourceApplyFailed',
        message: 'could not apply Deployment',
        lastTransitionTime: '2026-12-05T10:05:00Z',
      },
    ];
    renderList(mockClient([env, stagingEnv()]));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'could not apply Deployment',
    );
  });

  it('offers only the overrides, disabled, where the agent does not run', async () => {
    renderList(mockClient([devEnv(), stagingEnv()]));

    fireEvent.click(
      await screen.findByRole('button', { name: 'Select environment Staging' }),
    );

    expect(
      await screen.findByRole('button', { name: 'Configure overrides' }),
    ).toBeDisabled();
    expect(
      screen.queryByRole('button', { name: /Change release/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Danger zone')).not.toBeInTheDocument();
  });

  it('opens the runtime of the agent in an environment', async () => {
    renderList(mockClient([devEnv(), stagingEnv()]));

    fireEvent.click(
      await screen.findByRole('button', { name: /View K8s Artifacts/ }),
    );

    expect(screen.getByTestId('location')).toHaveTextContent(
      '/catalog/default/agent/support-triage/environments/release/development',
    );
  });

  it('promotes the release of an environment to the next one', async () => {
    const client = mockClient([devEnv(), stagingEnv()]);
    renderList(client);

    const devTile = await screen.findByRole('button', {
      name: 'Select environment Development',
    });
    fireEvent.click(
      within(devTile).getByRole('button', {
        name: 'Promote Development to Staging',
      }),
    );

    await waitFor(() =>
      expect(client.updateAgentReleaseBinding).toHaveBeenCalledWith(
        ENTITY,
        'staging',
        NEW,
      ),
    );
    expect(await screen.findByTestId('notification')).toHaveTextContent(
      `Promoted ${NEW} to Staging`,
    );
  });

  it('opens the overrides page to set required overrides before a promote', async () => {
    const client = {
      ...mockClient([devEnv(), stagingEnv()]),
      fetchAgentReleaseSchema: jest.fn().mockResolvedValue({
        success: true,
        data: {
          type: 'object',
          properties: {
            agentTypeEnvironmentConfigs: {
              type: 'object',
              required: ['apiBaseUrl'],
              properties: { apiBaseUrl: { type: 'string' } },
            },
          },
        },
      }),
    };
    renderList(client);

    const devTile = await screen.findByRole('button', {
      name: 'Select environment Development',
    });
    fireEvent.click(
      within(devTile).getByRole('button', {
        name: 'Promote Development to Staging',
      }),
    );

    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent(
        `/catalog/default/agent/support-triage/environments/overrides/staging?action=promote&release=${NEW}&target=Staging&source=Development`,
      ),
    );
    expect(client.fetchAgentReleaseSchema).toHaveBeenCalledWith(ENTITY, NEW);
    expect(client.updateAgentReleaseBinding).not.toHaveBeenCalled();
  });

  it('promotes when the target sets the required overrides already', async () => {
    const staging = stagingEnv({
      bindingName: 'support-triage-staging',
      releaseName: OLD,
      status: 'Ready',
      binding: bindingFixture({}, 'staging'),
    });
    staging.binding!.spec!.agentTypeEnvironmentConfigs = {
      apiBaseUrl: 'https://billing.staging.example.com',
    };
    const client = {
      ...mockClient([devEnv(), staging]),
      fetchAgentReleaseSchema: jest.fn().mockResolvedValue({
        success: true,
        data: {
          type: 'object',
          properties: {
            agentTypeEnvironmentConfigs: {
              type: 'object',
              required: ['apiBaseUrl'],
              properties: { apiBaseUrl: { type: 'string' } },
            },
          },
        },
      }),
    };
    renderList(client);

    const devTile = await screen.findByRole('button', {
      name: 'Select environment Development',
    });
    fireEvent.click(
      within(devTile).getByRole('button', {
        name: 'Promote Development to Staging',
      }),
    );

    await waitFor(() =>
      expect(client.updateAgentReleaseBinding).toHaveBeenCalledWith(
        ENTITY,
        'staging',
        NEW,
      ),
    );
  });

  it('opens the overrides of an environment', async () => {
    renderList(mockClient([devEnv(), stagingEnv()]));

    fireEvent.click(
      await screen.findByRole('button', { name: 'Configure overrides' }),
    );

    expect(screen.getByTestId('location')).toHaveTextContent(
      '/catalog/default/agent/support-triage/environments/overrides/development',
    );
  });

  it('keeps the overrides closed without permission to modify the binding', async () => {
    mockPermissions.update = {
      canUpdate: false,
      loading: false,
      deniedTooltip: 'You do not have permission to modify the binding',
    };
    renderList(mockClient([devEnv(), stagingEnv()]));

    expect(
      await screen.findByRole('button', { name: 'Configure overrides' }),
    ).toBeDisabled();
  });

  it('shows an environment whose overrides were saved as rolling out', async () => {
    const env = devEnv();
    env.binding!.status!.observedGeneration = 8;
    renderList(mockClient([env, stagingEnv()]), {
      agentBindingChange: {
        environment: 'development',
        observedBefore: 8,
        message: `Promoted ${NEW} to Development`,
      },
    });

    const devTile = await screen.findByRole('button', {
      name: 'Select environment Development',
    });
    await waitFor(() =>
      expect(within(devTile).getByTestId('status-badge')).toHaveTextContent(
        'pending',
      ),
    );
    expect(screen.getByTestId('notification')).toHaveTextContent(
      `Promoted ${NEW} to Development`,
    );
  });

  it('disables Promote without permission to deploy to the next environment', async () => {
    mockPermissions.promote = {
      canPromote: false,
      loading: false,
      deniedTooltip: 'You do not have permission to promote to staging',
    };
    renderList(mockClient([devEnv(), stagingEnv()]));

    const devTile = await screen.findByRole('button', {
      name: 'Select environment Development',
    });
    expect(
      within(devTile).getByRole('button', {
        name: 'Promote Development to Staging',
      }),
    ).toBeDisabled();
  });

  it('shows a binding that waits on its dependencies as pending', async () => {
    const staging = stagingEnv({
      bindingName: 'support-triage-staging',
      releaseName: NEW,
      status: 'NotReady',
      statusReason: 'ConnectionsPending',
      statusMessage: '1 connection pending',
      binding: bindingFixture(
        {
          conditions: [
            {
              type: 'Ready',
              status: 'False',
              reason: 'ConnectionsPending',
              message: '1 connection pending',
              lastTransitionTime: '2026-12-05T10:05:00Z',
            },
          ],
          resolvedConnections: [],
          pendingConnections: [
            {
              namespace: 'default',
              project: 'support-desk',
              agent: 'billing-agent',
              endpoint: 'a2a',
              reason: 'billing-agent is not deployed to staging',
            },
          ],
        },
        'staging',
      ),
    });
    renderList(mockClient([devEnv(), staging]));

    fireEvent.click(
      await screen.findByRole('button', { name: 'Select environment Staging' }),
    );

    // As on the Component panel, the panel shows the pending badge, with no
    // list of what the binding waits on and no failure banner. The tile
    // counts the dependencies.
    await waitFor(() =>
      expect(
        screen
          .getAllByTestId('status-badge')
          .filter(badge => badge.textContent === 'pending'),
      ).toHaveLength(2),
    );
    expect(screen.queryByText(/Waiting on/)).not.toBeInTheDocument();
    expect(
      screen.queryByText('billing-agent is not deployed to staging'),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    const stagingTile = screen.getByRole('button', {
      name: 'Select environment Staging',
    });
    expect(within(stagingTile).getByText('1 dependency')).toBeInTheDocument();
  });

  it('rolls an environment back to an earlier release, showing what changes', async () => {
    const client = mockClient([devEnv(), stagingEnv()]);
    renderList(client);

    fireEvent.click(
      await screen.findByRole('button', { name: /Change release/ }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText('Change the release of Development'),
    ).toBeInTheDocument();

    fireEvent.click(within(dialog).getByTestId(`agent-release-row-${OLD}`));

    // Picking another release compares it with the one Development runs.
    const diff = await within(dialog).findByTestId('agent-release-diff');
    const promptDiff = within(diff).getByTestId('prompt-diff');
    expect(within(promptDiff).getByText('Be kind.')).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        `Rolls Development back from ${NEW} to this earlier release.`,
      ),
    ).toBeInTheDocument();

    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Roll back Development' }),
    );

    await waitFor(() =>
      expect(client.updateAgentReleaseBinding).toHaveBeenCalledWith(
        ENTITY,
        'development',
        OLD,
      ),
    );
    expect(await screen.findByTestId('notification')).toHaveTextContent(
      `Rolled Development back to ${OLD}`,
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
  });

  it('shows a moved environment as rolling out until the controller sees the move', async () => {
    const withGeneration = (
      env: AgentDeployEnvironment,
      observedGeneration: number,
    ) => ({
      ...env,
      binding: {
        ...env.binding!,
        status: { ...env.binding!.status!, observedGeneration },
      },
    });
    const before = withGeneration(devEnv(), 5);
    // Read right after the move: the new release, the status of the old one.
    const moved = withGeneration(devEnv({ releaseName: OLD }), 5);
    const seen = withGeneration(devEnv({ releaseName: OLD }), 6);
    const client = mockClient([before, stagingEnv()]);
    client.fetchAgentEnvironmentInfo
      .mockResolvedValueOnce([before, stagingEnv()])
      .mockResolvedValueOnce([moved, stagingEnv()])
      .mockResolvedValue([seen, stagingEnv()]);
    renderList(client);

    fireEvent.click(
      await screen.findByRole('button', { name: /Change release/ }),
    );
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByTestId(`agent-release-row-${OLD}`));
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Roll back Development' }),
    );

    // The dialog may still be closing, which hides the canvas from roles.
    const devTile = () =>
      screen.getByRole('button', {
        name: 'Select environment Development',
        hidden: true,
      });
    await waitFor(() =>
      expect(within(devTile()).getByTestId('status-badge')).toHaveTextContent(
        'pending',
      ),
    );
    await waitFor(
      () =>
        expect(within(devTile()).getByTestId('status-badge')).toHaveTextContent(
          'active',
        ),
      { timeout: 6000 },
    );
  });

  it('keeps the first environment on the latest release while auto deploy is on', async () => {
    const client = mockClient([devEnv(), stagingEnv()], { autoDeploy: true });
    renderList(client);

    // The agent loads after the environments, and then locks Development.
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: /Change release/ }),
      ).toBeDisabled(),
    );

    // Turning auto deploy off in Set up, after a confirmation, unlocks it.
    fireEvent.click(screen.getByRole('button', { name: 'Select setup' }));
    fireEvent.click(
      await screen.findByRole('checkbox', { name: 'Auto Deploy' }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText('Disable Auto Deploy?'),
    ).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));

    await waitFor(() =>
      expect(client.setAgentAutoDeploy).toHaveBeenCalledWith(ENTITY, false),
    );
  });

  it('does not offer to change the release without permission', async () => {
    mockPermissions.update = {
      canUpdate: false,
      loading: false,
      deniedTooltip: 'You do not have permission to modify the binding',
    };
    renderList(mockClient([devEnv(), stagingEnv()]));

    expect(
      await screen.findByRole('button', { name: /Change release/ }),
    ).toBeDisabled();
  });

  it('deploys the latest release to the first environment from Set up', async () => {
    const client = mockClient([
      stagingEnv({ name: 'Development', resourceName: 'development' }),
      stagingEnv(),
    ]);
    renderList(client);

    // Deployed nowhere, so Set up is selected.
    fireEvent.click(
      await screen.findByRole('button', { name: 'Deploy to Development' }),
    );

    await waitFor(() =>
      expect(client.updateAgentReleaseBinding).toHaveBeenCalledWith(
        ENTITY,
        'development',
        NEW,
      ),
    );
    expect(await screen.findByTestId('notification')).toHaveTextContent(
      `Deployed ${NEW} to Development`,
    );
  });

  it('undeploys an agent from an environment', async () => {
    const client = mockClient([devEnv(), stagingEnv()]);
    // Once deleted, the binding is gone on the next read.
    client.fetchAgentEnvironmentInfo
      .mockResolvedValueOnce([devEnv(), stagingEnv()])
      .mockResolvedValue([
        stagingEnv({ name: 'Development', resourceName: 'development' }),
        stagingEnv(),
      ]);
    renderList(client);

    fireEvent.click(await screen.findByLabelText('Danger zone'));
    fireEvent.click(screen.getByRole('button', { name: 'Remove deployment' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Remove deployment' }),
    );

    await waitFor(() =>
      expect(client.deleteAgentReleaseBinding).toHaveBeenCalledWith(
        ENTITY,
        'development',
      ),
    );
    expect(
      await screen.findByText('Undeployed Development', undefined, {
        timeout: 5000,
      }),
    ).toBeInTheDocument();
  });

  it('shows a forbidden state when the user cannot view the environments', async () => {
    const client = mockClient([]);
    client.fetchAgentEnvironmentInfo.mockRejectedValue(
      await ResponseError.fromResponse(
        new Response('forbidden', { status: 403 }) as any,
      ),
    );
    renderList(client);

    expect(await screen.findByTestId('forbidden')).toHaveTextContent(
      'You do not have permission to view the environments of this agent.',
    );
  });
});
