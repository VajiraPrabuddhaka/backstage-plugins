import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { EntityProvider } from '@backstage/plugin-catalog-react';
import type { Entity } from '@backstage/catalog-model';
import { ResponseError } from '@backstage/errors';
import { createQueryWrapper } from '@openchoreo/test-utils';
import type { AgentReleaseResource } from '@openchoreo/backstage-plugin-common';
import {
  openChoreoClientApiRef,
  type AgentDeployEnvironment,
} from '../../api/OpenChoreoClientApi';
import { bindingFixture, releaseFixture } from '../AgentOverview/testFixtures';
import { AgentEnvironmentOverrides } from './AgentEnvironmentOverrides';

const mockPermissions = {
  update: { canUpdate: true, loading: false, deniedTooltip: '' },
  promote: { canPromote: true, loading: false, deniedTooltip: '' },
};

jest.mock('@openchoreo/backstage-plugin-react', () => ({
  ...jest.requireActual('@openchoreo/backstage-plugin-react'),
  DetailPageLayout: ({ title, subtitle, actions, children }: any) => (
    <div>
      <h1>{title}</h1>
      <h2>{subtitle}</h2>
      <div>{actions}</div>
      <div>{children}</div>
    </div>
  ),
  useAgentReleaseBindingUpdatePermission: () => mockPermissions.update,
  useAgentPromoteToEnvPermission: () => mockPermissions.promote,
  useSecretReferences: () => ({ secretReferences: [] }),
}));

// A form with a text field per property. Like RJSF, it reports the data it
// starts with once it renders.
jest.mock('@openchoreo/backstage-design-system', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    ...jest.requireActual('@openchoreo/backstage-design-system'),
    PageLoader: () => <div data-testid="page-loader" />,
    RjsfForm: ({ schema, formData, onChange }: any) => {
      useEffect(() => {
        onChange({ formData: formData ?? {} });
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      return (
        <div data-testid="rjsf-form">
          {Object.entries(schema?.properties ?? {}).map(
            ([key, field]: [string, any]) => (
              <input
                key={key}
                aria-label={key}
                value={formData?.[key] ?? ''}
                onChange={e =>
                  onChange({
                    formData: {
                      ...formData,
                      [key]:
                        field.type === 'integer'
                          ? Number(e.target.value)
                          : e.target.value,
                    },
                  })
                }
              />
            ),
          )}
        </div>
      );
    },
  };
});

// The workload editor has its own tests.
jest.mock('../Environments/Workload/WorkloadEditor', () => ({
  ContainerContent: () => <div data-testid="container-content" />,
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
  spec: {},
};

const ENVIRONMENTS_PATH = '/catalog/default/agent/billing-agent/environments';
const RELEASE = 'billing-agent-b6fb56595';

const LOADED = {
  agentTypeEnvironmentConfigs: { replicas: 1 },
  workloadOverrides: {
    container: { env: [{ key: 'LOG_LEVEL', value: 'debug' }] },
  },
};

function developmentEnv(): AgentDeployEnvironment {
  const fixture = bindingFixture();
  const binding = {
    ...fixture,
    spec: { ...fixture.spec!, releaseName: RELEASE, ...LOADED },
    status: { ...fixture.status!, observedGeneration: 8 },
  };
  return {
    name: 'Development',
    resourceName: 'development',
    bindingName: 'billing-agent-development',
    releaseName: RELEASE,
    status: 'Ready',
    binding,
    promotionTargets: [{ name: 'Staging', resourceName: 'staging' }],
  };
}

const STAGING: AgentDeployEnvironment = {
  name: 'Staging',
  resourceName: 'staging',
};

function agentRelease(): AgentReleaseResource {
  const release = releaseFixture({}, RELEASE);
  return {
    ...release,
    spec: {
      ...release.spec!,
      agentProfile: {
        traits: [
          {
            kind: 'Trait',
            name: 'storage',
            instanceName: 'cache',
            parameters: { mountPath: '/var/cache/agent' },
          },
        ],
      },
    },
  } as AgentReleaseResource;
}

function schemaResponse(agentType: Record<string, unknown>) {
  return {
    success: true,
    data: {
      type: 'object',
      properties: {
        agentTypeEnvironmentConfigs: agentType,
        traitEnvironmentConfigs: {
          type: 'object',
          properties: {
            cache: { type: 'object', properties: { size: { type: 'string' } } },
          },
        },
      },
    },
  };
}

const REPLICAS_SCHEMA = {
  type: 'object',
  properties: { replicas: { type: 'integer', default: 1 } },
};

function mockClient(agentType: Record<string, unknown> = REPLICAS_SCHEMA) {
  return {
    fetchAgentEnvironmentInfo: jest
      .fn()
      .mockResolvedValue([developmentEnv(), STAGING]),
    fetchAgentReleaseSchema: jest
      .fn()
      .mockResolvedValue(schemaResponse(agentType)),
    fetchAgentRelease: jest.fn().mockResolvedValue(agentRelease()),
    patchAgentReleaseBindingOverrides: jest.fn().mockResolvedValue({}),
    updateAgentReleaseBinding: jest.fn().mockResolvedValue({}),
  };
}

function DeployView() {
  const location = useLocation();
  return (
    <div data-testid="deploy-view">
      {JSON.stringify(location.state ?? null)}
    </div>
  );
}

function renderPage(client: ReturnType<typeof mockClient>, path: string) {
  const Wrapper = createQueryWrapper([[openChoreoClientApiRef, client]]);
  return render(
    <MemoryRouter initialEntries={[`${ENVIRONMENTS_PATH}${path}`]}>
      <Wrapper>
        <EntityProvider entity={ENTITY}>
          <Routes>
            <Route
              path={`${ENVIRONMENTS_PATH}/overrides/:envName`}
              element={<AgentEnvironmentOverrides />}
            />
            <Route path={ENVIRONMENTS_PATH} element={<DeployView />} />
          </Routes>
        </EntityProvider>
      </Wrapper>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mockPermissions.update = {
    canUpdate: true,
    loading: false,
    deniedTooltip: '',
  };
  mockPermissions.promote = {
    canPromote: true,
    loading: false,
    deniedTooltip: '',
  };
});

describe('AgentEnvironmentOverrides', () => {
  it('saves a change to the AgentType environment configs against the overrides it loaded', async () => {
    const client = mockClient();
    renderPage(client, '/overrides/development');

    expect(await screen.findByText('Configure overrides')).toBeInTheDocument();
    expect(client.fetchAgentReleaseSchema).toHaveBeenCalledWith(
      ENTITY,
      RELEASE,
    );

    fireEvent.click(await screen.findByRole('tab', { name: 'Agent' }));
    fireEvent.change(await screen.findByLabelText('replicas'), {
      target: { value: '2' },
    });
    expect(
      screen.getByRole('button', { name: 'Delete Agent Overrides' }),
    ).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Save Overrides' }));

    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText('Confirm Save Changes (1 change)'),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText('Agent Overrides (1 change)'),
    ).toBeInTheDocument();
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Confirm Save' }),
    );

    await waitFor(() =>
      expect(client.patchAgentReleaseBindingOverrides).toHaveBeenCalledWith(
        ENTITY,
        'development',
        {
          agentTypeEnvironmentConfigs: { replicas: 2 },
          traitEnvironmentConfigs: {},
          workloadOverrides: LOADED.workloadOverrides,
        },
        LOADED,
      ),
    );
    // Back on the deploy view, which shows development as rolling out.
    expect(await screen.findByTestId('deploy-view')).toHaveTextContent(
      JSON.stringify({
        agentBindingChange: { environment: 'development', observedBefore: 8 },
      }),
    );
  });

  it('shows the trait instances the release froze, with their parameters', async () => {
    renderPage(mockClient(), '/overrides/development');

    fireEvent.click(await screen.findByRole('tab', { name: 'Traits' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'cache' }));

    expect(await screen.findByText('(storage)')).toBeInTheDocument();
    expect(
      await screen.findByText('Configured Parameters'),
    ).toBeInTheDocument();
    expect(screen.getByText(/\/var\/cache\/agent/)).toBeInTheDocument();
    expect(screen.getByLabelText('size')).toBeInTheDocument();
  });

  it('loads the overrides again when someone changed them since they were loaded', async () => {
    const client = mockClient();
    client.patchAgentReleaseBindingOverrides.mockRejectedValue(
      await ResponseError.fromResponse(
        new Response(
          JSON.stringify({
            error: {
              name: 'ConflictError',
              message:
                'The overrides in development changed since they were loaded. Load them again to see the change, then make yours.',
            },
          }),
          { status: 409, headers: { 'Content-Type': 'application/json' } },
        ) as any,
      ),
    );
    renderPage(client, '/overrides/development');

    fireEvent.click(await screen.findByRole('tab', { name: 'Agent' }));
    fireEvent.change(await screen.findByLabelText('replicas'), {
      target: { value: '2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Overrides' }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'Confirm Save',
      }),
    );

    expect(
      await screen.findByText(/changed since they were loaded/),
    ).toBeInTheDocument();
    expect(client.fetchAgentReleaseSchema).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );

    // Retry loads them again, rather than sending the same change.
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() =>
      expect(client.fetchAgentReleaseSchema).toHaveBeenCalledTimes(2),
    );
    expect(await screen.findByLabelText('replicas')).toHaveValue('1');
    expect(client.patchAgentReleaseBindingOverrides).toHaveBeenCalledTimes(1);
  });

  it('keeps saving closed without permission to modify the binding', async () => {
    mockPermissions.update = {
      canUpdate: false,
      loading: false,
      deniedTooltip:
        'You do not have permission to modify the binding in development',
    };
    renderPage(mockClient(), '/overrides/development');

    fireEvent.click(await screen.findByRole('tab', { name: 'Agent' }));
    fireEvent.change(await screen.findByLabelText('replicas'), {
      target: { value: '2' },
    });

    expect(
      screen.getByRole('button', { name: 'Save Overrides' }),
    ).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Delete All' })).toBeDisabled();
  });

  it('promotes once the required overrides of the target are set', async () => {
    const client = mockClient({
      type: 'object',
      required: ['apiBaseUrl'],
      properties: { apiBaseUrl: { type: 'string' } },
    });
    renderPage(
      client,
      `/overrides/staging?action=promote&release=${RELEASE}&source=Development&target=Staging`,
    );

    expect(
      await screen.findByText('Required overrides for Staging'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Promote' })).toBeDisabled();

    fireEvent.click(screen.getByRole('tab', { name: 'Agent' }));
    fireEvent.change(await screen.findByLabelText('apiBaseUrl'), {
      target: { value: 'https://billing.staging.example.com' },
    });
    expect(await screen.findByText('Promote to Staging')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save & Promote' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Confirm Save' }),
    );

    await waitFor(() =>
      expect(client.updateAgentReleaseBinding).toHaveBeenCalledWith(
        ENTITY,
        'staging',
        RELEASE,
        {
          overrides: {
            agentTypeEnvironmentConfigs: {
              apiBaseUrl: 'https://billing.staging.example.com',
            },
            traitEnvironmentConfigs: {},
            workloadOverrides: { container: { env: [], files: [] } },
          },
          // Staging had no binding, so no overrides.
          expectedOverrides: {},
        },
      ),
    );
    expect(await screen.findByTestId('deploy-view')).toHaveTextContent(
      `Promoted ${RELEASE} to Staging`,
    );
    expect(client.patchAgentReleaseBindingOverrides).not.toHaveBeenCalled();
  });
});
