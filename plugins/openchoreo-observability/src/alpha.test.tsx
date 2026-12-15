import type { Entity } from '@backstage/catalog-model';
import { createExtensionTester } from '@backstage/frontend-test-utils';
import { EntityContentBlueprint } from '@backstage/plugin-catalog-react/alpha';
import observabilityPlugin, {
  LogRowActionBlueprint,
  logRowActionRendererApiRef,
} from './alpha';

function managedEntityOfKind(kind: string): Entity {
  return {
    apiVersion: 'backstage.io/v1alpha1',
    kind,
    metadata: { name: 'x', labels: { 'openchoreo.io/managed': 'true' } },
  };
}

/** The filter of one of the plugin's entity tabs. */
function entityTabFilter(
  name: 'runtime-logs' | 'runtime-events' | 'metrics',
): (entity: Entity) => boolean {
  const filter = createExtensionTester(
    observabilityPlugin.getExtension(
      `entity-content:openchoreo-observability/${name}`,
    ),
  ).get(EntityContentBlueprint.dataRefs.filterFunction);
  if (!filter) throw new Error(`The ${name} tab has no filter`);
  return filter;
}

describe('openchoreo-observability alpha plugin', () => {
  it('registers under the openchoreo-observability plugin id', () => {
    expect((observabilityPlugin as any).id).toBe('openchoreo-observability');
  });

  it('re-exports the LogRowActionBlueprint and renderer api ref', () => {
    expect(LogRowActionBlueprint).toBeDefined();
    expect(LogRowActionBlueprint.dataRefs.renderer).toBeDefined();
    expect(logRowActionRendererApiRef.id).toBe(
      'plugin.openchoreo-observability.log-row-action-renderer',
    );
  });

  it('exposes the expected blueprint extensions', () => {
    const extensions = (observabilityPlugin as any).extensions as Array<{
      id: string;
    }>;
    expect(Array.isArray(extensions)).toBe(true);

    const ids = extensions.map(e => e.id);
    const plugin = 'openchoreo-observability';
    for (const expected of [
      // backend client apis
      `api:${plugin}/observability`,
      // self-contained response-cache provider
      `plugin-wrapper:${plugin}/query-provider`,
      `api:${plugin}/rca-agent`,
      `api:${plugin}/finops-agent`,
      // host-injection registry
      `api:${plugin}/log-row-action-renderer`,
      // component-page entity tabs
      `entity-content:${plugin}/runtime-logs`,
      `entity-content:${plugin}/runtime-events`,
      `entity-content:${plugin}/metrics`,
      `entity-content:${plugin}/alerts`,
      `entity-content:${plugin}/wirelogs`,
      // system-page entity tabs
      `entity-content:${plugin}/project-runtime-logs`,
      `entity-content:${plugin}/traces`,
      `entity-content:${plugin}/project-incidents`,
      `entity-content:${plugin}/rca-reports`,
      `entity-content:${plugin}/project-cost-analysis`,
      // sidebar pages
      `page:${plugin}/cost-insights`,
      `page:${plugin}/delivery-insights`,
      // overview cards
      `entity-card:${plugin}/cost-insights-summary`,
      // Logs tab of the Platform section, attached to platform-engineer-core's page
      `sub-page:${plugin}/platform-logs`,
    ]) {
      expect(ids).toContain(expected);
    }
  });

  // The attach point is a bare extension-id string with no compile-time check, and a
  // wrong one fails silently — the node is collected as an orphan and the tab simply
  // never appears. Pin it.
  it('attaches the platform logs tab to the platform-engineer-core page', () => {
    const extensions = (observabilityPlugin as any).extensions as Array<{
      id: string;
      attachTo: { id: string; input: string };
    }>;

    const logsTab = extensions.find(
      e => e.id === 'sub-page:openchoreo-observability/platform-logs',
    );

    expect(logsTab?.attachTo).toEqual({
      id: 'page:platform-engineer-core/platform-overview',
      input: 'pages',
    });
  });

  it.each(['runtime-logs', 'runtime-events'] as const)(
    'shows the %s tab on Component, Resource and Agent pages',
    name => {
      const matches = entityTabFilter(name);

      for (const kind of ['Component', 'Resource', 'Agent']) {
        expect(matches(managedEntityOfKind(kind))).toBe(true);
      }
      expect(matches(managedEntityOfKind('System'))).toBe(false);
    },
  );

  // The observer has no agent scope for metrics, and the Metrics page would
  // query the whole project for an agent.
  it('keeps the Metrics tab off Agent pages', () => {
    const matches = entityTabFilter('metrics');

    expect(matches(managedEntityOfKind('Component'))).toBe(true);
    expect(matches(managedEntityOfKind('Resource'))).toBe(true);
    expect(matches(managedEntityOfKind('Agent'))).toBe(false);
  });
});
