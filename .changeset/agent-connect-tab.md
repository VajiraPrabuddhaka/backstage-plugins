---
'@openchoreo/backstage-plugin': minor
---

Add a Connect tab to Agent entities, which shows how to reach an agent over
A2A. For each environment of the project's pipeline, it shows the following:

- The A2A URL of the agent, with a copy button and who can reach it. Only
  workloads of the same project in that environment can, as the network policy
  of the agent lets in traffic from the namespace of the project only.
- The URL of the agent card, `/.well-known/agent-card.json` on the same host
  and port.
- The Endpoints that route to the agent, with their URLs in the environment,
  as they are how other callers reach it.
- A curl command that sends the agent a message, with `SendMessage` for an
  A2A 1.0 agent and `message/send` for an A2A 0.3 one, as the agent card says.
- The agent card that the agent serves, read through the A2A proxy of the
  OpenChoreo API: its name, version, description and provider, its protocol
  and interfaces, capabilities, input and output modes, skills and security
  schemes, or the card as JSON.

Beside them, the tab shows the `tools.a2a` entry another Agent adds to call
this one. The tab says why when the agent has no A2A endpoint, when it is not
deployed to an environment, and when the card cannot be read: without
`openchoreo.agent.invoke`, with no A2A endpoint in the environment yet, or
with the agent unreachable.
