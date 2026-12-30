# Tasks with GitHub Issues

Tasks is optional. The migration starts with no repositories. All paired devices
and the bot share the same repository permissions, including permission to
change issues. Choose repositories and pair devices accordingly. Issue text is
copied into D1 and can be sent to your receiver.

## Configure the relay

1. From `relay/`, apply `npx wrangler d1 migrations apply agent-noticeboard --remote`
   to your configured database. This includes `0007_tasks.sql`. Apply it even
   if you leave Tasks disabled, since scheduled cleanup uses the new tables.
2. Choose one GitHub credential method below. Use the same installation or
   credential for every source. Keep secrets in your secret manager and
   Wrangler secrets. Never put them in app config, source files or logs.
3. In your installation's `relay/wrangler.jsonc`, add the following entries
   inside the existing `vars` object, replacing the sample source and recipient.
   These are JSON **strings**. Preserve the other variables and minute cron.

```json
{
  "TASK_SOURCES": "[\"sample/project\"]",
  "TASK_AGENT_ROUTES": "[{\"source\":\"sample/project\",\"area\":\"Docs\",\"name\":\"Writer\",\"agentId\":\"writer\"}]"
}
```

4. Run `npm run relay:deploy` from the root after configuring your own IDs.
   Open Tasks and pull down to sync, or send authenticated `POST /tasks/sync`
   with `{}`. The existing cron also syncs every five minutes. The first sync
   reads open and closed issues in creation order, skipping pull requests.
   Each pass reads up to five pages per source and 30 pages overall. A later
   pass resumes at the saved page until the scan finishes. Subsequent
   syncs request changes since the last successful pass with a one-minute
   overlap. Removing a source hides its cached tasks and stops sync. It does
   not erase existing copies or action history.
5. Build and install a new signed iOS binary for the glass view. Keep the
   fingerprint runtime policy and both native targets. Pair as in [Setup](SETUP.md).

### GitHub App

Create a GitHub App with **Issues** read and write and **Metadata** read.
Install it only on the selected repositories. Put its numeric App ID in
`GITHUB_APP_ID` and the installation number in `GITHUB_INSTALLATION_ID`
as strings in Worker vars. Generate an RSA private key. The relay imports
unencrypted PKCS#8 PEM. If the downloaded file is PKCS#1, pipe the conversion
directly into Wrangler from a secure machine, in `relay/`.

```sh
openssl pkcs8 -topk8 -nocrypt -in /secure/path/app.pem | npx wrangler secret put GITHUB_PRIVATE_KEY
```

The Worker signs a short-lived JWT and exchanges it for an installation
credential. Remove any previously configured `GITHUB_TOKEN` when switching
to App authentication, since the PAT takes precedence.

### Fine-grained personal access token

Select only the intended repositories and grant Issues read and write and
Metadata read. Run `npx wrangler secret put GITHUB_TOKEN` in `relay/` and
enter the credential at the prompt. Rotate it before expiration.

### Incoming events

For faster updates, set `GITHUB_WEBHOOK_SECRET` with
`npx wrangler secret put GITHUB_WEBHOOK_SECRET`. In the App or each selected
repository's webhook settings, use the same random secret, JSON content,
the **Issues** event and `https://your-relay.workers.dev/tasks/webhook`.
Use HTTPS with certificate verification enabled. The relay verifies
`X-Hub-Signature-256` over the raw body and ignores unlisted sources.
Check delivery history after editing an issue. Enable webhooks to remove
deleted or transferred issues from the cache, since incremental polling
cannot discover issues that disappeared. The separate outbound action
webhook uses `WEBHOOK_URL` and `WEBHOOK_SECRET`.

## Work with issues

Use **Tasks** on Noticeboard. Select Now, Next, Waiting or Inbox, then filter
by source and area. Enter a title and check the destination repository before
adding. New issues use the selected bucket and area. Open a task to read
Markdown, change buckets, edit comma-separated areas, close or reopen. Use
**Show closed** in the same bucket to find closed issues.

Create labels `bucket:Now`, `bucket:Next`, `bucket:Waiting`, `bucket:Inbox`
and your `area:Docs`-style labels in each repository. Issues with no recognized
bucket appear in Inbox. Moves replace only bucket labels. Area edits replace
only area labels. GitHub remains the authoritative issue record.

Swipe right or use **Send** in Task Detail and confirm the recipient.
`TASK_AGENT_ROUTES` is an optional ordered array. The first rule matching
all its supplied conditions wins. Source names are normalized to lowercase,
area names match exactly, and a rule without conditions matches everything.
Each rule has a display `name` and optional `agentId`. With no match the
relay displays Assistant and omits the ID for the default receiver.
Configure [action delivery](INTEGRATION.md#task-handoffs) before relying on it.

## HTTP reference

Use the usual bot or paired-device headers. A task ID is GitHub's numeric issue
ID represented as a string, distinct from the repository issue number.
Send JSON with a new UUID in `id` per operation. Changes to existing tasks
also require their current integer `revision`.

| Request | Fields or result |
| --- | --- |
| GET /tasks | Configured sources, routes and task summaries without bodies |
| POST /tasks/sync | Per-source results with status, error on failure or more if pages remain |
| GET /tasks/:id | Task including body and resolved agent |
| POST /tasks | source, title, optional body, bucket and areas array |
| PATCH /tasks/:id or POST /tasks/:id/edit | title and body |
| POST /tasks/:id/move | bucket |
| POST /tasks/:id/areas | areas array, empty to clear |
| POST /tasks/:id/close or DELETE /tasks/:id | Close without deleting history |
| POST /tasks/:id/reopen | Reopen |
| GET /tasks/operations/:uuid | Caller’s pending, retryable, completed or failed GitHub write and task ID |
| POST /tasks/:id/send | Paired device only, optional message, returns HTTP 202 |

A `retryable` operation stopped before the issue write or GitHub rejected it.
Reuse its UUID for an identical retry. A `failed` write may have reached GitHub.
Check GitHub before starting a new operation. On 409 fetch the current snapshot,
review concurrent changes and merge before submitting a new request. GitHub
writes and D1 cannot commit atomically. If a request times out, check operation
status, sync and check GitHub before creating another issue. Stale pending
operations become failed after five minutes. Operation and delivery records
expire after 30 days.

For acceptance, test capture, movement, area changes and closing in both
directions with a disposable issue. Check light and dark appearance on a
compact phone, swipe to send, then confirm the same event ID and snapshot in
the intended inbox. Record physical results separately from automated tests.
