---
'@openchoreo/backstage-plugin': patch
---

Show an environment of an agent on the Deploy tab the same way as one of a
Component. The detail panel now has the Component's layout and styles: the
status badge in the header, a banner with the controller's message when the
binding failed, then the Release, Endpoints, Configuration and Actions
sections, with the Danger zone at the end of Actions. The Conditions section
and the list of pending connections and Resource dependencies are removed, as
the Component panel has neither, so a binding that waits on its dependencies
shows the pending badge. The tile on the canvas still counts them.
