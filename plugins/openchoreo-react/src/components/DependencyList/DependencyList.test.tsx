import { useState } from 'react';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { Dependency } from '@openchoreo/backstage-plugin-common';
import { useDependencyEditBuffer } from '../../hooks/useDependencyEditBuffer';
import { DependencyList, type DependencyListProps } from './DependencyList';

const Harness = ({
  onReplace,
  ...props
}: Partial<DependencyListProps> & { onReplace?: jest.Mock }) => {
  const [dependencies, setDependencies] = useState<Dependency[]>([]);
  const remove = (index: number) =>
    setDependencies(prev => prev.filter((_, i) => i !== index));
  const editBuffer = useDependencyEditBuffer({
    dependencies,
    onDependencyReplace: (index, dependency) => {
      onReplace?.(dependency);
      setDependencies(prev =>
        prev.map((d, i) => (i === index ? dependency : d)),
      );
    },
    onRemoveDependency: remove,
    defaultProject: 'support-desk',
  });
  return (
    <DependencyList
      dependencies={dependencies}
      disabled={false}
      editBuffer={editBuffer}
      onRemoveDependency={remove}
      onAddDependency={() => {
        setDependencies(prev => [
          ...prev,
          { component: '', name: '', visibility: 'project' },
        ]);
        return dependencies.length;
      }}
      getProjects={() => [{ name: 'support-desk' }]}
      getComponents={() => [{ name: 'gitea', projectName: 'support-desk' }]}
      getEndpoints={() => [{ name: 'a2a' }]}
      onProjectChange={() => {}}
      onComponentChange={() => {}}
      onEndpointChange={() => {}}
      getAvailableVisibilities={() => ['project']}
      {...props}
    />
  );
};

const agents = [{ name: 'support-triage', projectName: 'support-desk' }];

// Picks an option, and waits for its menu to close.
async function pick(label: RegExp, option: string) {
  fireEvent.mouseDown(screen.getByLabelText(label));
  fireEvent.click(within(screen.getByRole('listbox')).getByText(option));
  await waitFor(() =>
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument(),
  );
}

describe('DependencyList dependencies on agents', () => {
  it('offers no agent dependency without the agents of a project', () => {
    render(<Harness />);

    expect(
      screen.getByRole('button', { name: /Add Component Dependency/ }),
    ).toBeEnabled();
    expect(
      screen.queryByRole('button', { name: /Add Agent Dependency/ }),
    ).not.toBeInTheDocument();
  });

  it('needs an agent to depend on', () => {
    render(<Harness getAgents={() => []} hasAgents={false} />);

    expect(
      screen.getByRole('button', { name: /Add Agent Dependency/ }),
    ).toBeDisabled();
  });

  it('adds a dependency on an agent of the project', async () => {
    const onReplace = jest.fn();
    const onAgentChange = jest.fn();
    render(
      <Harness
        onReplace={onReplace}
        getAgents={() => agents}
        onAgentChange={onAgentChange}
      />,
    );

    fireEvent.click(
      screen.getByRole('button', { name: /Add Agent Dependency/ }),
    );
    expect(screen.queryByLabelText(/^Component/)).not.toBeInTheDocument();
    await pick(/^Agent/, 'support-triage');
    await pick(/^Endpoint/, 'a2a');
    await pick(/^Visibility/, 'Project');
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(onAgentChange).toHaveBeenCalledWith(0, 'support-triage');
    expect(onReplace).toHaveBeenCalledWith({
      project: 'support-desk',
      agent: 'support-triage',
      name: 'a2a',
      visibility: 'project',
      envBindings: {},
    });
    expect(screen.getByText('support-triage')).toBeInTheDocument();
    expect(screen.getByText('Agent')).toBeInTheDocument();
  });

  it('clears the agent, not a component, when the project changes', async () => {
    render(
      <Harness
        getProjects={() => [{ name: 'support-desk' }, { name: 'billing' }]}
        getAgents={() => agents}
      />,
    );

    fireEvent.click(
      screen.getByRole('button', { name: /Add Agent Dependency/ }),
    );
    await pick(/^Agent/, 'support-triage');
    await pick(/^Project/, 'billing');

    // Still a row for an agent, with none picked.
    expect(screen.getByLabelText(/^Agent/)).not.toHaveTextContent(
      'support-triage',
    );
    expect(screen.getByLabelText(/^Endpoint/)).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.queryByLabelText(/^Component/)).not.toBeInTheDocument();
  });
});
