import { useState } from 'react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderInTestApp, TestApiProvider } from '@backstage/test-utils';
import {
  catalogApiRef,
  EntityProvider,
  entityRouteRef,
} from '@backstage/plugin-catalog-react';
import type { Entity } from '@backstage/catalog-model';
import {
  CHOREO_ANNOTATIONS,
  type Dependency,
} from '@openchoreo/backstage-plugin-common';
import { openChoreoClientApiRef } from '../../../../api/OpenChoreoClientApi';
import { DependencyContent } from './DependencyContent';

jest.mock('../WorkloadContext', () => ({
  useWorkloadContext: () => ({ setEditingSection: jest.fn() }),
}));

const NS = 'test-ns';
const PROJECT = 'shop';

function component(name: string, annotations: Record<string, string> = {}) {
  return {
    apiVersion: 'backstage.io/v1alpha1',
    kind: 'Component',
    metadata: {
      name,
      namespace: 'default',
      labels: { 'openchoreo.io/managed': 'true' },
      annotations: {
        [CHOREO_ANNOTATIONS.NAMESPACE]: NS,
        [CHOREO_ANNOTATIONS.PROJECT]: PROJECT,
        ...annotations,
      },
    },
  } as Entity;
}

function releaseLine(componentName: string, line: string) {
  return {
    apiVersion: 'backstage.io/v1alpha1',
    kind: 'ReleaseLine',
    metadata: {
      name: line,
      namespace: 'default',
      annotations: {
        [CHOREO_ANNOTATIONS.NAMESPACE]: NS,
        [CHOREO_ANNOTATIONS.PROJECT]: PROJECT,
        [CHOREO_ANNOTATIONS.COMPONENT]: componentName,
        [CHOREO_ANNOTATIONS.RELEASE_LINE]: line,
      },
    },
  } as Entity;
}

function agent(name: string, project = PROJECT) {
  return {
    apiVersion: 'backstage.io/v1alpha1',
    kind: 'Agent',
    metadata: {
      name,
      namespace: 'default',
      annotations: {
        [CHOREO_ANNOTATIONS.NAMESPACE]: NS,
        [CHOREO_ANNOTATIONS.PROJECT]: project,
        [CHOREO_ANNOTATIONS.AGENT]: name,
      },
    },
    spec: { type: 'agent-sandbox' },
  } as Entity;
}

/** A catalog Endpoint that exposes the A2A endpoint of an agent. */
function agentEndpoint(
  agentName: string,
  project: string,
  visibility: string[],
) {
  return {
    apiVersion: 'backstage.io/v1alpha1',
    kind: 'Endpoint',
    metadata: {
      name: `${agentName}-a2a`,
      namespace: 'default',
      annotations: {
        [CHOREO_ANNOTATIONS.NAMESPACE]: NS,
        [CHOREO_ANNOTATIONS.PROJECT]: project,
      },
    },
    spec: {
      visibility,
      backends: [
        { name: agentName, kind: 'Agent', agent: agentName, endpoint: 'a2a' },
      ],
    },
  } as Entity;
}

const consumer = component('frontend');
const entities = [
  consumer,
  component('orders', { [CHOREO_ANNOTATIONS.HAS_RELEASE_LINES]: 'true' }),
  component('payments'),
  releaseLine('orders', 'v1'),
  releaseLine('orders', 'v2'),
  releaseLine('payments-legacy', 'v9'),
  agent('support-triage'),
  agent('billing-agent', 'billing'),
  agentEndpoint('support-triage', PROJECT, ['project']),
  agentEndpoint('billing-agent', 'billing', ['project', 'namespace']),
];

const Harness = ({
  onReplace,
  initial = [],
}: {
  onReplace: jest.Mock;
  initial?: Dependency[];
}) => {
  const [dependencies, setDependencies] = useState<Dependency[]>(initial);
  return (
    <DependencyContent
      dependencies={dependencies}
      onAddDependency={() => {
        setDependencies(prev => [
          ...prev,
          { component: '', name: '', visibility: 'project' },
        ]);
        return dependencies.length;
      }}
      onDependencyReplace={(index, dependency) => {
        onReplace(dependency);
        setDependencies(prev =>
          prev.map((d, i) => (i === index ? dependency : d)),
        );
      }}
      onRemoveDependency={index =>
        setDependencies(prev => prev.filter((_, i) => i !== index))
      }
      disabled={false}
    />
  );
};

const httpEndpoint = { type: 'HTTP', port: 80, visibility: ['project'] };

async function renderContent(initial: Dependency[] = []) {
  const onReplace = jest.fn();
  const fetchWorkloadInfo = jest.fn(async (_entity: Entity, line?: string) => ({
    spec: {
      endpoints:
        line === 'v2'
          ? { http: httpEndpoint, grpc: { ...httpEndpoint, type: 'gRPC' } }
          : { http: httpEndpoint },
    },
  }));
  const fetchAgentWorkload = jest.fn(async () => ({
    endpoints: { a2a: { type: 'A2A', port: 8001 } },
  }));
  const client = {
    fetchWorkloadInfo,
    fetchAgentWorkload,
    fetchResourceTypeOutputs: jest.fn(),
  };
  await renderInTestApp(
    <TestApiProvider
      apis={[
        [catalogApiRef, { getEntities: async () => ({ items: entities }) }],
        [openChoreoClientApiRef, client as any],
      ]}
    >
      <EntityProvider entity={consumer}>
        <Harness onReplace={onReplace} initial={initial} />
      </EntityProvider>
    </TestApiProvider>,
    { mountedRoutes: { '/catalog/:namespace/:kind/:name': entityRouteRef } },
  );
  return { onReplace, fetchWorkloadInfo, fetchAgentWorkload };
}

function pick(label: RegExp, option: string) {
  fireEvent.mouseDown(screen.getByLabelText(label));
  fireEvent.click(within(screen.getByRole('listbox')).getByText(option));
}

const enabled = (label: RegExp) =>
  waitFor(() =>
    expect(screen.getByLabelText(label)).not.toHaveAttribute('aria-disabled'),
  );

const saveButton = () => screen.getByRole('button', { name: 'Save changes' });

async function selectComponent(target: string) {
  fireEvent.click(
    screen.getByRole('button', { name: /Add Component Dependency/ }),
  );
  await enabled(/^Component/);
  pick(/^Component/, target);
}

async function selectEndpoint(endpoint: string) {
  await enabled(/^Endpoint/);
  pick(/^Endpoint/, endpoint);
  await enabled(/^Visibility/);
  pick(/^Visibility/, 'Project');
}

describe('DependencyContent release lines', () => {
  it("lists main and the target's lines, and that line's endpoints", async () => {
    const { onReplace, fetchWorkloadInfo } = await renderContent();
    await selectComponent('orders');

    fireEvent.mouseDown(screen.getByLabelText(/Release line/));
    const options = within(screen.getByRole('listbox'));
    expect(options.getAllByRole('option').map(o => o.textContent)).toEqual([
      'main',
      'v1',
      'v2',
    ]);
    expect(options.queryByText('v9')).not.toBeInTheDocument();
    fireEvent.click(options.getByText('v2'));

    await selectEndpoint('grpc');
    expect(fetchWorkloadInfo).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: expect.objectContaining({ name: 'orders' }),
      }),
      'v2',
    );

    fireEvent.click(saveButton());
    expect(onReplace).toHaveBeenCalledWith(
      expect.objectContaining({
        component: 'orders',
        releaseLine: 'v2',
        name: 'grpc',
      }),
    );
    expect(screen.getByText('Release line: v2')).toBeInTheDocument();
  });

  it('targets the main line unless told otherwise, and never stores it', async () => {
    const { onReplace, fetchWorkloadInfo } = await renderContent();
    await selectComponent('orders');

    expect(screen.getByLabelText(/Release line/)).toHaveTextContent('main');
    await selectEndpoint('http');
    fireEvent.click(saveButton());

    expect(fetchWorkloadInfo).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: expect.objectContaining({ name: 'orders' }),
      }),
      undefined,
    );
    expect(onReplace.mock.calls[0][0]).toMatchObject({
      component: 'orders',
      name: 'http',
    });
    expect(onReplace.mock.calls[0][0].releaseLine).toBeUndefined();
  });

  it('leaves dependencies on other components unchanged', async () => {
    const { onReplace, fetchWorkloadInfo } = await renderContent();
    await selectComponent('payments');

    expect(screen.queryByLabelText(/Release line/)).not.toBeInTheDocument();
    await selectEndpoint('http');
    fireEvent.click(saveButton());

    expect(fetchWorkloadInfo).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: expect.objectContaining({ name: 'payments' }),
      }),
      undefined,
    );
    expect(onReplace).toHaveBeenCalledTimes(1);
    expect(onReplace.mock.calls[0][0]).not.toHaveProperty('releaseLine');
  });
});

describe('DependencyContent dependencies on agents', () => {
  async function selectAgent(target: string) {
    fireEvent.click(
      screen.getByRole('button', { name: /Add Agent Dependency/ }),
    );
    await enabled(/^Agent/);
    pick(/^Agent/, target);
  }

  // Opens the visibility menu and lists its options.
  const openVisibilities = () => {
    fireEvent.mouseDown(screen.getByLabelText(/^Visibility/));
    return within(screen.getByRole('listbox'))
      .getAllByRole('option')
      .map(o => o.textContent);
  };

  it("depends on an agent of the project, on an endpoint of the agent's workload", async () => {
    const { onReplace, fetchAgentWorkload } = await renderContent();
    await selectAgent('support-triage');

    // An agent has only its main line.
    expect(screen.queryByLabelText(/Release line/)).not.toBeInTheDocument();
    await enabled(/^Endpoint/);
    expect(fetchAgentWorkload).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'Agent',
        metadata: expect.objectContaining({ name: 'support-triage' }),
      }),
    );
    pick(/^Endpoint/, 'a2a');
    await enabled(/^Visibility/);
    // The Endpoint of the agent exposes it within the project only.
    expect(openVisibilities()).toEqual(['Project']);
    fireEvent.click(within(screen.getByRole('listbox')).getByText('Project'));
    fireEvent.click(saveButton());

    expect(onReplace).toHaveBeenCalledWith({
      project: PROJECT,
      agent: 'support-triage',
      name: 'a2a',
      visibility: 'project',
      envBindings: {},
    });
    expect(
      screen.getByRole('link', { name: 'support-triage' }),
    ).toHaveAttribute('href', '/catalog/default/agent/support-triage');
    expect(screen.getByText('Agent')).toBeInTheDocument();
  });

  it('depends on an agent of another project at namespace visibility only', async () => {
    await renderContent();
    fireEvent.click(
      screen.getByRole('button', { name: /Add Agent Dependency/ }),
    );
    await enabled(/^Project/);
    pick(/^Project/, 'billing');
    await enabled(/^Agent/);
    fireEvent.mouseDown(screen.getByLabelText(/^Agent/));
    // The agents of the project the dependency names.
    expect(
      within(screen.getByRole('listbox'))
        .getAllByRole('option')
        .map(o => o.textContent),
    ).toEqual(['billing-agent']);
    fireEvent.click(
      within(screen.getByRole('listbox')).getByText('billing-agent'),
    );

    await enabled(/^Endpoint/);
    pick(/^Endpoint/, 'a2a');
    await enabled(/^Visibility/);
    expect(openVisibilities()).toEqual(['Namespace']);
  });

  it('shows a dependency on an agent that the workload has', async () => {
    const { fetchWorkloadInfo } = await renderContent([
      {
        agent: 'support-triage',
        name: 'a2a',
        visibility: 'project',
        envBindings: { address: 'TRIAGE_AGENT_URL' },
      },
    ]);

    expect(
      await screen.findByRole('link', { name: 'support-triage' }),
    ).toHaveAttribute('href', '/catalog/default/agent/support-triage');
    expect(screen.getByText('Agent')).toBeInTheDocument();
    expect(screen.queryByText('(no component)')).not.toBeInTheDocument();
    // An agent's endpoints never come from a component's workload.
    expect(fetchWorkloadInfo).not.toHaveBeenCalled();
  });
});
