---
'@openchoreo/backstage-plugin': minor
'@openchoreo/backstage-plugin-backend': minor
'@openchoreo/backstage-plugin-common': minor
'@openchoreo/backstage-plugin-react': minor
---

Add backend routes and client methods that talk to an agent over A2A, through
the A2A proxy of the OpenChoreo API. They are what the agent card view and the
Playground of an Agent build on:

- `GET agent-card` returns the A2A agent card that the agent serves in the
  environment of one of its bindings.
- `POST agent-a2a` sends one A2A JSON-RPC request to the agent, and returns the
  JSON-RPC response of the agent as it is, a JSON-RPC error included. The
  caller names the namespace and the binding only, and only the members of a
  JSON-RPC request go on to the API.

Both call the API with the user's token. When the agent cannot be reached, or
answers with an HTTP error, the API answers 502 with the code `BAD_GATEWAY`.
The routes then answer 502 with an `AgentUnreachableError` that says the agent
is unreachable, so the views can tell an agent that is down from a failing
request. The client gains matching `fetchAgentCard` and `invokeAgent` methods.

A new `openchoreo.agent.invoke` permission maps to the `agent:invoke` action on
the agent's project. The new `useAgentInvokePermission` hook checks it per
environment, as the API checks the action with the environment of the binding.
