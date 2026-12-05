---
'@openchoreo/backstage-plugin': minor
'@openchoreo/backstage-plugin-backend': minor
---

Show the runtime of an agent in each environment, as for a Component: View K8s
Artifacts on the Deploy tab, and on the menu of an environment tile, opens the
resource tree of the agent's binding there, with the events of each object and
the logs of its pods. A user without permission to view them gets the same
message as on a Component.

The agent views reuse the Component's tree, events and logs views. The
`resourcetree`, `resource-events` and `pod-logs` backend routes, and the
matching client methods, take an optional `bindingKind` (`ReleaseBinding` by
default, or `AgentReleaseBinding`), so a Component's ReleaseBinding and an
Agent's AgentReleaseBinding share them.
