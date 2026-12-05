---
'@openchoreo/backstage-plugin': minor
---

Add a Playground tab to Agent entities, to chat with an agent in one of the
environments where it has an A2A endpoint, through the A2A proxy of the
OpenChoreo API. It speaks A2A 1.0 (`SendMessage`, `GetTask`, `CancelTask`) or
A2A 0.3 (`message/send`, `tasks/get`, `tasks/cancel`), as the agent card says.

The proxy cannot hold a request open while an agent works, so a message is
sent without waiting, and the Playground reads its task every 1.5 seconds until
the task ends or asks for input, for up to 3 minutes. Each message shows the
state of its task as it changes, the time it has taken, and the reply of the
agent as Markdown, from the artifacts of the task or its status message. A
task can be canceled while it runs, and checked again after the Playground
stops waiting for it.

The next message continues the conversation, with the `contextId` of the last
task, and continues the task itself when it asked for input. New conversation
starts over, and nothing is stored: leaving the page forgets the conversation.
An inspector shows the raw JSON-RPC requests and responses, and reads a task by
its ID. JSON-RPC errors of the agent, a missing permission, an environment
without an A2A endpoint and an agent that cannot be reached each get their own
message.

Replies are rendered as CommonMark, so raw HTML in a reply shows as text, and
images in a reply are not loaded. The tab is gated by `openchoreo.agent.invoke`
in the environment. A Chat button on an environment of the Deploy tab, and
Open in Playground on the Connect tab, open it for that environment.
