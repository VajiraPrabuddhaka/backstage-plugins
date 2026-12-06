import { fireEvent, render, screen, within } from '@testing-library/react';
import { renderInTestApp } from '@backstage/test-utils';
import { entityRouteRef } from '@backstage/plugin-catalog-react';
import type { Dependency } from '@openchoreo/backstage-plugin-common';
import {
  DependencyEditor,
  isAgentDependency,
  type DependencyEditorProps,
} from './DependencyEditor';

const noop = () => {};

function editor(
  dependency: Dependency,
  props: Partial<DependencyEditorProps> = {},
) {
  return (
    <DependencyEditor
      index={0}
      dependency={dependency}
      isEditing={false}
      onEdit={noop}
      onApply={noop}
      onCancel={noop}
      onRemove={noop}
      projects={[]}
      components={[]}
      endpoints={[]}
      onProjectChange={noop}
      onComponentChange={noop}
      onEndpointChange={noop}
      availableVisibilities={['project']}
      onVisibilityChange={noop}
      onEnvBindingChange={noop}
      {...props}
    />
  );
}

function renderEditor(
  dependency: Dependency,
  props: Partial<DependencyEditorProps> = {},
) {
  return render(editor(dependency, props));
}

const renderReadOnly = (dependency: Dependency) => renderEditor(dependency);

describe('DependencyEditor read-only row', () => {
  it('renders a Component type chip alongside the dependency name', () => {
    renderReadOnly({
      project: 'default',
      component: 'payments-svc',
      name: 'orders',
      visibility: 'project',
      envBindings: { address: 'PAYMENTS_ADDR' },
    });

    expect(screen.getByText('Component')).toBeInTheDocument();
    expect(screen.getByText('payments-svc')).toBeInTheDocument();
  });
});

describe('DependencyEditor release line', () => {
  const dependency: Dependency = {
    project: 'default',
    component: 'payments-svc',
    name: 'orders',
    visibility: 'project',
  };
  const endpoints = [{ name: 'orders' }];

  it('shows the release line in the read-only row', () => {
    renderReadOnly({ ...dependency, releaseLine: 'v2' });

    expect(screen.getByText('Release line: v2')).toBeInTheDocument();
  });

  it('omits the release line chip when none is set', () => {
    renderReadOnly(dependency);

    expect(screen.queryByText(/Release line/)).not.toBeInTheDocument();
  });

  it('hides the release line select when the target has no release lines', () => {
    renderEditor(dependency, { isEditing: true, endpoints });

    expect(screen.queryByLabelText(/Release line/)).not.toBeInTheDocument();
  });

  it('lists the target release lines and reports the selection', () => {
    const onReleaseLineChange = jest.fn();
    renderEditor(dependency, {
      isEditing: true,
      endpoints,
      releaseLines: [{ name: 'v1' }, { name: 'v2' }],
      onReleaseLineChange,
    });

    fireEvent.mouseDown(screen.getByLabelText(/Release line/));
    const listbox = within(screen.getByRole('listbox'));
    expect(listbox.getByText('v1')).toBeInTheDocument();
    fireEvent.click(listbox.getByText('v2'));

    expect(onReleaseLineChange).toHaveBeenCalledWith('v2');
  });
});

describe('DependencyEditor on an agent', () => {
  const dependency: Dependency = {
    agent: 'support-triage',
    name: 'a2a',
    visibility: 'project',
    envBindings: { address: 'TRIAGE_AGENT_URL' },
  };

  it('tells a dependency on an agent from one on a component', () => {
    expect(isAgentDependency(dependency)).toBe(true);
    // A new row for an agent, before one is picked.
    expect(isAgentDependency({ agent: '' })).toBe(true);
    expect(isAgentDependency({ component: 'gitea' } as Dependency)).toBe(false);
  });

  it('reads as an agent and links to the page of the agent', async () => {
    await renderInTestApp(editor(dependency, { entityNamespace: 'default' }), {
      mountedRoutes: { '/catalog/:namespace/:kind/:name': entityRouteRef },
    });

    expect(screen.getByText('Agent')).toBeInTheDocument();
    expect(screen.queryByText('Component')).not.toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'support-triage' }),
    ).toHaveAttribute('href', '/catalog/default/agent/support-triage');
    expect(
      screen.getByText('support-triage → a2a → [project]'),
    ).toBeInTheDocument();
  });

  it('names the agent without a link when the namespace is unknown', () => {
    renderReadOnly(dependency);

    expect(screen.getByText('support-triage')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('names a row for an agent that has none picked yet', () => {
    renderReadOnly({ agent: '', name: '', visibility: 'project' });

    expect(screen.getByText('(no agent)')).toBeInTheDocument();
    expect(screen.getByText('Agent')).toBeInTheDocument();
  });

  it('picks the agent from those of the project, with no release line', () => {
    const onAgentChange = jest.fn();
    renderEditor(
      { ...dependency, project: 'support-desk', agent: '', name: '' },
      {
        isEditing: true,
        agents: [
          { name: 'support-triage', projectName: 'support-desk' },
          { name: 'billing-agent', projectName: 'support-desk' },
        ],
        onAgentChange,
        releaseLines: [{ name: 'v1' }],
      },
    );

    expect(screen.queryByLabelText(/^Component/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Release line/)).not.toBeInTheDocument();
    // The endpoint waits for an agent.
    expect(screen.getByLabelText(/^Endpoint/)).toHaveAttribute(
      'aria-disabled',
      'true',
    );

    fireEvent.mouseDown(screen.getByLabelText(/^Agent/));
    const listbox = within(screen.getByRole('listbox'));
    expect(listbox.getAllByRole('option').map(o => o.textContent)).toEqual([
      'support-triage',
      'billing-agent',
    ]);
    fireEvent.click(listbox.getByText('billing-agent'));

    expect(onAgentChange).toHaveBeenCalledWith('billing-agent');
  });
});
