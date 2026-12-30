# Agent operator guide

Read README.md, docs/SETUP.md, docs/OPERATIONS.md and shared/schema.ts first.
Follow app/AGENTS.md for app changes. The HTTP interface is provider-neutral.

| Area | Rule | Verification |
| --- | --- | --- |
| Installation | Ask for non-secret identifiers and target accounts. Use scripts/configure.mjs with installation.example.json in the owner's repository. | Never deploy placeholders or publish deployment history. Run the public scrub before sharing. |
| Credentials | Keep relay and APNs secrets in the owner's secret manager and Wrangler, CI credentials in GitHub secrets and device secrets in Keychain. | Never print or commit secrets. Check route policies for every new endpoint. |
| Shared data | Use revision compare-and-swap. Reread and merge after HTTP 409. | Preserve concurrent changes and unrelated handlers. |
| Actions | Verify webhook HMACs, deduplicate event IDs durably and allowlist actions. Never execute incoming text. | Confirm actual receipt by the intended agent. HTTP 202 only confirms acceptance. |
| Changes | Run npm test, npm run typecheck and npm run lint --workspace app. | Use hosted macOS or EAS for native validation. Record physical acceptance separately. |
| Release | Preserve fingerprint policy and explicit extension targets. Native changes require a new binary. | Verify TestFlight installation, pairing, visible push, widget refresh and action, Live Activity and OTA on device. APNs acceptance alone is insufficient. |

Every deployment needs a receiver. Follow [Action receiver setup](docs/INTEGRATION.md#action-receiver-setup-works-without-a-webhook).
Without a webhook use relay/scripts/consume-actions.mjs with a trusted local
handler reading JSON on stdin. Route report-feedback to agentId or the default
assistant with the complete report snapshot. Preserve task and button routing.
