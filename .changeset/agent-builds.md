---
'@openchoreo/backstage-plugin-openchoreo-ci': minor
'@openchoreo/backstage-plugin-openchoreo-ci-backend': minor
'@openchoreo/backstage-plugin-common': minor
'@openchoreo/backstage-plugin-react': minor
---

Add the Build tab to Agent entities. It is the Component's Build tab, which
now works for an agent too: it lists the agent's build runs, and each run
shows its status, its logs and events per step, and its details. A Build
button starts a run of the agent's `spec.workflow` with the parameters the
Agent sets, so there is no custom build, and the workflow configuration is
read only, as it is edited on the Agent itself. An agent without a
`spec.workflow` gets an empty state that says why. When a run ends, it writes
the agent's Workload, the Agent controller cuts a release from it and, with
auto deploy on, deploys it to the first environment.

New `openchoreo.agent.build` and `openchoreo.agent.viewbuilds` permissions
gate the Build button and the tab. They map to `workflowrun:create` and
`workflowrun:view` on the agent's project, as the Component ones do, and
`useBuildPermission` checks them on an Agent entity.

The CI backend gains `agent-builds` routes that list the build runs of an
agent and start one. Its run routes (`workflow-run`, `workflow-run-status`,
`workflow-run-logs` and `workflow-run-events`) take an `agentName` in place of
a `componentName`, and the CI client sends it for an agent's run. A build run
carries the agent it builds in a new `agentName` field, and
`CHOREO_LABELS.WORKFLOW_AGENT` names the label of an agent's runs.
