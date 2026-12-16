# Running a shift

## Read the room

**Operations** opens on the last workspace. A new profile uses the workshop. A saved backdrop stays selected until you choose **Use workshop** or another scene in Settings. The floor fills the available space. Open the team dock with **Toggle team roster**. Pick a portrait for an agent or a workstation for its department, staffing and assignments. **Follow** tracks the selected agent when a 3D body is present. The dock and **Missions** work with the keyboard and in 2D. Press Escape or use the close button to dismiss the inspector. The inspector shows configuration before the first run and runtime details for live or recent executions. An unreported model stays unknown. Select **Chat** for the agent's sessions and **Operations** to return.

**Activity** expands the latest event into a timeline of persisted runs and automation decisions. Consecutive identical decisions share a row with a repeat count. The full history remains unchanged. Open an event to examine the execution ID, reported usage, business result, evidence and failures. **Issues** includes blocked and partial outcomes even when a process exited successfully. These stay out of **Completed**. Select the **blocked** count to distinguish agent holds from the latest routine reports and see the next steps. A past Night Shift hold can remain in history after the review queue clears. A disconnected view can retain its last snapshot. Check the connection indicator and refresh before acting on it.

Select the cycle count or use **View limits** in the expanded roster to distinguish a daily Night Shift allowance from the rolling token window, active jobs, approvals and scheduler health. A hold with no release time needs attention or another check. **Stop** opens a confirmation before interrupting supported work and blocking new agent launches. Check a CLI's workspace for any changes already made. The stop persists across restarts. The native desktop also requests a stop when draining the sidecar. Select **Emergency stop · Resume** to review and resume work. Enabled routines that have come due may run immediately.

## Staff and verify a mission

1. In **Team**, assign a specialist to dropshipping, print on demand, affiliate, arbitrage or marketing.
2. In **Missions**, reserve a desk with a template and a measurable question. Each agent can hold one open desk. Open **Inspect → Prepare in chat** and review the draft before sending. Staffing and planning alone never trigger model calls.
3. Read the response and check its sources. Specialist reports require both a successful source receipt and a matching citation for research credit. A file, a tool call or a process exit alone cannot close the assignment. The server retains bounded receipt labels. Check the full claim and source in the conversation.
4. Select a qualifying report from that specialist after the assignment began. For a direct conversation, choose its completed run and supply a dated public source that you checked yourself. This is an operator attestation. Describe the finding you verified. If the report is incomplete, confirm only a finding that actually satisfies the objective. Otherwise request new evidence or release the desk. An agent-reported mission step stays pending operator verification.
5. Check workshop placement separately. A saved copy or branch is evidence of delivery. Check installation and behavior in the destination before treating it as deployed.

A distinct accepted finding, reviewed paper listing or eligible verified outcome earns ten credits. Three in a week earn a one-time 15-credit bonus. The week begins Monday UTC. Spend credits on training, additional planning capacity and workshop cosmetics. No upgrade changes permissions, scheduling, model quotas or money limits.

## Run a paper trial

**Finance → Start $0 paper trial** opens a 14-day observation window. Log up to 30 distinct listings. Aim for 30 before drawing conclusions. Enter USD amounts. Leave an unknown cost blank and use zero only when verified. Include source dates, item condition, relevant differences, uncertainty and cost assumptions. **Import JSON** accepts an array of candidate records like the synthetic example below.

```json
[
  {
    "title": "Sample listing",
    "url": "https://example.org/items/123",
    "seen": "2026-12-01",
    "ask": 18,
    "comp": "https://example.org/sold/456",
    "soldAt": "2026-11-28",
    "sold": 31,
    "fees": null,
    "shipping": null,
    "returns": null,
    "quality": "limited",
    "notes": "One comparison. Verify condition and all costs."
  }
]
```

**Reading the queue**

- **Positive spread** filters open listings whose sold comparison exceeds the asking price before costs. **Sources** identifies incomplete listing or sale evidence. A comparison at least 90 days older than the observation gets a reminder to recheck it.
- **Draft source check** prepares an unsent chat message for the arbitrage specialist, or the selected agent if the desk is unstaffed. The batch draft includes only listings missing source inputs. Inspect a single item to target it directly. Check the recipient and draft before sending. A separate specialist routine can cover different products.
- **Estimate costs** offers only listings with source inputs and missing costs during the open window. Select the applicable listings. The preview uses a percentage of the sold price plus a fixed selling fee, a shipping and packing amount, and a return allowance as a percentage of the sold price. Enter a basis for the estimates. Confirming fills blank costs only. Each listing keeps the basis and shows which values are estimates. Editing the sold price invalidates unchanged percentage-based estimates.
- **Review** includes listings ready to check and those still needing assumptions. Open a listing and check its sources and amounts before ranking. Estimates alone earn no credits. **Ranked** shows the reviewed shortlist. Paper outcomes remain separate from reconciled profit.

The importer rejects the batch if any URL duplicates an existing or imported listing. It ignores imported reviews and outcomes. Evidence quality can be `unknown`, `limited` or `strong`. Check each source and fill missing costs before confirming a review. Rank is based on expected net divided by the comparison sale price. Expected net subtracts asking price, fees, shipping and return allowance. A simulated sale records a separate hypothetical net. The trial never purchases an item, contacts a seller, posts a listing or changes the ledger. The latest twelve prior trial shortlists remain available after starting subsequent trials.

## Read private financial results

The version 1 read model uses the operator's existing `agent/profit-ledger/rules.json` and `ledger.db` inside the workspace. It reads the current UTC month. A missing ledger is reported as unavailable. Recorded net includes original entries once, including marketing expenses. Marketing credit for a sale cannot increase total revenue. Monthly caps use the private policy's cost types and applicable cost of goods.

Match each entry to an actual statement and verify all costs before reconciling. Estimated entries prevent confirmation. The realized figure appears only for the confirmed snapshot. Changes require a new check. No paper result or skill credit enters this calculation. Keep ledgers, imports, private workspaces and backups outside this repository.

## Upgrade and recovery

Preserve the existing workspace and make a restorable volume backup before upgrading. The game creates `_switchyard.business.json` on first change. `GET /api/operations/status`, `GET /api/business` and `GET /api/runtimes` use the existing authenticated API. Business actions carry the current revision. A conflict means another window changed the state. Reopen the form with the latest values.

Use the [deployment rehearsal](dokploy.md#rehearse-an-upgrade) and [worker pilot](harnesses.md#pilot-an-isolated-scheduled-draft) before moving a schedule. Mixed mode preserves existing workflows. Worker routing starts off. The optional external-only setting disables remaining managed model jobs. Restore the prior revision on the same volume if the upgrade fails. Keep the old chat view accessible with `?view=chat` during the migration.
