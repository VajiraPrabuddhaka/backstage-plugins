import { renderHook } from '@testing-library/react';
import { openchoreoAgentInvokePermission } from '@openchoreo/backstage-plugin-common';
import { useAgentInvokePermission } from './useAgentInvokePermission';

const mockEnvScoped = jest.fn();

jest.mock('./useEnvScopedPermission', () => ({
  useEnvScopedPermission: (options: unknown) => mockEnvScoped(options),
}));

jest.mock('@backstage/plugin-catalog-react', () => ({
  useEntity: () => ({
    entity: {
      apiVersion: 'backstage.io/v1alpha1',
      kind: 'Agent',
      metadata: { name: 'billing-agent', namespace: 'default' },
    },
  }),
}));

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useAgentInvokePermission', () => {
  it('checks agent:invoke on the agent in the environment', () => {
    mockEnvScoped.mockReturnValue({ allowed: true, loading: false });

    const { result } = renderHook(() =>
      useAgentInvokePermission('development'),
    );

    expect(result.current).toEqual({
      canInvoke: true,
      loading: false,
      deniedTooltip: '',
    });
    expect(mockEnvScoped).toHaveBeenCalledWith({
      permission: openchoreoAgentInvokePermission,
      resourceRef: 'agent:default/billing-agent',
      environment: 'development',
    });
  });

  it('names the environment when it is denied', () => {
    mockEnvScoped.mockReturnValue({ allowed: false, loading: false });

    const { result } = renderHook(() =>
      useAgentInvokePermission('development'),
    );

    expect(result.current.canInvoke).toBe(false);
    expect(result.current.deniedTooltip).toBe(
      'You do not have permission to invoke this agent in development',
    );
  });

  it('has no tooltip while the check runs', () => {
    mockEnvScoped.mockReturnValue({ allowed: false, loading: true });

    const { result } = renderHook(() => useAgentInvokePermission());

    expect(result.current.loading).toBe(true);
    expect(result.current.deniedTooltip).toBe('');
  });
});
