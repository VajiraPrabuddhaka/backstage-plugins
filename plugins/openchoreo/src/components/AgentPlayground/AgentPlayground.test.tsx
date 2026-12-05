import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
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
  responseError,
  taskV1,
} from '../AgentA2A/testFixtures';
import { AgentPlayground } from './AgentPlayground';

const mockMarkdown = jest.fn();

jest.mock('@backstage/core-components', () => ({
  EmptyState: ({ title, description, action }: any) => (
    <div data-testid="empty-state">
      <span>{title}</span>
      <span>{description}</span>
      {action}
    </div>
  ),
  MarkdownContent: (props: any) => {
    mockMarkdown(props);
    return <div data-testid="markdown">{props.content}</div>;
  },
}));

jest.mock('@openchoreo/backstage-design-system', () => ({
  Card: ({ children }: any) => <div>{children}</div>,
  Skeleton: () => <div data-testid="skeleton" />,
  PageLoader: () => <div data-testid="page-loader" />,
  StatusBadge: ({ label, status }: any) => (
    <span data-testid="status">{label ?? status}</span>
  ),
  JsonViewer: ({ value }: any) => <pre>{JSON.stringify(value)}</pre>,
}));

const mockInvoke = { canInvoke: true, loading: false, deniedTooltip: '' };

jest.mock('@openchoreo/backstage-plugin-react', () => ({
  ...jest.requireActual('@openchoreo/backstage-plugin-react'),
  ForbiddenState: ({ title, message }: any) => (
    <div data-testid="forbidden">
      {title} {message}
    </div>
  ),
  useAgentInvokePermission: () => mockInvoke,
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

const A2A_ENDPOINT = {
  name: 'a2a',
  type: 'A2A',
  serviceURL: {
    scheme: 'http',
    host: 'billing-agent.dp-dev.svc.cluster.local',
    port: 8002,
  },
};

function deployed(name: string, endpoints: unknown[] = [A2A_ENDPOINT]) {
  return {
    name,
    resourceName: name.toLowerCase(),
    bindingName: `billing-agent-${name.toLowerCase()}`,
    status: 'Ready' as const,
    binding: bindingFixture({ endpoints: endpoints as any }),
  };
}

const ENVS: AgentDeployEnvironment[] = [
  deployed('Development'),
  deployed('Staging', []),
  { name: 'Production', resourceName: 'production' },
];

const ok = (result: unknown) => ({ jsonrpc: '2.0', id: 'r', result });

function mockClient(envs = ENVS) {
  return {
    fetchAgentEnvironmentInfo: jest.fn().mockResolvedValue(envs),
    fetchAgentCard: jest.fn().mockResolvedValue(BILLING_CARD_V1),
    invokeAgent: jest.fn(),
  };
}

function renderPlayground(client: ReturnType<typeof mockClient>, path = '/') {
  const Wrapper = createQueryWrapper([[openChoreoClientApiRef, client]]);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Wrapper>
        <EntityProvider entity={ENTITY}>
          <AgentPlayground />
        </EntityProvider>
      </Wrapper>
    </MemoryRouter>,
  );
}

async function send(text: string) {
  const box = await screen.findByRole('textbox', { name: 'Message' });
  fireEvent.change(box, { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
}

beforeEach(() => {
  mockInvoke.canInvoke = true;
  mockInvoke.loading = false;
  mockMarkdown.mockClear();
});

describe('AgentPlayground', () => {
  it('chats with the agent where it has an A2A endpoint', async () => {
    const client = mockClient();
    client.invokeAgent
      .mockResolvedValueOnce(
        ok({
          task: taskV1('TASK_STATE_COMPLETED', {
            answer: 'I help with **billing**.',
          }),
        }),
      )
      .mockResolvedValueOnce(
        ok({
          task: taskV1('TASK_STATE_COMPLETED', {
            answer: 'Only LAUNCH20.',
            id: 'task-2',
          }),
        }),
      );
    renderPlayground(client);

    expect(await screen.findByText('A2A 1.0')).toBeInTheDocument();
    expect(client.fetchAgentCard).toHaveBeenCalledWith(
      ENTITY,
      'billing-agent-development',
    );

    await send('In one sentence, what can you help with?');
    expect(
      await screen.findByText('I help with **billing**.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Completed')).toBeInTheDocument();
    // Markdown in CommonMark, so raw HTML stays text, and no images load.
    expect(mockMarkdown).toHaveBeenLastCalledWith(
      expect.objectContaining({
        dialect: 'common-mark',
        linkTarget: '_blank',
      }),
    );
    expect(
      mockMarkdown.mock.calls[0][0].transformImageUri('https://x/y.png'),
    ).toBe('');

    await send('Which coupon can you apply, and to which accounts?');
    expect(await screen.findByText('Only LAUNCH20.')).toBeInTheDocument();
    expect(client.invokeAgent).toHaveBeenCalledTimes(2);
    expect(client.invokeAgent.mock.calls[1][2].params.message.contextId).toBe(
      'ctx-1',
    );
    expect(screen.getByText('ctx-1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Inspector/ })).toHaveTextContent(
      '2 JSON-RPC calls',
    );
  });

  it('offers only the environments with an A2A endpoint', async () => {
    renderPlayground(mockClient());

    fireEvent.mouseDown(
      await screen.findByRole('button', { name: /Environment/ }),
    );
    const options = within(await screen.findByRole('listbox')).getAllByRole(
      'option',
    );
    expect(options.map(o => o.textContent)).toEqual([
      'Development',
      'StagingNo A2A endpoint yet',
      'ProductionNot deployed',
    ]);
    expect(options.map(o => o.getAttribute('aria-disabled'))).toEqual([
      'false',
      'true',
      'true',
    ]);
  });

  it('cancels a task that is still working', async () => {
    const client = mockClient();
    client.invokeAgent.mockImplementation(async (_e, _b, request) =>
      request.method === 'CancelTask'
        ? ok(taskV1('TASK_STATE_CANCELED'))
        : ok({ task: taskV1('TASK_STATE_WORKING') }),
    );
    renderPlayground(client);

    await send('A long question');
    expect(
      await screen.findByText('The agent is working on it'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(await screen.findByText('Canceled')).toBeInTheDocument();
    expect(client.invokeAgent.mock.calls.map(([, , r]) => r.method)).toEqual([
      'SendMessage',
      'CancelTask',
    ]);
  });

  it('shows a JSON-RPC error of the agent', async () => {
    const client = mockClient();
    client.invokeAgent.mockResolvedValueOnce({
      jsonrpc: '2.0',
      id: 'r',
      error: { code: -32602, message: 'message has no parts' },
    });
    renderPlayground(client);

    await send('Hello');

    expect(
      await screen.findByText('The agent answered with an error'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Invalid params (-32602): message has no parts'),
    ).toBeInTheDocument();
  });

  it('starts a new conversation', async () => {
    const client = mockClient();
    client.invokeAgent.mockResolvedValue(
      ok({ task: taskV1('TASK_STATE_COMPLETED', { answer: 'Hi there' }) }),
    );
    renderPlayground(client);

    await send('Hello');
    expect(await screen.findByText('Hi there')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'New conversation' }));

    expect(screen.queryByText('Hi there')).not.toBeInTheDocument();
    expect(screen.queryByText('ctx-1')).not.toBeInTheDocument();
  });

  it('is closed without agent:invoke', async () => {
    mockInvoke.canInvoke = false;
    const client = mockClient();
    renderPlayground(client, '/?env=development');

    expect(await screen.findByTestId('forbidden')).toHaveTextContent(
      'No permission to invoke the agent',
    );
    expect(client.fetchAgentCard).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('textbox', { name: 'Message' }),
    ).not.toBeInTheDocument();
  });

  it('says why it cannot talk to the agent when its card cannot be read', async () => {
    const client = mockClient();
    client.fetchAgentCard.mockRejectedValue(
      await responseError(
        502,
        'The agent is unreachable: the agent could not be reached',
      ),
    );
    renderPlayground(client);

    expect(
      await screen.findByText('The agent is unreachable'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('textbox', { name: 'Message' }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(client.fetchAgentCard).toHaveBeenCalledTimes(2));
  });

  it('says when the agent has no A2A endpoint anywhere', async () => {
    renderPlayground(mockClient([deployed('Development', []), ENVS[2]]));

    expect(
      await screen.findByText('Nowhere to chat with the agent yet'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Go to Deploy' }),
    ).toHaveAttribute(
      'href',
      '/catalog/default/agent/billing-agent/environments',
    );
  });
});
