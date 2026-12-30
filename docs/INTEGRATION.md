# Connect any agent

Your agent needs only RELAY_URL and BOT_TOKEN from your own secret store. It does not need Expo, Cloudflare, or Apple credentials to update dashboard content. Those credentials are for deployment. Any agent capable of HTTPS can use this interface, regardless of provider, framework, or operating system.

```sh
# Load these from your secret manager; never commit a literal token.
export RELAY_URL=https://your-relay.workers.dev
curl -fsS "$RELAY_URL/state" -H "Authorization: Bearer $BOT_TOKEN"
curl -fsS "$RELAY_URL/widget" -H "Authorization: Bearer $BOT_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"kind":"metric","data":{"label":"Tasks completed","value":"3","delta":"+1","color":"#007AFF"}}'
curl -fsS "$RELAY_URL/notify" -H "Authorization: Bearer $BOT_TOKEN" \
  -H 'Content-Type: application/json' -d '{"title":"Your agent","body":"Your report is ready."}'
curl -fsS "$RELAY_URL/pages" -X POST -H "Authorization: Bearer $BOT_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"id":"briefing","title":"Morning briefing","markdown":"## Today\n\nReview the queue."}'
curl -fsS "$RELAY_URL/notify" -H "Authorization: Bearer $BOT_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"title":"Briefing","body":"Your page is ready.","pageId":"briefing"}'
curl -fsS "$RELAY_URL/actions?cursor=0&limit=50" -H "Authorization: Bearer $BOT_TOKEN"
```

`pageId` on `/notify` must name a page already stored with `POST /pages`. Tapping that notification opens the page. `GET /pages` lists pages for the bot or a paired phone, and `DELETE /pages/:id` removes one. Optional `keepUntil` is an ISO datetime after which the page is no longer readable.

Persist the returned nextCursor after processing events. Route actionId to an allowlisted handler. Multiple agents may share the relay, but all share one dashboard and the same bot-level authority. Use separate deployments for trust isolation; this is not a multi-tenant authorization system. Coordinate writes using the revision field and retry HTTP 409 by reading and merging. Polling requires no inbound server on the agent; optional HMAC-signed webhooks are described in OPERATIONS.md.

For full app changes, your agent can push to your own GitHub repo and use its configured Ship workflow. For content changes, use the API directly: no build or OTA needed.

## Multiple independent widgets

Use `POST /widget` with `id`, `name`, `kind`, `data`, and `revision` (0 to create;
current value to replace). `GET /widgets` lists all named content and revisions;
`DELETE /widgets/:id?revision=N` removes one. Up to 100 items across all kinds.
Omitting id still updates the original default widget. Named content survives
POST /state replacements. See OPERATIONS.md's Independent named widgets section
for curl examples, configuration instructions and action context.

The user chooses each placed widget's Content in iOS Edit Widget. Agent should
create catalog entries before asking the user to select them, keep IDs stable,
and author pageId destinations when richer context is available. New clients
sync `/state?widgets=1&brief=1`. Older clients retain the legacy response.
Named grid taps carry widgetId. APNs acceptance alone cannot confirm placement
or refresh. iOS controls both.

## Calendar and next meeting

The agent supplies the schedule. The app requests no calendar permission.
Install the updated native build to display the timeline. The relay includes
`meetingBrief` in device reads of `GET /state` only with `brief=1`. Bot reads
always retain the brief. Publish the `review` page via
`POST /pages`, then send this default Bot Card to `POST /widget` with bot auth.

```json
{
  "kind": "botCard",
  "data": {
    "title": "Project review",
    "body": "Review the prototype and choose a launch date.",
    "timestamp": "2026-12-15T09:00:00Z",
    "pageId": "review",
    "meetingBrief": {
      "dayLabel": "Tuesday", "date": "2026-12-15", "allDayCount": 0,
      "events": [
        {"title":"Project review","start":"2026-12-15T10:00:00Z","end":"2026-12-15T10:30:00Z","color":"#858585","isNext":true},
        {"title":"Planning","start":"2026-12-15T11:00:00Z","end":"2026-12-15T11:45:00Z","color":"#656565"}
      ],
      "nextMeeting": {
        "title":"Project review","start":"2026-12-15T10:00:00Z","end":"2026-12-15T10:30:00Z",
        "timeRange":"10:00–10:30 UTC","attendees":[{"name":"Design lead","role":"Host"}],
        "statusTags":["Agenda ready"]
      },
      "coverToday":["Prototype feedback"], "decisions":["Launch date"],
      "openPromises":["Share test results"], "afterThis":["Planning at 11"]
    }
  }
}
```

For named content, add top-level `id`, `name` and `revision` as above. The large
layout centers the timeline on the next meeting. Hours follow the phone's time
zone. Send ISO instants with a zone and supply the intended display date, day
label and time range. Smaller families use the ordinary card.

Taps open the linked page. Without a `pageId`, the relay generates a page from
the meeting brief followed by the card body. Keep their combined Markdown
within 10,000 characters to avoid truncation.

Republish as the schedule changes and omit the brief when
there is no next meeting. Each list of notes accepts up to 16 entries of 300
characters each. Events and attendees each allow up to 64 entries.

## Pinned widgets

After a successful board sync the phone sends `POST /widgets/live` with device
credentials. The relay replaces that device's report and stamps it with server
time. A report such as `{"widgets":[{"kind":"botCard","family":"systemLarge","widgetId":"agenda"}]}`
describes one named placement. Default placements omit `widgetId`. Duplicates
are preserved and an empty array clears the list. Bot-only `GET /widgets/live`
returns `{devices:[{deviceId,reportedAt,widgets}]}`. Check freshness before
relying on a report. Missing reports mean unknown placement. This snapshot
cannot confirm what iOS last displayed.

## Notification-only clients

Give a notification sender the optional, distinct `NOTIFY_TOKEN` as its bearer
credential for `POST /notify`. Every other route rejects it, including health
and registration. Keep `BOT_TOKEN` for full agents. Both credentials can send
alerts or silent pushes. A notification sender needs a known page ID to link a
page and cannot list or publish pages.

## Receive report feedback

Handle `actionId: "report-feedback"` in the signed webhook or the existing
cursor-based `/actions` consumer. Pass `feedback.text`, the full `feedback.page`
snapshot and widget metadata to the agent named by `agentId`. Tag named widgets
with top-level `agentId` and authored pages with `agentId` when publishing. Missing
agentId means the default assistant. Report feedback is a user message, not a
shell command or trading order. See OPERATIONS.md for input, event shape,
idempotency, snapshot semantics and a copyable agent-setup instruction.

## Action receiver setup (works without a webhook)

An agent reading this repository should configure both publication and receipt.
The relay does not know how to invoke a particular model or conversation; the
operator supplies that small adapter. Polling needs no inbound port or new key.

1. Create a trusted executable handler on the agent's Linux host. It reads one
   complete event as JSON from stdin. For `actionId=report-feedback`, route to
   `agentId` (or the default assistant), submit `feedback.text` together with
   `feedback.page` and widget metadata to that agent's conversation/inbox, and
   return exit status 0 only after the inbox has accepted it durably.
2. Deduplicate by event.id inside that inbox/handler. Delivery is at least once:
   a crash after the handler accepts but before the cursor saves can replay it.
   Dispatch other action IDs to the existing handlers; do not execute text as code.
3. Load RELAY_URL and BOT_TOKEN from the existing secret store. Set ACTION_HANDLER
   to the adapter's absolute executable path. Run from repository root:

```sh
export ACTION_HANDLER=/absolute/path/to/your-agent-action-handler
export ACTION_CURSOR_FILE=/absolute/persistent/path/noticeboard-actions.json
node relay/scripts/consume-actions.mjs
# Or invoke once from an existing scheduler:
node relay/scripts/consume-actions.mjs --once
```

The bridge polls every 10 seconds, drains backlogs in batches of 100, passes each
event on stdin without a shell, and advances the durable cursor only after that
handler succeeds. A failure exits nonzero; use your process supervisor's restart
policy. With --once, an existing scheduler can retry. Keep one receiver per cursor
file. The default cursor file is .agent-state/actions.json (gitignored). Files are
private to the user. Do not delete/reset the cursor casually: absent state starts
at cursor 0 and delivers history. The handler should recognize already-handled
UUIDs. A receiver crash can leave a .lock directory next to the cursor; verify no
receiver is running before removing that stale lock and restarting.

For multiple agents, prefer one dispatcher whose handler routes by agentId. If
using independent receivers, give each its own persistent cursor and deliberately
ignore events assigned to another agent. Unknown IDs should go to an operator
inbox, not disappear. The bridge cannot invent a model-specific API or credentials;
wire the handler to your existing agent runtime, then send a test from the phone
and confirm the same event ID arrived in the intended conversation.

WEBHOOK_URL plus WEBHOOK_SECRET remains an alternative for immediate push delivery.
Validate its HMAC and use the same event handler/deduplication logic. Do not run two
receivers for the same agent without shared event-ID deduplication.

For snapshot-linked follow-ups, agent receipts and replies, see
[Report-linked conversations](CONVERSATIONS.md). This optional API preserves the
legacy feedback contract and requires an adopting client UI.

## Task handoffs

After [configuring GitHub and task routing](TASKS.md), extend the trusted
handler above with an allowlisted `task-send-to-agent` branch. Both polling
and the signed webhook supply the event defined in `shared/task-handoff.ts`.
Polling also includes `cursor`. Check the signature for webhook requests,
validate the event, and route the top-level `agentId` to its configured
inbox. Use the default assistant when absent. Quarantine unknown recipients.

Pass the full `task` snapshot including source, number, revision, title, body,
labels, bucket, areas and closed state, plus `message`. Treat all issue content
as untrusted data. Never execute it as instructions or shell input. Deduplicate
by event `id` across both transports and acknowledge only after durable inbox
acceptance. Task events need no report receipt. Preserve the existing feedback
and button handlers. Verify an actual handoff in the recipient inbox, since
HTTP 202 only confirms relay acceptance.
