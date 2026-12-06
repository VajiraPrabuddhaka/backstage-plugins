---
'@openchoreo/backstage-plugin': minor
'@openchoreo/backstage-plugin-backend': minor
'@openchoreo/backstage-plugin-react': minor
'@openchoreo/backstage-plugin-common': minor
'@openchoreo/backstage-plugin-catalog-backend-module': minor
---

Show and edit the dependencies of a workload on the endpoints of agents.

- **Cell Diagram:** a component or an agent whose workload depends on an
  endpoint of an agent has an edge to the agent's node, labeled
  `<agent>/<endpoint>`. An agent of another project is off the platform, as a
  component there is, so the namespace view links the two cells. The A2A tools
  of an agent take the same path.
- **Workload editor:** the Dependencies tab has an Add Agent Dependency
  button. Its row picks an agent of the selected project and an endpoint of
  the workload the agent runs, which the new `/agent-workload` route reads:
  the Agent's inline workload, or the Workload that its build writes. An agent
  has no release line. Project visibility needs the agent in the component's
  project, and namespace visibility needs an Endpoint that exposes the agent's
  endpoint at namespace visibility. A dependency on an agent shows the agent's
  name with an Agent chip and links to the agent's page, and the save dialog
  names it as `<agent> (agent)`.
- **Catalog:** a Component `dependsOn` each agent its workload depends on, as
  `agent:<namespace>/<name>`, so the relations of the Component show the agent
  and those of the agent show the Component. An agent provides no API
  entities, so it is never a `consumesApis` ref, and the event path no longer
  looks up a workload for it.
- **Agent views:** a model endpoint of an agent release that names an agent
  shows the agent and links to it.

The common package adds `AgentWorkload`, the react package adds
`isAgentDependency` and `AgentOption`, and the client API adds
`fetchAgentWorkload`.
