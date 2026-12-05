---
'@openchoreo/backstage-plugin-common': minor
'@openchoreo/backstage-plugin-react': minor
'@openchoreo/backstage-plugin-permission-backend-module-openchoreo-policy': minor
---

Add permissions for working with Agents:

- `openchoreo.agent.update` and `openchoreo.agent.delete` gate editing an
  Agent's definition and deleting it, through the OpenChoreo `agent:update`
  and `agent:delete` actions on its project.
- `openchoreo.agentreleasebinding.create`, `.update` and `.delete` gate
  deploying an agent to an environment, moving its binding to another release
  (promote or roll back) and removing it. They are scoped per environment
  through the new `useAgentReleaseBindingCreatePermission`,
  `useAgentReleaseBindingUpdatePermission`,
  `useAgentReleaseBindingDeletePermission` and
  `useAgentPromoteToEnvPermission` hooks.

AgentTypes are matched at namespace level only, like the other platform
types, and stay read-only in the Definition tab, as the API only reads them.
