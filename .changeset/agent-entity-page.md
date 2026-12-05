---
'@openchoreo/backstage-plugin': minor
'@openchoreo/backstage-plugin-backend': minor
'@openchoreo/backstage-plugin-common': minor
'@openchoreo/backstage-design-system': minor
---

Add an Agent entity page. Its Overview shows what is special about an agent:

- **Agent:** the (Cluster)AgentType that runs it, its project, whether it is
  ready (and why not), whether new releases deploy on their own, the
  repository and workflow it is built from, its latest release, and where its
  system prompt comes from.
- **Wiring:** per environment it is deployed to, the release it runs and its
  image, then each model Resource, MCP server (with the tools the agent may
  use) and A2A peer of that release, with the address the binding resolved for
  it or the reason it has not yet. Each target links to its catalog entity.
- **System Prompt:** the prompt frozen in the release bound to the first
  environment, collapsed when long, with a copy button.
- **Workspace:** each workspace volume with its type and parameters, such as
  the image a skill is pulled from.

The Definition tab shows the Agent's YAML. AgentTypes and ClusterAgentTypes
get an Overview with their workload type, the objects they render and the
agents that use them. Agents get their own color in the relation graphs.

New backend routes read an agent's live state for the page: `agent`,
`agent-releases`, `agent-release` and `agent-release-bindings`, with matching
client methods. The common package exports the `AgentResource`,
`AgentReleaseResource` and `AgentReleaseBindingResource` types.
