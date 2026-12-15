---
'@openchoreo/backstage-plugin-openchoreo-observability': minor
'@openchoreo/backstage-plugin': minor
---

Show Logs and Events tabs on Agent pages, scoped to the agent.

The tabs reuse the Component pages and query the observer with an agent search
scope (`namespace`, `project`, `agent`, `environment`), without release lines.
The environments come from the deployment pipeline of the agent's project, as
for a Component. Log and event details name the agent instead of a component.
An observability module without agent support answers `501`, which the tabs
report as unsupported. The log row actions, such as the assistant's, stay on
component logs, as they investigate the logs of a component.

An Agent page gets no Metrics tab, as the observer has no agent scope for
metrics. The menu of an agent node in the Cell Diagram opens its Logs tab.
