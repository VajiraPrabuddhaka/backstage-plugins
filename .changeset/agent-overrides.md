---
'@openchoreo/backstage-plugin': minor
'@openchoreo/backstage-plugin-backend': minor
---

Configure the overrides of an agent per environment, as for a Component.
Configure overrides on an environment of the Agent Deploy tab opens the
Component's overrides page, which now works for an agent too:

- The Agent tab sets the values for the environmentConfigs schema of the
  AgentType, stored as `agentTypeEnvironmentConfigs` on the
  AgentReleaseBinding.
- Each trait the agent attaches gets a tab for its environment configs
  (`traitEnvironmentConfigs`), with the parameters the release froze for it.
- The Workload tab overrides the env vars and files of the release's workload
  (`workloadOverrides`).

The forms are built from the schemas with their defaults, and the page lists
what changed in a confirmation before it saves, as for a Component. The
schemas come from the AgentType and trait specs that the release froze rather
than from the live types, so the overrides validate against what the binding
renders with, and their `$ref`s are inlined as the API does for a Component.
Saving is gated by `openchoreo.agentreleasebinding.update` in the environment.

As on the Component Deploy tab, a deploy or a promote that would leave
required overrides of the AgentType unset in the target environment opens the
overrides page first, and runs the release there once they are set.

The OpenChoreo API returns no `resourceVersion` for a binding, so a save
cannot be made conditional on it. Instead, the page sends the overrides it
loaded along with the change, and the backend refuses the save with 409 when
the binding's overrides are no longer those, rather than overwriting a change
someone made since. Retry then loads them again. A save keeps the release the
environment runs, and clearing every override leaves the binding with none of
the override fields.

The overrides page now takes an adapter for the kind it configures, a
Component's ReleaseBinding or an Agent's AgentReleaseBinding, so both share
one page, and the Component page works as before. New backend routes back the
agent side: `GET agent-release-schema` and `PATCH patch-agent-release-binding`,
and `PUT update-agent-release-binding` takes the overrides too.
