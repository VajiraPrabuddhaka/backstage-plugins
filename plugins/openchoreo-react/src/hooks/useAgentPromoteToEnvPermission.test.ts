import { renderHook } from '@testing-library/react';
import { useAgentPromoteToEnvPermission } from './useAgentPromoteToEnvPermission';

const mockCreate = jest.fn();
const mockUpdate = jest.fn();

jest.mock('./useAgentReleaseBindingCreatePermission', () => ({
  useAgentReleaseBindingCreatePermission: (env?: string) => mockCreate(env),
}));
jest.mock('./useAgentReleaseBindingUpdatePermission', () => ({
  useAgentReleaseBindingUpdatePermission: (env?: string) => mockUpdate(env),
}));

const allow = { loading: false, deniedTooltip: '' };

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useAgentPromoteToEnvPermission', () => {
  it('allows when both create and update are allowed in the target env', () => {
    mockCreate.mockReturnValue({ ...allow, canCreate: true });
    mockUpdate.mockReturnValue({ ...allow, canUpdate: true });

    const { result } = renderHook(() =>
      useAgentPromoteToEnvPermission('staging'),
    );

    expect(result.current).toEqual({
      canPromote: true,
      loading: false,
      deniedTooltip: '',
    });
    expect(mockCreate).toHaveBeenCalledWith('staging');
    expect(mockUpdate).toHaveBeenCalledWith('staging');
  });

  it('surfaces the tooltip of the half that is denied', () => {
    mockCreate.mockReturnValue({ ...allow, canCreate: true });
    mockUpdate.mockReturnValue({
      canUpdate: false,
      loading: false,
      deniedTooltip: 'no update in staging',
    });

    const { result } = renderHook(() =>
      useAgentPromoteToEnvPermission('staging'),
    );

    expect(result.current.canPromote).toBe(false);
    expect(result.current.deniedTooltip).toBe('no update in staging');
  });

  it('names the environment when both halves are denied', () => {
    mockCreate.mockReturnValue({
      canCreate: false,
      loading: false,
      deniedTooltip: 'x',
    });
    mockUpdate.mockReturnValue({
      canUpdate: false,
      loading: false,
      deniedTooltip: 'y',
    });

    const { result } = renderHook(() =>
      useAgentPromoteToEnvPermission('staging'),
    );

    expect(result.current.deniedTooltip).toBe(
      'You do not have permission to promote to staging',
    );
  });

  it('reports loading without a tooltip while either check runs', () => {
    mockCreate.mockReturnValue({
      canCreate: false,
      loading: true,
      deniedTooltip: '',
    });
    mockUpdate.mockReturnValue({ ...allow, canUpdate: true });

    const { result } = renderHook(() =>
      useAgentPromoteToEnvPermission('staging'),
    );

    expect(result.current.loading).toBe(true);
    expect(result.current.deniedTooltip).toBe('');
  });
});
