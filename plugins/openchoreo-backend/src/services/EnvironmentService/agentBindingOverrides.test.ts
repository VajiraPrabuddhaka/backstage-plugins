import { InputError } from '@backstage/errors';
import {
  agentOverridesFrom,
  hasAgentOverrides,
  normalizeAgentOverrides,
  sameAgentOverrides,
  withAgentOverrides,
} from './agentBindingOverrides';

describe('normalizeAgentOverrides', () => {
  it('leaves out the overrides that are empty', () => {
    expect(
      normalizeAgentOverrides({
        agentTypeEnvironmentConfigs: {},
        traitEnvironmentConfigs: { cache: {}, scratch: { size: '1Gi' } },
        workloadOverrides: { container: { env: [], files: [] } },
      }),
    ).toEqual({ traitEnvironmentConfigs: { scratch: { size: '1Gi' } } });
    expect(normalizeAgentOverrides(undefined)).toEqual({});
  });

  it('keeps the values inside the environment configs as they are', () => {
    const overrides = {
      agentTypeEnvironmentConfigs: { replicas: 0, allowedOrigins: [] },
      workloadOverrides: {
        container: { env: [{ key: 'LOG_LEVEL', value: '' }], files: [] },
      },
    };

    expect(normalizeAgentOverrides(overrides)).toEqual({
      agentTypeEnvironmentConfigs: { replicas: 0, allowedOrigins: [] },
      workloadOverrides: {
        container: { env: [{ key: 'LOG_LEVEL', value: '' }] },
      },
    });
  });
});

describe('sameAgentOverrides', () => {
  it('compares the values, not how empty overrides are written', () => {
    expect(
      sameAgentOverrides(
        { workloadOverrides: { container: {} } },
        { agentTypeEnvironmentConfigs: {} },
      ),
    ).toBe(true);
    expect(
      sameAgentOverrides(
        {
          agentTypeEnvironmentConfigs: {
            replicas: 2,
            imagePullPolicy: 'Never',
          },
        },
        {
          agentTypeEnvironmentConfigs: {
            imagePullPolicy: 'Never',
            replicas: 2,
          },
        },
      ),
    ).toBe(true);
    expect(
      sameAgentOverrides(
        { agentTypeEnvironmentConfigs: { replicas: 2 } },
        { agentTypeEnvironmentConfigs: { replicas: 3 } },
      ),
    ).toBe(false);
  });
});

describe('withAgentOverrides', () => {
  it('replaces the overrides of a spec and clears the empty ones', () => {
    const spec = {
      environment: 'development',
      releaseName: 'billing-agent-76bf665467',
      agentTypeEnvironmentConfigs: { replicas: 2 },
      workloadOverrides: { container: { env: [{ key: 'A', value: '1' }] } },
    };

    expect(
      withAgentOverrides(spec, {
        agentTypeEnvironmentConfigs: {},
        workloadOverrides: { container: { env: [{ key: 'B', value: '2' }] } },
      }),
    ).toEqual({
      environment: 'development',
      releaseName: 'billing-agent-76bf665467',
      workloadOverrides: { container: { env: [{ key: 'B', value: '2' }] } },
    });
  });
});

describe('agentOverridesFrom', () => {
  it('picks the three overrides of a request body', () => {
    const body = {
      environment: 'development',
      agentTypeEnvironmentConfigs: { replicas: 2 },
      workloadOverrides: { container: {} },
    };

    expect(hasAgentOverrides(body)).toBe(true);
    expect(agentOverridesFrom(body, 'request body')).toEqual({
      agentTypeEnvironmentConfigs: { replicas: 2 },
      workloadOverrides: { container: {} },
    });
    expect(hasAgentOverrides({ environment: 'development' })).toBe(false);
    expect(agentOverridesFrom({}, 'expectedOverrides')).toEqual({});
    expect(agentOverridesFrom(undefined, 'expectedOverrides')).toBeUndefined();
  });

  it('rejects overrides that are not objects', () => {
    expect(() =>
      agentOverridesFrom({ workloadOverrides: [] }, 'request body'),
    ).toThrow(InputError);
    expect(() => agentOverridesFrom('none', 'expectedOverrides')).toThrow(
      'expectedOverrides must be an object',
    );
  });
});
