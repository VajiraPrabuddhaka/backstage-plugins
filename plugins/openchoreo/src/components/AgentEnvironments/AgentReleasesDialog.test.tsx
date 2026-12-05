import { fireEvent, render, screen, within } from '@testing-library/react';
import type { AgentReleaseResource } from '@openchoreo/backstage-plugin-common';
import { releaseFixture } from '../AgentOverview/testFixtures';
import { AgentReleasesDialog } from './AgentReleasesDialog';

jest.mock('@openchoreo/backstage-design-system', () => ({
  YamlViewer: () => <div data-testid="yaml-viewer" />,
}));

const mockUpdate = { canUpdate: true, loading: false, deniedTooltip: '' };
jest.mock('@openchoreo/backstage-plugin-react', () => ({
  YamlDiffViewer: () => <div data-testid="yaml-diff" />,
  useAgentPromoteToEnvPermission: () => ({
    canPromote: true,
    loading: false,
    deniedTooltip: '',
  }),
  useAgentReleaseBindingUpdatePermission: () => mockUpdate,
}));

function release(name: string, createdAt: string, image: string) {
  const r = releaseFixture({}, name);
  return {
    ...r,
    metadata: { ...r.metadata, creationTimestamp: createdAt },
    spec: { ...r.spec!, workload: { container: { image } } },
  } as AgentReleaseResource;
}

const NEW = 'support-triage-8bbc496dd';
const MID = 'support-triage-bcff8f7d8';
const OLD = 'support-triage-74b447574b';
const RELEASES = [
  release(NEW, '2026-12-05T10:02:56Z', 'registry/support-triage:v2'),
  release(MID, '2026-12-05T07:32:11Z', 'registry/support-triage:v1'),
  release(OLD, '2026-12-05T07:32:03Z', 'registry/support-triage:v1'),
];

function renderDialog(
  props: Partial<Parameters<typeof AgentReleasesDialog>[0]> = {},
) {
  const onConfirm = jest.fn();
  render(
    <AgentReleasesDialog
      open
      onClose={jest.fn()}
      releases={RELEASES}
      deployments={{ [NEW]: ['Development'] }}
      latestRelease={NEW}
      onConfirm={onConfirm}
      {...props}
    />,
  );
  return { onConfirm };
}

beforeEach(() => {
  mockUpdate.canUpdate = true;
});

describe('AgentReleasesDialog', () => {
  it('lists the releases newest first, with where each one runs', () => {
    renderDialog();

    const rows = screen.getAllByTestId(/^agent-release-row-/);
    expect(rows.map(r => r.getAttribute('data-testid'))).toEqual([
      `agent-release-row-${NEW}`,
      `agent-release-row-${MID}`,
      `agent-release-row-${OLD}`,
    ]);
    expect(within(rows[0]).getByText('Latest')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Development')).toBeInTheDocument();
    // Browsing has nothing to confirm.
    expect(screen.getAllByRole('button', { name: 'Close' })).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /Deploy to/ })).toBeNull();
  });

  it('compares a release with the one it opened on', () => {
    renderDialog({ initialRelease: NEW });

    fireEvent.click(screen.getByTestId(`agent-release-row-${MID}`));
    fireEvent.click(
      screen.getByRole('button', { name: 'Compare with another release' }),
    );

    const diff = screen.getByTestId('agent-release-diff');
    expect(within(diff).getByText(/the image changes/)).toBeInTheDocument();
    expect(
      within(diff).getByText('registry/support-triage:v1'),
    ).toBeInTheDocument();
    expect(
      within(diff).getByText('registry/support-triage:v2'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'YAML' }));
    expect(screen.getByTestId('yaml-diff')).toBeInTheDocument();
  });

  it('rolls an environment back to the release picked', () => {
    const { onConfirm } = renderDialog({
      target: {
        name: 'Development',
        resourceName: 'development',
        currentRelease: NEW,
      },
    });

    // The release the environment runs is highlighted, with nothing to do.
    expect(
      screen.getByRole('button', { name: 'Deploy to Development' }),
    ).toBeDisabled();
    expect(
      screen.getByText('Development already runs this release.'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByTestId(`agent-release-row-${OLD}`));
    expect(screen.getByTestId('agent-release-diff')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Roll back Development' }),
    );
    expect(onConfirm).toHaveBeenCalledWith(OLD);
  });

  it('does not move an environment auto deploy keeps on the latest release', () => {
    renderDialog({
      target: {
        name: 'Development',
        resourceName: 'development',
        currentRelease: NEW,
        lockedReason: 'Auto deploy keeps Development on the latest release.',
      },
    });

    fireEvent.click(screen.getByTestId(`agent-release-row-${OLD}`));
    expect(
      screen.getByRole('button', { name: 'Roll back Development' }),
    ).toBeDisabled();
    expect(
      screen.getByText('Auto deploy keeps Development on the latest release.'),
    ).toBeInTheDocument();
  });

  it('needs permission to change the release of the environment', () => {
    mockUpdate.canUpdate = false;
    renderDialog({
      target: {
        name: 'Development',
        resourceName: 'development',
        currentRelease: NEW,
      },
    });

    fireEvent.click(screen.getByTestId(`agent-release-row-${MID}`));
    expect(
      screen.getByRole('button', { name: 'Roll back Development' }),
    ).toBeDisabled();
  });
});
