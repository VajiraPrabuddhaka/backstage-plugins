---
'@openchoreo/openchoreo-client-node': minor
'@openchoreo/backstage-plugin-common': minor
---

Sync the OpenChoreo API spec to openchoreo `b356c4a50`.

- **Workloads:** a Workload can depend on an endpoint of an Agent.
  `WorkloadConnection` gains `agent`, and its `component` is optional, as
  exactly one of the two is set. The `Dependency` type of the workload editor
  follows it.
- **Release bindings:** `ResolvedConnection` and `PendingConnection` gain
  `agent`, and their `component` is optional, so a binding can report a
  connection to an agent.
