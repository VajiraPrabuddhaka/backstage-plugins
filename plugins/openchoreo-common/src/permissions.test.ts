import {
  openchoreoProjectTypeCreatePermission,
  openchoreoProjectTypeUpdatePermission,
  openchoreoProjectTypeDeletePermission,
  openchoreoClusterProjectTypeCreatePermission,
  openchoreoClusterProjectTypeUpdatePermission,
  openchoreoClusterProjectTypeDeletePermission,
  openchoreoNotificationChannelCreatePermission,
  openchoreoNotificationChannelReadPermission,
  openchoreoNotificationChannelUpdatePermission,
  openchoreoNotificationChannelDeletePermission,
  openchoreoAgentUpdatePermission,
  openchoreoAgentDeletePermission,
  openchoreoAgentBuildPermission,
  openchoreoAgentViewBuildsPermission,
  openchoreoAgentInvokePermission,
  openchoreoAgentReleaseBindingCreatePermission,
  openchoreoAgentReleaseBindingUpdatePermission,
  openchoreoAgentReleaseBindingDeletePermission,
  openchoreoPermissions,
  OPENCHOREO_PERMISSION_TO_ACTION,
  OPENCHOREO_MANAGED_ENTITY_KINDS,
  CATALOG_KIND_TO_ACTION,
} from './permissions';

describe('ProjectType / ClusterProjectType permissions', () => {
  it('defines namespaced project-type permissions with the expected names and actions', () => {
    expect(openchoreoProjectTypeCreatePermission.name).toBe(
      'openchoreo.projecttype.create',
    );
    expect(openchoreoProjectTypeCreatePermission.attributes.action).toBe(
      'create',
    );
    expect(openchoreoProjectTypeUpdatePermission.name).toBe(
      'openchoreo.projecttype.update',
    );
    expect(openchoreoProjectTypeUpdatePermission.attributes.action).toBe(
      'update',
    );
    expect(openchoreoProjectTypeDeletePermission.name).toBe(
      'openchoreo.projecttype.delete',
    );
    expect(openchoreoProjectTypeDeletePermission.attributes.action).toBe(
      'delete',
    );
  });

  it('defines cluster project-type permissions with the expected names and actions', () => {
    expect(openchoreoClusterProjectTypeCreatePermission.name).toBe(
      'openchoreo.clusterprojecttype.create',
    );
    expect(openchoreoClusterProjectTypeUpdatePermission.name).toBe(
      'openchoreo.clusterprojecttype.update',
    );
    expect(openchoreoClusterProjectTypeDeletePermission.name).toBe(
      'openchoreo.clusterprojecttype.delete',
    );
  });

  it('registers all six project-type permissions in openchoreoPermissions', () => {
    const names = openchoreoPermissions.map(p => p.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'openchoreo.projecttype.create',
        'openchoreo.projecttype.update',
        'openchoreo.projecttype.delete',
        'openchoreo.clusterprojecttype.create',
        'openchoreo.clusterprojecttype.update',
        'openchoreo.clusterprojecttype.delete',
      ]),
    );
  });

  it('maps project-type permissions to their authz actions', () => {
    expect(
      OPENCHOREO_PERMISSION_TO_ACTION['openchoreo.projecttype.create'],
    ).toBe('projecttype:create');
    expect(
      OPENCHOREO_PERMISSION_TO_ACTION['openchoreo.projecttype.update'],
    ).toBe('projecttype:update');
    expect(
      OPENCHOREO_PERMISSION_TO_ACTION['openchoreo.projecttype.delete'],
    ).toBe('projecttype:delete');
    expect(
      OPENCHOREO_PERMISSION_TO_ACTION['openchoreo.clusterprojecttype.create'],
    ).toBe('clusterprojecttype:create');
    expect(
      OPENCHOREO_PERMISSION_TO_ACTION['openchoreo.clusterprojecttype.update'],
    ).toBe('clusterprojecttype:update');
    expect(
      OPENCHOREO_PERMISSION_TO_ACTION['openchoreo.clusterprojecttype.delete'],
    ).toBe('clusterprojecttype:delete');
  });

  it('lists ProjectType and ClusterProjectType as managed entity kinds', () => {
    expect(OPENCHOREO_MANAGED_ENTITY_KINDS).toEqual(
      expect.arrayContaining(['ProjectType', 'ClusterProjectType']),
    );
  });
});

describe('NotificationChannel permissions', () => {
  it('defines notification channel permissions with the expected names and actions', () => {
    expect(openchoreoNotificationChannelCreatePermission.name).toBe(
      'openchoreo.notificationchannel.create',
    );
    expect(openchoreoNotificationChannelReadPermission.name).toBe(
      'openchoreo.notificationchannel.read',
    );
    expect(openchoreoNotificationChannelUpdatePermission.name).toBe(
      'openchoreo.notificationchannel.update',
    );
    expect(openchoreoNotificationChannelDeletePermission.name).toBe(
      'openchoreo.notificationchannel.delete',
    );
  });

  it('registers all four notification channel permissions in openchoreoPermissions', () => {
    const names = openchoreoPermissions.map(p => p.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'openchoreo.notificationchannel.create',
        'openchoreo.notificationchannel.read',
        'openchoreo.notificationchannel.update',
        'openchoreo.notificationchannel.delete',
      ]),
    );
  });

  it('maps notification channel permissions to their authz actions', () => {
    expect(
      OPENCHOREO_PERMISSION_TO_ACTION['openchoreo.notificationchannel.create'],
    ).toBe('observabilityalertsnotificationchannel:create');
    expect(
      OPENCHOREO_PERMISSION_TO_ACTION['openchoreo.notificationchannel.read'],
    ).toBe('observabilityalertsnotificationchannel:view');
    expect(
      OPENCHOREO_PERMISSION_TO_ACTION['openchoreo.notificationchannel.update'],
    ).toBe('observabilityalertsnotificationchannel:update');
    expect(
      OPENCHOREO_PERMISSION_TO_ACTION['openchoreo.notificationchannel.delete'],
    ).toBe('observabilityalertsnotificationchannel:delete');
  });

  it('lists ObservabilityAlertsNotificationChannel as a managed entity kind', () => {
    expect(OPENCHOREO_MANAGED_ENTITY_KINDS).toEqual(
      expect.arrayContaining(['ObservabilityAlertsNotificationChannel']),
    );
  });

  it('bridges catalog.entity.read to the view action', () => {
    expect(
      CATALOG_KIND_TO_ACTION.observabilityalertsnotificationchannel[
        'catalog.entity.read'
      ],
    ).toBe('observabilityalertsnotificationchannel:view');
  });
});

describe('ReleaseLine catalog permissions', () => {
  it('lists ReleaseLine as a managed entity kind', () => {
    expect(OPENCHOREO_MANAGED_ENTITY_KINDS).toEqual(
      expect.arrayContaining(['ReleaseLine']),
    );
  });

  it('bridges catalog permissions to the component actions', () => {
    expect(CATALOG_KIND_TO_ACTION.releaseline).toEqual({
      'catalog.entity.read': 'component:view',
      'catalog.entity.delete': 'component:update',
      'catalog.entity.refresh': 'component:update',
    });
  });
});

describe('Agent permissions', () => {
  const agentPermissions = [
    openchoreoAgentUpdatePermission,
    openchoreoAgentDeletePermission,
    openchoreoAgentBuildPermission,
    openchoreoAgentViewBuildsPermission,
    openchoreoAgentInvokePermission,
    openchoreoAgentReleaseBindingCreatePermission,
    openchoreoAgentReleaseBindingUpdatePermission,
    openchoreoAgentReleaseBindingDeletePermission,
  ];

  it('defines resource-scoped agent and agent binding permissions', () => {
    expect(agentPermissions.map(p => [p.name, p.attributes.action])).toEqual([
      ['openchoreo.agent.update', 'update'],
      ['openchoreo.agent.delete', 'delete'],
      ['openchoreo.agent.build', 'update'],
      ['openchoreo.agent.viewbuilds', 'update'],
      ['openchoreo.agent.invoke', 'update'],
      ['openchoreo.agentreleasebinding.create', 'create'],
      ['openchoreo.agentreleasebinding.update', 'update'],
      ['openchoreo.agentreleasebinding.delete', 'delete'],
    ]);
    for (const permission of agentPermissions) {
      expect(permission).toHaveProperty(
        'resourceType',
        'openchoreo-namespaced-resource',
      );
    }
  });

  it('registers them and maps each to its OpenChoreo action', () => {
    const names = openchoreoPermissions.map(p => p.name);
    for (const permission of agentPermissions) {
      expect(names).toContain(permission.name);
    }
    expect(OPENCHOREO_PERMISSION_TO_ACTION).toMatchObject({
      'openchoreo.agent.update': 'agent:update',
      'openchoreo.agent.delete': 'agent:delete',
      // Builds of an agent are workflow runs, as a component's are.
      'openchoreo.agent.build': 'workflowrun:create',
      'openchoreo.agent.viewbuilds': 'workflowrun:view',
      // Reading the agent card and sending messages over A2A.
      'openchoreo.agent.invoke': 'agent:invoke',
      'openchoreo.agentreleasebinding.create': 'agentreleasebinding:create',
      'openchoreo.agentreleasebinding.update': 'agentreleasebinding:update',
      'openchoreo.agentreleasebinding.delete': 'agentreleasebinding:delete',
    });
  });

  it('lists the agent kinds as managed and bridges their catalog permissions', () => {
    expect(OPENCHOREO_MANAGED_ENTITY_KINDS).toEqual(
      expect.arrayContaining(['Agent', 'AgentType', 'ClusterAgentType']),
    );
    expect(CATALOG_KIND_TO_ACTION.agent).toEqual({
      'catalog.entity.read': 'agent:view',
      'catalog.entity.delete': 'agent:delete',
      'catalog.entity.refresh': 'agent:update',
    });
    expect(CATALOG_KIND_TO_ACTION.agenttype).toEqual({
      'catalog.entity.read': 'agenttype:view',
    });
    expect(CATALOG_KIND_TO_ACTION.clusteragenttype).toEqual({
      'catalog.entity.read': 'clusteragenttype:view',
    });
  });
});
