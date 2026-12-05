---
'@openchoreo/backstage-plugin': minor
'@openchoreo/backstage-plugin-backend': minor
---

Add a Deploy tab to Agent entities, on the same `/environments` path as the
Component and Endpoint ones. It shows the project's deployment pipeline with,
per environment, the release the agent runs there, whether the binding is
ready, its conditions, the endpoints it serves and what it still waits on:
the connections to models, MCP servers and peers that are not resolved yet,
and the Resource dependencies that are not ready. From the tab you can:

- deploy a release to the first environment from Set up, the latest one by
  default, and promote it forward through the pipeline;
- roll an environment back to an earlier release, or move it forward to a
  later one, from Change release;
- remove the deployment from an environment;
- turn auto deploy of the agent on or off from Set up, as for a Component.
  While it is on, the Agent controller keeps the first environment on the
  latest release, so that environment can only be rolled back with auto
  deploy off, and the tab says so.

The deploy actions are gated by the `openchoreo.agentreleasebinding.create`,
`.update` and `.delete` permissions, scoped per environment, and auto deploy
by `openchoreo.agent.update`. An environment that was just moved shows as
rolling out until the controller has seen the move, as the API returns the
status of the release before for a moment.

The releases of the agent open in a dialog, newest first, with the
environments each one runs in. Comparing two releases shows what changes
between them: the image, the system prompt as a line diff, the models, the
MCP servers with the tools the agent may use, the A2A peers and the workspace
volumes, or the whole manifest as a YAML diff. Picking a release for an
environment compares it with the release the environment runs, so you see
what a roll back changes before you make it.

New backend routes back the tab: `agent-environment-info`, and
`update-agent-release-binding` and `delete-agent-release-binding`, which find
the binding of an environment by owner rather than by name, and `PATCH agent`
for auto deploy. Moving a binding to another release, and turning auto deploy
on or off, keep every other field. The Wiring card on the Overview links to
the tab.
