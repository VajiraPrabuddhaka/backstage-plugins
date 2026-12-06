---
'@openchoreo/backstage-plugin': minor
'@openchoreo/backstage-plugin-backend': minor
'@openchoreo/cell-diagram': minor
---

Show the Agents of a project in its Cell Diagram, beside its Components. An
agent is drawn with a robot icon and serves the endpoints of its workload. Its
edges go to the components whose MCP servers it calls, to the agents it calls
over A2A, and to the Resources that provide its models, which share their node
with the components that use them. A tool or an agent in another project is
drawn outside the cell, as a dependency of a component on another project is.

An agent is exposed on the gateways that the visibility of the Endpoints
routing to it names, as its workload endpoints carry no visibility that its
type renders. Its menu opens the Overview, Deploy and Connect tabs of the Agent
page. Agents get no runtime observations yet, as the metrics query has no scope
for an agent, and a component that calls an agent has no edge to it, as a
Workload cannot declare a dependency on an agent.

The cell diagram package adds the `agent` component type with its icon, and a
`componentTypes` field on a menu item that limits it to the nodes of those
types.
