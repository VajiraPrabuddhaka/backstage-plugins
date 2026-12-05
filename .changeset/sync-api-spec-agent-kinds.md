---
'@openchoreo/openchoreo-client-node': minor
'@openchoreo/backstage-plugin-common': patch
---

Sync the OpenChoreo API spec to openchoreo `2c1f1083`.

- **Agents:** the client gains the routes for Agents, AgentTypes,
  ClusterAgentTypes, AgentReleases and AgentReleaseBindings.
- **Workloads:** a Workload can belong to an Agent (`owner.agentName`), and
  `A2A` is a workload endpoint protocol. `WorkloadEndpointProtocol` accepts it,
  so workloads with an A2A endpoint type-check in the workload editor.
- **Endpoints:** an Endpoint can route to an Agent (`backendRefs[].agent`) and
  be owned by one (`owner.agentName`).
