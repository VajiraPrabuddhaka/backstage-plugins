---
'@openchoreo/openchoreo-client-node': minor
---

Sync the agent search scope of the observability API spec from openchoreo
`c352f4fdf`.

- **Agent scope:** the logs and events queries take an `AgentSearchScope`
  (`namespace`, `project`, `agent`, `environment`) in their `searchScope`. A
  scope that names an `agent` is an agent scope.
- **Agent metadata:** log and event entries gain `agentName` and `agentUid`,
  which the observer sets for agent-scoped queries.

Metrics and traces have no agent scope.
