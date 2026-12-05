import { fireEvent, render, screen, within } from '@testing-library/react';
import { AgentCardView } from './AgentCardView';
import { BILLING_CARD_V1, CARD_V03 } from './testFixtures';

jest.mock('@backstage/core-components', () => ({
  Link: ({ to, children }: any) => <a href={to}>{children}</a>,
}));

jest.mock('@openchoreo/backstage-design-system', () => ({
  JsonViewer: ({ value }: any) => (
    <pre data-testid="json">{JSON.stringify(value)}</pre>
  ),
}));

describe('AgentCardView', () => {
  it('shows the fields of an A2A 0.3 card', () => {
    render(<AgentCardView card={CARD_V03} />);

    expect(
      screen.getByRole('heading', { name: 'travel_agent' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Version 0.4.2')).toBeInTheDocument();
    expect(screen.getByText('A2A 0.3')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Acme' })).toHaveAttribute(
      'href',
      'https://acme.example',
    );
    // The main interface once, and the gRPC one.
    expect(
      screen.getAllByText('http://travel-agent.ns.svc.cluster.local:9999/'),
    ).toHaveLength(1);
    expect(screen.getByText('GRPC')).toBeInTheDocument();
    expect(
      screen.getByLabelText('Streaming: not supported'),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText('Push notifications: supported'),
    ).toBeInTheDocument();
    expect(screen.getByText('application/json')).toBeInTheDocument();
    expect(
      screen.getByText(': API key in header X-API-Key'),
    ).toBeInTheDocument();
    expect(screen.getByText(': HTTP bearer (JWT)')).toBeInTheDocument();

    const skill = screen.getByLabelText('Skill Plan a trip');
    expect(within(skill).getByText('plan_trip')).toBeInTheDocument();
    expect(within(skill).getByText('travel')).toBeInTheDocument();
    expect(
      within(skill).getByText('Plan a weekend in Kandy'),
    ).toBeInTheDocument();
    expect(
      within(skill).getByText('Takes text/plain and returns application/json'),
    ).toBeInTheDocument();
  });

  it('leaves out the rows an A2A 1.0 card does not fill', () => {
    render(<AgentCardView card={BILLING_CARD_V1} />);

    expect(screen.getByText('A2A 1.0')).toBeInTheDocument();
    expect(screen.queryByText('Provider')).not.toBeInTheDocument();
    expect(screen.queryByText('Security')).not.toBeInTheDocument();
    expect(screen.getByText('Skills (1)')).toBeInTheDocument();
  });

  it('shows a card URL that is not a web URL as text', () => {
    // The agent writes its own card, so a URL in it can be anything.
    // eslint-disable-next-line no-script-url
    const scriptUrl = 'javascript:alert(1)';
    render(
      <AgentCardView
        card={{
          ...BILLING_CARD_V1,
          provider: { organization: 'Acme', url: scriptUrl },
          documentationUrl: scriptUrl,
        }}
      />,
    );

    expect(screen.getByText('Acme')).toBeInTheDocument();
    expect(screen.getByText(scriptUrl)).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('switches to the card as JSON', () => {
    render(<AgentCardView card={BILLING_CARD_V1} />);

    fireEvent.click(screen.getByRole('button', { name: 'JSON' }));

    expect(screen.getByTestId('json')).toHaveTextContent(
      '"name":"billing_agent"',
    );
    expect(screen.queryByText('Skills (1)')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Details' }));
    expect(screen.getByText('Skills (1)')).toBeInTheDocument();
  });
});
