---
'@openchoreo/backstage-plugin-catalog-backend-module': minor
'@openchoreo/backstage-plugin-common': minor
'@openchoreo/backstage-plugin-permission-backend-module-openchoreo-policy': minor
'@openchoreo/backstage-plugin-react': minor
'@openchoreo/backstage-plugin': minor
'@openchoreo/backstage-plugin-backend': minor
'@openchoreo/backstage-portal-app': minor
---

Ingest OpenChoreo Agents into the catalog. Agents, AgentTypes and
ClusterAgentTypes become catalog entities of their own kinds, kept current by
the periodic sync and by `agent`, `agenttype` and `clusteragenttype` events.
They are kinds of their own rather than Components, so an agent never picks up
a Component tab and its ref can't clash with a Component of the same name.

An Agent entity belongs to its project, is an instance of its
(Cluster)AgentType, and `dependsOn` what it calls: the components serving its
MCP servers, the agents it calls over A2A, the Endpoints it reaches a tool or
a model through, and its model Resources. It carries the `openchoreo.io/agent`,
`agent-uid`, `agent-type` and `agent-type-kind` annotations, its readiness, and
the source location and branch of the repository it builds from. Its owner
resolves as a Component's does.

An Endpoint that routes to an agent now has a `routesTo` relation to the
Agent, and an Endpoint an agent owns records it in
`openchoreo.io/endpoint-owner-agent`. The workload an agent's build writes no
longer logs a warning about a missing component.

Catalog visibility follows the OpenChoreo `agent:view`, `agenttype:view` and
`clusteragenttype:view` actions. Agents are scoped at project level, like
Endpoints. The catalog lists the new kinds with their own names, icons and
project filter, and the Definition tab reads them. AgentTypes and
ClusterAgentTypes are read-only there and can't be deleted from the portal, as
the API only reads them.
