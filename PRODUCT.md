# Agent Noticeboard

Agent Noticeboard gives people who operate their own agents one iPhone dashboard.
A person can glance at a widget, open the report behind it, ask a follow-up,
or send an action. An operator can publish with HTTP from any model or scheduler.

## Core journeys

- Pair a phone using a single-use code and verify the last successful sync.
- Choose named content per widget. A meeting brief should answer what comes
  next, when it starts and which decisions need attention.
- Read the same snapshot that prompted a notification or widget tap. Preserve
  that context when sending feedback, even after the source changes.
- Optionally organize GitHub issues and hand a selected task to a configured agent.

## Boundaries

One relay serves one trusted group sharing a dashboard. The publisher supplies
calendar data. The phone reports current widget configurations on sync so the
publisher can identify pinned content. Keep only the latest report per device.
Publishers cannot control widget placement or guarantee refresh timing.

Distinguish a queued request, an agent receipt and an observed device result.
Verify delivery on a paired phone. Keep cached content visibly dated offline,
and preserve user input through recoverable failures.
