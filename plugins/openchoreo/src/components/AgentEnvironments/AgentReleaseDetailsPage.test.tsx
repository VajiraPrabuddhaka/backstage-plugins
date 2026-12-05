import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { EntityProvider } from '@backstage/plugin-catalog-react';
import type { Entity } from '@backstage/catalog-model';
import { ResponseError } from '@backstage/errors';
import { createQueryWrapper } from '@openchoreo/test-utils';
import {
  openChoreoClientApiRef,
  type AgentDeployEnvironment,
} from '../../api/OpenChoreoClientApi';
import { bindingFixture } from '../AgentOverview/testFixtures';
import { AgentReleaseDetailsPage } from './AgentReleaseDetailsPage';

// The tree, events and logs views have their own tests; here the page only
// has to hand them the agent binding.
jest.mock('../Environments/ReleaseDataRenderer/ResourceTreeView', () => ({
  ResourceTreeView: (props: any) => (
    <div
      data-testid="resource-tree"
      data-binding={props.releaseBindingName}
      data-binding-kind={props.bindingKind}
      data-namespace={props.namespaceName}
      data-releases={props.resourceTreeData?.renderedReleases?.length}
    />
  ),
}));

jest.mock('@openchoreo/backstage-plugin-react', () => ({
  ...jest.requireActual('@openchoreo/backstage-plugin-react'),
  DetailPageLayout: ({ title, subtitle, children }: any) => (
    <div>
      <h1>{title}</h1>
      <h2>{subtitle}</h2>
      {children}
    </div>
  ),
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

const DEVELOPMENT: AgentDeployEnvironment = {
  name: 'Development',
  resourceName: 'development',
  bindingName: 'billing-agent-development',
  releaseName: 'billing-agent-76bf665467',
  status: 'Ready',
  binding: bindingFixture(),
};

function renderPage(
  client: Record<string, jest.Mock>,
  path = '/release/development',
) {
  const Wrapper = createQueryWrapper([[openChoreoClientApiRef, client]]);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Wrapper>
        <EntityProvider entity={ENTITY}>
          <Routes>
            <Route
              path="/release/:envName"
              element={<AgentReleaseDetailsPage />}
            />
          </Routes>
        </EntityProvider>
      </Wrapper>
    </MemoryRouter>,
  );
}

describe('AgentReleaseDetailsPage', () => {
  it('shows the resource tree of the agent binding in the environment', async () => {
    const client = {
      fetchAgentEnvironmentInfo: jest
        .fn()
        .mockResolvedValue([
          DEVELOPMENT,
          { name: 'Staging', resourceName: 'staging' },
        ]),
      fetchResourceTree: jest
        .fn()
        .mockResolvedValue({ renderedReleases: [{ name: 'r', nodes: [] }] }),
    };
    renderPage(client);

    const tree = await screen.findByTestId('resource-tree');
    expect(tree).toHaveAttribute('data-binding', 'billing-agent-development');
    expect(tree).toHaveAttribute('data-binding-kind', 'AgentReleaseBinding');
    expect(tree).toHaveAttribute('data-namespace', 'default');
    await waitFor(() => expect(tree).toHaveAttribute('data-releases', '1'));
    expect(client.fetchResourceTree).toHaveBeenCalledWith(
      'default',
      'billing-agent-development',
      'AgentReleaseBinding',
    );
    expect(screen.getByText('Release Details')).toBeInTheDocument();
    expect(screen.getByText('Development')).toBeInTheDocument();
  });

  it('says so when the agent does not run in the environment', async () => {
    const client = {
      fetchAgentEnvironmentInfo: jest
        .fn()
        .mockResolvedValue([
          DEVELOPMENT,
          { name: 'Staging', resourceName: 'staging' },
        ]),
      fetchResourceTree: jest.fn(),
    };
    renderPage(client, '/release/staging');

    expect(
      await screen.findByText('No release data available for this environment'),
    ).toBeInTheDocument();
    expect(client.fetchResourceTree).not.toHaveBeenCalled();
  });

  it('shows the permission message when the tree is forbidden', async () => {
    const client = {
      fetchAgentEnvironmentInfo: jest.fn().mockResolvedValue([DEVELOPMENT]),
      fetchResourceTree: jest
        .fn()
        .mockRejectedValue(
          await ResponseError.fromResponse(
            new Response('forbidden', { status: 403 }) as any,
          ),
        ),
    };
    renderPage(client);

    expect(
      await screen.findByText(
        'You do not have permission to view release details. Contact your administrator.',
      ),
    ).toBeInTheDocument();
  });

  it('reports an environment the pipeline does not have', async () => {
    const client = {
      fetchAgentEnvironmentInfo: jest.fn().mockResolvedValue([DEVELOPMENT]),
      fetchResourceTree: jest.fn(),
    };
    renderPage(client, '/release/qa');

    expect(
      await screen.findByText('Environment Not Found'),
    ).toBeInTheDocument();
  });
});
