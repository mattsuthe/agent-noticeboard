# Agent Noticeboard operations — Linux operator

Read [SETUP.md](SETUP.md) first. Every installation uses its own Apple, Expo and Cloudflare resources. All devices on one relay share one dashboard.

## First deployment

1. Clone your own repo and run `npm ci`, `npm run typecheck`, `npm test`.
2. Run `npx wrangler login`, then `npx wrangler d1 create agent-noticeboard`. Put the returned database ID into `relay/wrangler.jsonc` (replace the explicit placeholder). Set Cloudflare account ID in the CI variable `CLOUDFLARE_ACCOUNT_ID`.
3. From `relay/`, run `npx wrangler d1 migrations apply agent-noticeboard --remote`.
4. Create a random 32-byte bot token locally. Install it using `npx wrangler secret put BOT_TOKEN`. Supply values only through the prompt or secret manager, never shell command arguments committed into logs.
5. In Apple Developer, register both bundle IDs, App Group and capabilities. Create an APNs authentication key allowed for the app's push topics. Set Wrangler secrets `APNS_KEY_P8`, `APNS_KEY_ID`, `APNS_TEAM_ID`. The `.p8` belongs in the secret store, not this repository. TestFlight uses production APNs.
6. Optional webhook: set `WEBHOOK_URL` and `WEBHOOK_SECRET` with Wrangler secrets. Use a trusted HTTPS endpoint. Both are required to enable forwarding.
7. Run `npm run relay:deploy` from repository root. Save the resulting HTTPS origin as your relay URL.
8. Run `npx eas-cli login`, create your own Expo project, then run the configuration command in SETUP.md. Verify it with `npx eas-cli project:info` from `app/`.
9. Set `EXPO_PROJECT_ID=00000000-0000-0000-0000-000000000002` and `EXPO_OWNER=YOUR_EXPO_OWNER` as GitHub repository variables. In GitHub's `production` environment, store `EXPO_TOKEN` and a narrowly scoped `CLOUDFLARE_API_TOKEN` for Worker deployment and D1 migrations.
10. Create the App Store Connect app, SKU `agent-noticeboard`, bundle `com.example.agentnoticeboard`. Add its `ascAppId` to `app/eas.json` under `submit.production.ios`. Configure the App Store Connect API key with `eas credentials -p ios`. Let EAS generate and store signing certificates/profiles for both app targets. Initial Apple authentication may require the owner; unattended submission uses the API key.
11. Build with `eas build -p ios --profile production --auto-submit`. Confirm Apple processing completes. Create an **internal** TestFlight group, add the owner as an eligible App Store Connect internal tester, and enable automatic distribution. Do not create an external group or submit for public review.
12. Install TestFlight and the app on the owner's iPhone. Create a pairing code, enter it with the relay URL, or encode `qrPayload` as a QR and scan it. Grant notifications and add the desired widgets. Lock Screen widgets (Bot Card, Metric) are added from the Lock Screen customizer. Chart is a Home Screen widget and is the one to use in StandBy alongside Metric. Siri, Shortcuts, and the Action Button list "Send to Agent" and "Run Button" after this build is installed.

The generated extension is declared in `extra.eas.build.experimental.ios.appExtensions` so EAS can provision it before prebuild. The plugin generates its sources, entitlements, target dependency and embed phase. Never hand-edit generated `app/ios`; change the plugin or source files.

## Shipping

Run commands from `app/` unless noted. The project and owner in `app.config.ts` must match the installed production app.

### Data changes: no release

Call `/state` or `/widget`. Existing renderers and layouts display new data. Widget/APNs refresh is best effort; data is fetched on the next permitted timeline refresh.

### JavaScript-only changes

```sh
npm ci # from repository root
npm run typecheck
npm test
cd app
eas update --channel production --platform ios --environment production --message "Describe the change"
```

Only use this after confirming the native fingerprint matches the installed production runtime. EAS Update applies on a subsequent reload/relaunch, not necessarily in the currently open session. To demonstrate OTA, change visible app text, publish, reopen to download, then reopen again to apply; verify the binary build number stayed unchanged.

### Native changes

Changes to SDK/native dependencies, Swift sources, config plugins, entitlements, widget layout, ActivityKit attributes, app identifiers or deployment target require a new build. Lock Screen families, the Chart widget, StandBy layout, Live Activity layout, and Siri/Shortcuts/Action Button intents are native. Chart and decision-button JSON can be posted without another release only after that binary is installed; the previous app build rejects unknown widget keys.

```sh
eas build -p ios --profile production --auto-submit --non-interactive --wait
```

`runtimeVersion.policy` is `fingerprint`. Do not replace it with a fixed version or manually send incompatible updates. All widget Swift and plugin inputs must participate in the fingerprint. Widget **data** can change without rebuilding; widget **layout code** cannot.

### CI cost and release safety

Hosted native verification is separate from EAS building/signing/submission.
Ship uses Ubuntu verification on pushes, manual releases and monthly renewals;
it does not allocate a hosted Mac. Superseded main pushes therefore spend no
Mac minutes. Keep Ship's production concurrency `cancel-in-progress: false`:
an in-flight EAS build or submission must not be cancelled by a newer push.
PR verification may cancel an older run for the same PR.

The monthly forced TestFlight renewal and independent daily Release audit remain
enabled. Neither needs hosted macOS. OTA still requires the production native
fingerprint, successful submission and a sufficiently young binary; an unchanged
source still renews through EAS. A GitHub Actions budget pause prevents both CI
and scheduled monitoring from running; do not repeatedly retry blocked jobs or
treat missing checks as passing. Keep the documented local maintenance fallback
available while Actions is paused.

The public template uses **zero macOS minutes by default**: PRs and Ship run
Ubuntu checks, including the existing Public scrub workflow on PRs/main. Native
compilation is opt-in through manual Verify dispatch only; enabling deployment
does not enable automatic hosted Mac jobs. EAS still compiles native releases.

For explicit native verification: `gh workflow run verify.yml --ref BRANCH`.
Add `-f simulator=true` to also boot an iPhone simulator.
The default dispatch compiles the app and extension and runs the Swift widget
checks without booting a simulator. Manual Ship does not opt into these checks.
Use the standard Apple Silicon `macos-26` runner with `ARCHS=arm64`; do not select
an Intel or premium larger runner. Compilation failures remain failures.
Simulator evidence is uploaded only for an explicitly requested simulator run.
Run that journey before releases that need UI acceptance; compilation alone is
not evidence of physical-device behavior.

### Automated releases

Push to `main`: Ship calls the reusable Verify workflow for lint, TypeScript, relay integration tests, script tests and JS export on Ubuntu. Only after verification succeeds, Ship compares the whole push against its previous commit and deploys changed relay code/migrations and runs `scripts/ship-mobile.mjs` for app/shared changes. OTA requires a matching production fingerprint, a successful EAS submission, and a build less than 80 days old. Otherwise it builds and submits. API errors stop the release rather than guessing. Confirm Apple processing and internal-group distribution after submission; EAS upload success alone cannot prove installation. A failed submission can be retried with `eas submit -p ios --id BUILD_ID --profile production --non-interactive`.

The workflow runs a forced build on the first of every month at 14:00 UTC. TestFlight builds expire after 90 days; monthly rebuilds provide overlap. A successful upload is not proof of tester availability: check App Store Connect processing and internal group distribution. Enable GitHub failure notifications and inspect any failed Ship run promptly.

For manual execution: `gh workflow run ship.yml`. For an update rollback, use `eas update:republish --group GOOD_UPDATE_GROUP --channel production --platform ios` after checking the intended runtime. For a native regression, ship a corrected new binary; TestFlight users can select an earlier unexpired build. For relay rollback, use `npx wrangler rollback` from `relay/`; keep D1 migrations backward-compatible and do not drop data as part of rollback.

## Authentication and enrollment

Bot: `Authorization: Bearer $BOT_TOKEN`.
Device: `Authorization: Bearer $DEVICE_SECRET` plus `X-Device-ID: $DEVICE_ID`.

Optional notification sender access uses a separately generated `NOTIFY_TOKEN`.
Set it with `npx wrangler secret put NOTIFY_TOKEN` from `relay/` and store it
only in the sender's secret manager. Use it as a bearer for `POST /notify`
only. All other routes reject it. Leave it unset to keep notifications bot-only.
Rotate independently of `BOT_TOKEN` and never reuse a device or bot credential.

Apply migrations through `0008_live_widgets.sql` before deploying. Public health
probes every migrated table, and backup verification requires all of them.
Device-authenticated `POST /widgets/live` replaces the latest placement list.
Bot-only `GET /widgets/live` shows per-device reports with server timestamps.
Revoking a device deletes its report. See [Pinned widgets](INTEGRATION.md#pinned-widgets).

Per-device secrets are generated during single-use enrollment, stored in iOS Keychain, and stored as hashes in D1. They are not Wrangler environment secrets. Relay operator secrets are Wrangler secrets only; CI deployment credentials live in GitHub secrets. Never put `BOT_TOKEN` in the app or pairing URL.

```sh
export RELAY_URL=https://your-worker.workers.dev
# Load BOT_TOKEN from your secret manager without echoing it.
curl -fsS "$RELAY_URL/pairings" -X POST -H "Authorization: Bearer $BOT_TOKEN" -H 'Content-Type: application/json' -d '{}'
# Returns code, expiresAt (epoch milliseconds), and qrPayload. Expires in 10 minutes.
curl -fsS "$RELAY_URL/register" -H 'Content-Type: application/json' -d '{"pairingCode":"ONE_TIME_CODE","name":"My iPhone"}'
# Returns deviceId and secret ONCE. The app normally performs this exchange.
curl -fsS "$RELAY_URL/register" -H "Authorization: Bearer $DEVICE_SECRET" -H "X-Device-ID: $DEVICE_ID" -H 'Content-Type: application/json' -d '{"tokens":{"device":"APNS_HEX_TOKEN","widget":"WIDGET_HEX_TOKEN","pushToStart":"START_HEX_TOKEN","activities":[{"id":"job-123","token":"ACTIVITY_HEX_TOKEN"}]}}'
```

Tokens are distinct. Never substitute an Expo push token for a native APNs token. The Swift observer registers remote-started activity update tokens independently of the JavaScript screen lifecycle. Tokens rotate; registration is repeatable.

## State contract

`GET /state` accepts device or bot authentication. Returns `schemaVersion:1`, `revision`, ISO `updatedAt`, `blocks`, and `widgets`. The canonical schema is `shared/schema.ts`; reject unsupported schema versions instead of guessing.

All blocks have unique `id` and `type`:

| Type | Fields |
|---|---|
| `text` | `text`, optional `title` |
| `markdown` | `markdown`; headings, emphasis, lists, inline/fenced code; no HTML or executable links |
| `metric` | `label`, `value` string, optional `delta`, optional `color` (`#RRGGBB`) |
| `list` | `items` string array, optional `title` |
| `image` | HTTPS `url`, accessibility `alt` |
| `button` | `label`, `actionId` |

Widget shapes:

```json
{
  "botCard":{"title":"Agent is ready","body":"Your update","timestamp":"2026-11-01T12:00:00Z"},
  "metric":{"label":"Tasks","value":"3","delta":"+1","color":"#92EDB9"},
  "buttonGrid":{"buttons":[{"id":"check-in","label":"Check in"}]},
  "chart":{"title":"Billable hours","unit":"h","target":8,"color":"#92EDB9","points":[{"label":"Mon","value":6},{"label":"Tue","value":7.5}]}
}
```

`chart` is optional. Readers treat a missing chart as an empty series titled "Chart" with color `#72E4B4` and no points. The relay does not write that placeholder into D1, so a state document from before charts still round-trips and still omits `chart`. A stored chart needs a title (1–80 characters), a unit (at most 16 characters, default empty), an optional finite `target`, an optional `#RRGGBB` color (default `#72E4B4`), and 0–30 points. Each point has a label (1–24 characters) and a finite number. Posting the empty placeholder clears a previously stored chart.

Button Grid accepts 1–4 buttons. Optional `prompt` is a single line of at most 120 characters shown above the buttons, for example "Approve the example order?". Each button may set `style` to `primary`, `destructive`, or `default`. Omit `style` for the original appearance. Metric values and deltas are display strings. Timestamps are ISO UTC strings. Live Activity `endTime` is Unix **seconds**, not milliseconds. The Lock Screen and Dynamic Island show it as a countdown; the activity attributes are otherwise unchanged.

Do not post `chart`, `prompt`, or button `style` until the phone is running a build that understands them. Older builds use a strict widget schema and fail the whole sync when those keys are present.

```sh
curl -fsS "$RELAY_URL/state" -H "Authorization: Bearer $BOT_TOKEN"
curl -fsS "$RELAY_URL/state" -H "Authorization: Bearer $DEVICE_SECRET" -H "X-Device-ID: $DEVICE_ID"
curl -fsS "$RELAY_URL/state" -H "Authorization: Bearer $BOT_TOKEN" -H 'Content-Type: application/json' -d '{"mode":"patch","revision":0,"state":{"blocks":[{"id":"hello","type":"text","title":"Hello","text":"Updated by Agent"}]}}'
```

Supply the current revision; HTTP 409 means fetch and reapply the intended change. `mode:replace` requires the full content (`schemaVersion`, `blocks`, `widgets`). `mode:patch` uses JSON Merge Patch: arrays replace entirely; null removes a key but the resulting state must still validate.

```sh
curl -fsS "$RELAY_URL/widget" -H "Authorization: Bearer $BOT_TOKEN" -H 'Content-Type: application/json' -d '{"kind":"botCard","data":{"title":"Hello from Agent","body":"Widget data updated","timestamp":"2026-11-01T12:00:00Z"}}'
curl -fsS "$RELAY_URL/widget" -H "Authorization: Bearer $BOT_TOKEN" -H 'Content-Type: application/json' -d '{"kind":"chart","data":{"title":"Billable hours","unit":"h","target":8,"color":"#92EDB9","points":[{"label":"Mon","value":6},{"label":"Tue","value":7.5},{"label":"Wed","value":8}]}}'
curl -fsS "$RELAY_URL/widget" -H "Authorization: Bearer $BOT_TOKEN" -H 'Content-Type: application/json' -d '{"kind":"buttonGrid","data":{"prompt":"Approve the example order?","buttons":[{"id":"approve","label":"Approve","style":"primary"},{"id":"reject","label":"Reject","style":"destructive"}]}}'
curl -fsS "$RELAY_URL/notify" -H "Authorization: Bearer $BOT_TOKEN" -H 'Content-Type: application/json' -d '{"title":"Agent","body":"Your noticeboard is connected"}'
curl -fsS "$RELAY_URL/notify" -H "Authorization: Bearer $BOT_TOKEN" -H 'Content-Type: application/json' -d '{"silent":true}'
```

`/notify` optionally accepts `deviceId`; otherwise it targets all enrolled devices with tokens. Omit `title` and the alert title is Agent Noticeboard. Optional `pageId` names a page to open when the notification is tapped. If that page does not exist, the request returns HTTP 404 and queues nothing. `/widget` updates shared state and queues pushes to enrolled widget tokens. Jobs contain status, not proof of display. No registered tokens means an empty job list.

## Pages

`POST /pages` (bot auth) upserts a reminder page and returns the stored page. `GET /pages` returns `{ "pages": [...] }` and `GET /pages/:id` returns one page; both accept bot or paired-device auth. `DELETE /pages/:id` (bot auth) removes one. A page has `id` (1–128 characters), `title` (1–200 characters), `markdown` (at most 10,000 characters; the same small Markdown subset as a dashboard block), optional `keepUntil` (ISO datetime), and, in responses, `updatedAt`. Omit `keepUntil` to keep the page until it is deleted; sending a replacement without `keepUntil` clears an existing expiry. After `keepUntil`, the page is left out of lists and reads as not found. The scheduled relay pass deletes expired pages.

The alert payload includes `pageId` next to `aps` when one was requested. The app opens that page from the notification tap, and also lists pages from the noticeboard. The screen is JavaScript-only, so it can ship as an update to a binary that already includes the current native runtime.

```sh
curl -fsS "$RELAY_URL/pages" -X POST -H "Authorization: Bearer $BOT_TOKEN" -H 'Content-Type: application/json' -d '{"id":"briefing","title":"Morning briefing","markdown":"## Today\n\nReview the queue.","keepUntil":"2026-12-01T00:00:00Z"}'
curl -fsS "$RELAY_URL/pages" -H "Authorization: Bearer $BOT_TOKEN"
curl -fsS "$RELAY_URL/pages/briefing" -H "Authorization: Bearer $DEVICE_SECRET" -H "X-Device-ID: $DEVICE_ID"
curl -fsS "$RELAY_URL/notify" -H "Authorization: Bearer $BOT_TOKEN" -H 'Content-Type: application/json' -d '{"title":"Briefing","body":"Your morning page is ready.","pageId":"briefing"}'
curl -fsS -X DELETE "$RELAY_URL/pages/briefing" -H "Authorization: Bearer $BOT_TOKEN"
```

## Live Activities

```sh
curl -fsS "$RELAY_URL/activity" -H "Authorization: Bearer $BOT_TOKEN" -H 'Content-Type: application/json' -d "{\"deviceId\":\"$DEVICE_ID\",\"event\":\"start\",\"activityId\":\"job-123\",\"content\":{\"title\":\"Research\",\"status\":\"Working\",\"progress\":0.1}}"
# Wait for the per-activity token to register before update/end; HTTP 409 indicates missing token.
curl -fsS "$RELAY_URL/activity" -H "Authorization: Bearer $BOT_TOKEN" -H 'Content-Type: application/json' -d "{\"deviceId\":\"$DEVICE_ID\",\"event\":\"update\",\"activityId\":\"job-123\",\"content\":{\"title\":\"Research\",\"status\":\"Halfway\",\"progress\":0.5,\"endTime\":1793707200}}"
curl -fsS "$RELAY_URL/activity" -H "Authorization: Bearer $BOT_TOKEN" -H 'Content-Type: application/json' -d "{\"deviceId\":\"$DEVICE_ID\",\"event\":\"end\",\"activityId\":\"job-123\",\"content\":{\"title\":\"Research\",\"status\":\"Done\",\"progress\":1}}"
```

A logical activity ID correlates the activity's native attributes with relay registration. Keep content small (ActivityKit payload constraints apply). Push-to-start requires iOS 17.2+, but this app targets 26+. Live Activities are time-limited by iOS, not permanent widgets; do not use them as an always-on background process. The compact Dynamic Island shows the title plus the countdown when `endTime` is set, otherwise the percent. The minimal presentation is a progress gauge. The expanded island and the Lock Screen show the title, status, percent, progress bar, and countdown together.

## Lock Screen, StandBy, Siri

Bot Card and Metric include the Lock Screen families `accessoryInline`, `accessoryCircular`, and `accessoryRectangular`. Add them by customizing the Lock Screen. Chart is Home Screen `systemSmall` and `systemMedium` only. StandBy scales Metric and Chart: the primary value is large, `containerBackground` supplies the plate, and a dimmed display (StandBy at night, Always On) uses a black plate, white ink, and a sparkline without the area fill.

Siri, Shortcuts, and the Action Button can run the current Button Grid actions ("Run Button") and send an arbitrary action id ("Send to Agent"). Both call the same device-authenticated `POST /action` path as a widget button, with `source` `widget`. They never use the bot token. New button labels are picked up for voice phrases the next time the app opens and syncs. In Shortcuts, the button list is read from the latest synced grid when you edit the shortcut. Assign either shortcut to the Action Button in Settings. The iPhone must already be paired; the shared Keychain is unavailable until the first unlock after reboot.

## Actions and delivery diagnostics

```sh
curl -fsS "$RELAY_URL/action" -H "Authorization: Bearer $DEVICE_SECRET" -H "X-Device-ID: $DEVICE_ID" -H 'Content-Type: application/json' -d '{"id":"9f340c16-63d0-447d-83de-68612eb452cb","actionId":"check-in","source":"widget","timestamp":"2026-11-01T12:00:00Z"}'
curl -fsS "$RELAY_URL/actions?cursor=0&limit=50" -H "Authorization: Bearer $BOT_TOKEN"
curl -fsS "$RELAY_URL/devices" -H "Authorization: Bearer $BOT_TOKEN"
curl -fsS "$RELAY_URL/deliveries" -H "Authorization: Bearer $BOT_TOKEN"
curl -fsS -X DELETE "$RELAY_URL/devices/$DEVICE_ID" -H "Authorization: Bearer $BOT_TOKEN"
curl -fsS "$RELAY_URL/health"
```

Persist `nextCursor` after processing actions. Device/action UUID pairs deduplicate retries. Webhook delivery is at least once. Validate `X-Agent-Signature` as hex HMAC-SHA256 over `X-Agent-Timestamp + "." + raw request body`, using `WEBHOOK_SECRET`. Reject timestamps outside a five-minute window and deduplicate `X-Agent-Event-ID`. Do not reserialize JSON before verification. Polling remains available when webhooks fail.

Outbox retries back off and stop after eight failed attempts. Inspect `/deliveries` for failures. APNs 410/unregistered tokens are retired. Widget pushes coalesce and are limited to one per device per minute; iOS imposes its own additional budget. Do not interpret `sent` as a notification the user saw.

## Secret inventory and rotation

| Store | Names / material | Rotation |
|---|---|---|
| Wrangler secrets | `BOT_TOKEN` | Install replacement; update bot secret store; old token stops working immediately. |
| Wrangler secrets | `APNS_KEY_P8`, `APNS_KEY_ID`, `APNS_TEAM_ID` | Create replacement Apple key, update all three, verify push, then revoke old key. |
| Wrangler secrets | `WEBHOOK_URL`, `WEBHOOK_SECRET` | Coordinate receiver and relay; temporarily accept old/new signatures at receiver while switching. |
| GitHub production secrets | `EXPO_TOKEN` | Create replacement Expo automation token, update GitHub, verify, revoke old token. |
| GitHub production secrets | `CLOUDFLARE_API_TOKEN` | Replace scoped token, verify deploy, revoke old token. |
| EAS credentials | signing certificate, app/extension profiles, App Store Connect API key | Use `eas credentials -p ios`; replace API key and verify submission before revoking old key. Regenerate profiles after entitlement changes. |
| iPhone shared Keychain / D1 hashes | per-device secret | Revoke device and pair again. |

Non-secret configuration: Expo owner/project UUID, Cloudflare account/database IDs, Apple Team ID, App Store Connect app ID, bundle identifiers. Local `.dev.vars`, `.env`, signing keys and profiles are gitignored. Never dump secret environment values in CI logs.

## Testing and known limits

Run `RELAY_URL=... BOT_TOKEN=... bash relay/scripts/smoke.sh` with credentials loaded securely. The script temporarily replaces dashboard/widget state, restores it on exit, creates/revokes a disposable device, and retains one test action. Run against a development relay or during an agreed test window without concurrent state writers. It exercises `/activity`'s missing-token failure, not real activity delivery.

Physical acceptance: install internal TestFlight, pair, allow alerts, confirm `/notify` buzzes; publish a page and confirm a `pageId` notification opens it; add Bot Card and confirm `/widget` refresh; add the Lock Screen Metric or Bot Card; add Chart and confirm a chart payload draws; tap Button Grid, including a prompt and a destructive style, and confirm `/actions`; run "Send to Agent" from Shortcuts or the Action Button and confirm the same action row; remotely start/update/end Live Activity and confirm the countdown; publish an OTA visible home change and verify no binary rebuild. Record observations in `docs/ACCEPTANCE.md`.

Widget pushes supplement timelines. They do not guarantee immediate refresh. Silent pushes may be delayed or omitted, especially after force-quit. Keychain is unavailable until the first device unlock after reboot. Notification permission, Focus and sound settings affect buzzing. Offline widget actions remain in the App Group queue and retry on a later timeline/app opportunity. TestFlight installation, permissions, adding widgets, and visible/audible confirmation require the phone owner.

References: [EAS submission](https://docs.expo.dev/submit/ios/), [fingerprint deployment workflow](https://docs.expo.dev/eas/workflows/examples/deploy-to-production/), [WidgetKit pushes](https://developer.apple.com/documentation/widgetkit/updating-widgets-with-widgetkit-push-notifications), [Expo native subscribers](https://docs.expo.dev/modules/appdelegate-subscribers/).

## Independent named widgets (configurable-widget build)

The four original widget kinds remain defaults. There is also a catalog of up to
100 named widgets total (any mix of `botCard`, `metric`, `chart`, `buttonGrid`).
This is an application limit, not a claim about how many widgets iOS can place.
All paired devices share the catalog; each placed widget selects its own content.
Content changes, names, buttons and detail pages are data updates. Adding a new
native widget layout or system capability still requires an EAS build.

On iPhone, sync the app, add a Noticeboard widget, press and hold it → **Edit
Widget** → **Content**, and choose a named item of that type. Repeat for different
cards or graphs. Existing placements keep **Default**. A deleted selection shows
unavailable until the user selects something else. Agent cannot place widgets or
change iOS permissions remotely. Home's Widget library previews named content.

### Catalog API

Use the same BOT_TOKEN and RELAY_URL as above. `GET /widgets` is also available to
paired devices with their bearer secret and X-Device-ID. Mutations are bot-only.

```bash
# Create an independent graph. revision:0 means create only.
curl -fsS "$RELAY_URL/widget" -H "Authorization: Bearer $BOT_TOKEN" \
  -H 'Content-Type: application/json' -d '{
    "id":"weekly-revenue","name":"Weekly revenue","revision":0,"kind":"chart",
    "data":{"title":"Revenue","unit":"USD","points":[
      {"label":"Mon","value":1200},{"label":"Tue","value":1700}
    ]}
  }'
# Discover every named widget, including revision and snapshot detail links.
curl -fsS "$RELAY_URL/widgets" -H "Authorization: Bearer $BOT_TOKEN"
# Update only this graph (use its current revision from GET /widgets).
curl -fsS "$RELAY_URL/widget" -H "Authorization: Bearer $BOT_TOKEN" \
  -H 'Content-Type: application/json' -d '{
    "id":"weekly-revenue","name":"Weekly revenue","revision":1,"kind":"chart",
    "data":{"title":"Revenue","unit":"USD","points":[
      {"label":"Mon","value":1200},{"label":"Tue","value":1800}
    ]}
  }'
# Remove it; this deliberately makes placements selecting it unavailable.
curl -fsS -X DELETE "$RELAY_URL/widgets/weekly-revenue?revision=2" \
  -H "Authorization: Bearer $BOT_TOKEN"
```

`POST /widget` with `id` requires `name` and `revision`. The ID must match
`^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$`; name is 1–80 trimmed characters. Data uses
exactly the existing widget shapes documented above. Kind is immutable for an ID.
Updates replace that item's entire data, not a merge patch. Successful writes
return HTTP 202 `{id,revision,status:"queued",jobs}`; changes queue the existing
throttled, coalesced widget refresh push. HTTP 409 means stale revision, wrong
kind, duplicate create, or the 100-item limit; fetch the catalog before retrying.
DELETE requires the current revision, returns `{deleted:true,jobs}`, and also
queues a refresh. Keep IDs stable when renaming; avoid reusing retired IDs for
unrelated content. Multiple copies may select the same ID intentionally.

Omitting `id` preserves the original POST /widget behavior, updating the default
of that kind. POST /state operates only on defaults and Home blocks; it never
replaces or clears the named catalog. GET /state remains byte-shape compatible
with older clients. New app/native clients request `/state?widgets=1`, which adds
`widgetInstances: [{id,name,kind,data,revision,updatedAt}]` and default widget snapshot links. Plain GET /state does not generate new links for pre-upgrade clients. Do not send that
response-only field in POST /state. GET /widgets returns `{widgets:[...]}`.

Card, metric and graph taps retain immutable snapshot detail links. Explicit
`data.pageId` links to an agent-authored rich page; otherwise the relay generates
one from the displayed content. A later update gets its own snapshot link.
Named Button Grid taps include `widgetId` in POST /action, GET /actions and the
HMAC-signed webhook payload, alongside actionId and source. Choose globally
meaningful action IDs; the existing Siri/Shortcuts button chooser also discovers
named grids but resolves actions by actionId (deduplicating shared IDs).

### Native capability boundary

Agent can currently publish Home blocks, default/named widgets, snapshot pages,
notifications and Live Activities, and receive app/widget/Shortcuts actions.
The widget catalog is deliberately data-driven: publishing new items in those
supported shapes needs no app release. Arbitrary Swift, new system permissions,
new widget families/layouts or new native integrations require reviewed code and
a new TestFlight binary. Native selection uses Apple's AppIntentConfiguration:
https://developer.apple.com/documentation/widgetkit/making-a-configurable-widget

Acceptance for this build: place two cards and two graphs, select different
content on each, update one ID and verify the other is unchanged, tap each into
its own details, run a named grid button and confirm widgetId in GET /actions,
then delete an item and verify its placement shows unavailable. Existing default
widgets, pairing, notification taps and Live Activities must still work.

## Report feedback and agent routing

Every report screen has a feedback field below the report. Sending preserves the
message on error and uses an idempotency UUID when retrying. The relay attaches
trusted report content; the client cannot substitute an agent or another report's
body. This sends a message, not an executable action or trading order.

To route a named widget's feedback, include top-level `agentId` when creating it:

```json
{"id":"trader-report","name":"Trading report","agentId":"trader","revision":0,
 "kind":"botCard","data":{"title":"Trading report","body":"Summary",
 "timestamp":"2026-11-09T00:00:00Z","pageId":"trader-report-source"}}
```

Publish the source first with `POST /pages` using `{id,title,markdown,agentId}`.
For named widgets, the relay snapshots authored pages along with widget ID, kind,
revision, source page ID and agent ID. Subsequent source edits do not rewrite the
report someone already opened. A named widget's agentId overrides its source
page's agentId. Omitting agentId on a named-widget update preserves its existing
recipient. Round-tripping the generated detail link on POST /widget preserves
its authored source link. A directly opened page (including a default widget's
explicit pageId) uses the page's own agentId.

`GET /pages/:id?feedback=1` adds `feedbackContext` with available `agentId`,
`widgetId`, `widgetKind`, `widgetRevision`, and `sourcePageId`. Omit the query to
retain the legacy response shape. Native/app state remains compatible with the
first configurable-widget build: agent routing metadata is only exposed through
GET /widgets and the opt-in page response.

`POST /feedback` requires device credentials (bot credentials alone are rejected):

```bash
curl -fsS "$RELAY_URL/feedback" -H "Authorization: Bearer $DEVICE_SECRET" \
  -H "X-Device-ID: $DEVICE_ID" -H 'Content-Type: application/json' -d '{
    "id":"00000000-0000-4000-8000-000000000123",
    "pageId":"REPORT_ID_FROM_GET",
    "pageUpdatedAt":"EXACT_UPDATED_AT_FROM_GET",
    "text":"Explain the downside assumptions in more detail."
  }'
```

Text is trimmed and must contain 1–4,000 characters. HTTP 202 returns
`{accepted:true,id,delivery:"webhook"|"polling"}`. Reuse the same UUID only for a
retry of the identical message/report version. Conflicting reuse or a changed
report returns 409; missing/expired reports return 404. The app retains the
message on failure. For directly authored mutable pages, refresh before retrying
if the report version changed.

Feedback is stored in the existing action log and, when configured, forwarded
through WEBHOOK_URL with the existing HMAC signature/retry mechanism. Example:

```json
{"id":"EVENT_UUID","actionId":"report-feedback","source":"app",
 "deviceId":"DEVICE_ID","timestamp":"SERVER_TIMESTAMP",
 "agentId":"trader","widgetId":"trader-report","widgetKind":"botCard",
 "widgetRevision":1,"sourcePageId":"trader-report-source",
 "feedback":{"text":"Explain the downside assumptions in more detail.",
 "page":{"id":"SNAPSHOT_ID","title":"Trading report",
 "markdown":"THE_REPORT_THE_USER_READ","updatedAt":"REPORT_TIMESTAMP"}}}
```

Optional context fields are absent for older/default reports lacking them.
Without WEBHOOK_URL and WEBHOOK_SECRET, the agent must poll
`GET /actions?cursor=LAST_CURSOR&limit=100`, persist the returned cursor after
handling events, and deduplicate UUIDs. Route `report-feedback` to the configured
agentId, passing both feedback.text and feedback.page. If agentId is absent,
use the installation's default assistant. Displaying “submitted” only confirms
relay acceptance, not that an agent has read or acted on the message.

Agent setup instruction:

> Pull the latest integration docs. Consume /actions using a durable cursor and
> handle actionId=report-feedback as a user message. Route agentId=trader to the
> trading agent, include the full feedback.page snapshot and widget metadata,
> and deduplicate the event ID. Tag my trader widgets/pages with agentId=trader.
> Preserve the existing action handlers. Confirm receipt with a notification
> linked to a reply page; do not place a trade solely because feedback arrived.

Physical check: open two different reports and send different feedback on each;
verify each reaches the intended agent with its original report, then update the
source report and confirm a previously opened snapshot still sends its original
context. The smoke script now creates a feedback event, so use an isolated relay
or coordinate with the operator before running it against a live bot.

## Public source scrub

Run `node scripts/public-scrub.mjs --worktree` to check tracked and non-ignored
new files before committing. To verify a committed range before publication, run

```sh
node --test scripts/tests/public-scrub.test.mjs
node scripts/public-scrub.mjs origin/main HEAD
```

The scanner checks full contents of changed files, including workflows, and
filenames. Invalid revisions or unreadable files fail closed. Diagnostics report
categories only, never matching lines, filenames or marker values. An initial
push with an all-zero base scans the entire tracked tree. Local checks must run
before publication: a public CI check cannot undo an already-public upload.

The Public scrub workflow repeats these checks on pull requests and main pushes.
Optional `PUBLIC_SCRUB_MARKERS` holds deployment-specific identifiers, one per
line, in repository secrets; supply the same environment variable locally from
a private secret store. Without it (including fork PRs), the scanner explicitly
reports generic-only coverage. Never switch to `pull_request_target` to expose
secrets to untrusted PR code. This pattern scan supplements review; it cannot
recognize all personal report content. Review scanner/workflow changes themselves
and scrub every port with the private export tool before any public push.

## Durability checks and recovery

`node scripts/check-build-age.mjs` reports the newest successfully submitted
production build, its age, renewal date (80 days), and conservative estimated
expiry (90 days from EAS creation). It exits nonzero starting at 60 days to leave
recovery time. The daily **Release audit** workflow runs this independently of
monthly Ship. EAS artifact `expirationDate` is not TestFlight expiry. Use
`npx eas-cli@27.9.0 submit:status -p ios --json --non-interactive` from `app/` to
confirm Apple processing, internal beta availability and expiry status. An OTA
does not renew a binary, and a newer binary does not prove the phone installed it.

On a trusted authoring Mac, these read/release scripts accept `--local-session`
to use the existing Expo login without copying secrets. CI still requires
EXPO_TOKEN and validates configured account/project variables. For direct release:

```sh
npm run lint --workspace app
npm run typecheck
npm test
(cd app && npx expo export --platform ios)
node scripts/ship-mobile.mjs --local-session --dry-run
node scripts/ship-mobile.mjs --local-session
```

The release script retries transient read-only EAS queries three times. It never
blindly retries a release mutation. If a build/submission is still active, it
stops with its ID. Rerunning recovers a finished, unsubmitted build of the exact
source commit if at most 24 hours old and newer than the submitted baseline.
It verifies the recovered build ID before publishing OTA. `--force-build` renews an unchanged source too, except a matching
build already submitted in the last 24 hours. An ambiguous EAS failure requires
checking EAS status before rerunning. Apple processing and internal distribution
must still be verified after submission.

Do not put CI skip directives on app, relay, shared, script, test, workflow or
configuration changes. **Release skip audit** inspects PR metadata even when a
commit requests a skip; it runs no PR code and has read-only permissions. It is
an additional diagnostic check, not a replacement for branch protections or the
installation-specific review policies. Direct pushes can still skip push-triggered workflows;
all changes must go through reviewed PRs. A GitHub billing block prevents Actions
jobs including monitoring from running; local checks and the existing Expo and
Wrangler logins remain independent of GitHub billing.

`GET /health` now checks the D1 schema and returns 503 when unavailable. Bot-only
`GET /health?details=1` adds outbox counts/oldest timestamps and the age of the last
successful cron. More than five minutes without a successful cron is unhealthy;
inspect pending/failed deliveries. It does not prove APNs display or agent receipt.
Authenticated bot data writes allow 240/minute; push writes and device writes
allow 60/minute per principal/category, atomically across Worker instances.
Excess writes return 429 with Retry-After before mutation. Reads, token rotation,
and the separate existing pairing budget remain available. Retry writes with the
same action/feedback UUID and observe revision conflicts; never replay arbitrary
writes automatically.

`node scripts/backup-d1.mjs` exports the existing remote D1 database using the
local Wrangler login. It writes private files outside the checkout (default:
`~/Library/Application Support/AgentNoticeboard/backups`), validates the SQL in a
local SQLite database, checks integrity and required tables, and writes a SHA-256
manifest. Only a directory with `verified.json` is a completed backup. The script
never imports, restores, drops, migrates or prunes remote data. Exports contain
private reports, device hashes and action payloads: do not publish or upload them
as CI artifacts. `NOTICEBOARD_BACKUP_DIR` can select another private local folder.
A backup on this Mac protects against accidental database changes, not loss of
this Mac; use the owner's existing disk backup. Restoration is a separate,
reviewed recovery operation and must not drop the live database.

The app uses a 15-second relay deadline, deduplicates concurrent board syncs, and
stores at most 20 validated detail reports per relay/device. On network/server
failure it shows an explicitly dated offline copy. Expired pages and confirmed
404 responses are removed; authorization failures never use offline fallback.
Feedback retains its original report version and can still be rejected as stale
when connectivity returns. Settings identifies the installed native build,
runtime, channel and update separately; it never infers binary expiry from an OTA
date. Render failures offer retry and Settings without clearing relay data.

### Maintenance when GitHub Actions cannot run

On a trusted authoring Mac, `node scripts/install-maintenance.mjs` installs an optional
08:20 local-time launchd job using existing Git/Expo/Wrangler credentials. Set
NOTICEBOARD_RELAY_URL when installing to include a public relay health probe.
The job maintains its own detached checkout of reviewed `origin/main`, refuses
to overwrite local changes, exports D1 weekly, checks build age daily, and at
60 days runs local verification then requests renewal of the existing Expo
project. It checks Apple internal-beta status afterwards. It does not deploy relay
changes or merge code. Scheduled renewal adds only the normal EAS build usage of
the existing account; it creates no service or subscription.

State and bounded per-run logs are under
`~/Library/Application Support/AgentNoticeboard/maintenance/`. `status.json`
records failures, last successful backup, source commit and Apple/relay status.
This is a local supervisor, not an external alert service: inspect its status
when investigating, and keep the Mac available. A powered-off/logged-out Mac or
expired credentials stops this fallback. The runner recovers stale process locks after interruption; a live owner
prevents concurrent runs. Backups are retained
without automatic deletion; include this folder in existing disk backups and
review disk space periodically. To uninstall, boot out the launchd service and
remove its plist; preserve backup data. Re-run the installer after changing the
Node installation path or updating the installed runner.
