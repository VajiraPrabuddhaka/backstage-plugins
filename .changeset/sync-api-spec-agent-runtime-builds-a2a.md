---
'@openchoreo/openchoreo-client-node': minor
---

Sync the OpenChoreo API spec to openchoreo `60865254e`.

- **Agent runtime:** the client gains the `k8sresources/tree`, `events` and
  `logs` routes of an AgentReleaseBinding, which answer as the ReleaseBinding
  ones do.
- **Agent builds:** the client gains `GET` and `POST`
  `agents/{agentName}/workflowruns`, to list the build runs of an agent and to
  start one from its `spec.workflow`.
- **A2A proxy:** the client gains the `a2a/agent-card` and `a2a` routes of an
  AgentReleaseBinding, which read the agent card of an agent and forward one
  A2A JSON-RPC request to it, and the `BAD_GATEWAY` error code with its 502
  response.
