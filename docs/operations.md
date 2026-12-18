# Running a shift

## Read the room

**Operations** opens on the last workspace. A new profile uses the workshop. A saved backdrop stays selected until you choose **Use workshop** or another scene in Settings. The floor fills the available space. Open the team dock with **Toggle team roster**. Pick a portrait for an agent or a workstation for its department, staffing and assignments. **Follow** tracks the selected agent when a 3D body is present. The dock and **Missions** work with the keyboard and in 2D. Press Escape or use the close button to dismiss the inspector. The inspector shows configuration before the first run and runtime details for live or recent executions. An unreported model stays unknown. Select **Chat** for the agent's sessions and **Operations** to return.

**Activity** shows run outcomes and automation decisions. The **Verified** filter requires verification. A successful process can still leave a blocked report. Consecutive waits share a count. Released holds stay in history and leave the active issues list. A run with repeated calls displays the number of copies the controller suppressed.

In **Missions**, **Operator brief** summarizes the last 24 hours locally and flags missed or deferred attempts. A local review routine marked `[operations-review]` with no script, line or unattended grants can save a numeric summary if admission prevents a model run. That summary uses the existing decision ledger and expires with its history. The previous successful delivery remains separate. A skipped repeating slot advances on its regular schedule.

**Report history** lists up to 100 retained results, including up to 12 earlier results per routine. Use **Details → Read reply** to open a scoped transcript. The history stores bounded evidence labels and outcomes. If the original answer is unavailable, verify the source separately before accepting anything. Removing a routine also removes that routine’s history.

Select the cycle count or use **View limits** in the expanded roster to distinguish a daily Night Shift allowance from the rolling token window, active jobs, approvals and scheduler health. A hold with no release time needs attention or another check. **Stop** opens a confirmation before interrupting supported work and blocking new agent launches. Check a CLI's workspace for any changes already made. The stop persists across restarts. The native desktop also requests a stop when draining the sidecar. Select **Emergency stop · Resume** to review and resume work. Enabled routines that have come due may run immediately.

## Staff and verify a mission

1. In **Team**, assign a specialist to dropshipping, print on demand, affiliate, arbitrage or marketing.
2. In **Missions**, reserve a desk with a template and a measurable question. Each agent can hold one open desk. Open **Inspect → Prepare in chat** and review the draft before sending. Staffing and planning alone never trigger model calls.
3. Read the response and check its sources. Specialist reports require both a successful source receipt and a matching citation for research credit. A file, a tool call or a process exit alone cannot close the assignment. The server retains bounded receipt labels. Check the full claim and source in the conversation.
4. Select a qualifying report from that specialist after the assignment began. For a direct conversation, choose its completed run and supply a dated public source that you checked yourself. This is an operator attestation. Describe the finding you verified. If the report is incomplete, confirm only a finding that actually satisfies the objective. Otherwise request new evidence or release the desk. An agent-reported mission step stays pending operator verification.
5. Check workshop placement separately. A saved copy or branch is evidence of delivery. Check installation and behavior in the destination before treating it as deployed.

A distinct accepted finding, reviewed paper listing or eligible verified outcome earns ten credits. Three in a week earn a one-time 15-credit bonus. The week begins Monday UTC. Spend credits on training, additional planning capacity and workshop cosmetics. No upgrade changes permissions, scheduling, model quotas or money limits.

## Run a paper trial

Use **Finance → Price calculator** before assigning research. Enter a comparable sale in USD to see the highest acquisition price that leaves 20% margin and 25% return on total cost. Both targets limit costs to 80% of the sale. The estimate includes purchase tax, overhead, selling fees, returns, packing and shipping. The defaults are illustrative. Replace them with costs for the exact product, destination and selling account. A blank override uses the displayed assumptions and an explicit zero remains zero. The calculator never saves a price or fills an evidence gap.

Choose a category to see the matching instructions. **Draft category research** prepares an unsent request for up to three new products. You can do this even when all slots are full. An imported listing can specify a `category` of `games`, `building`, `cards`, `accessories` or `general`.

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

- **Positive spread** filters open listings whose sold comparison exceeds the asking price before costs. **Sources** identifies incomplete listing or sale evidence. An open comparison that is at least 90 days old or newer than its listing observation needs a date or source refresh before new estimates or decisions.
- **Draft in chat** prepares an unsent request for the first two priority listings. Use **Draft source check** inside a listing for an individual request. A chat draft leaves all schedules unchanged.
- **Estimate costs** offers only listings with source inputs and missing costs during the open window. Select the applicable listings. The preview uses a percentage of the sold price plus a fixed selling fee, a shipping and packing amount, and a return allowance as a percentage of the sold price. Enter a basis for the estimates. Confirming fills blank costs only. Each listing keeps the basis and shows which values are estimates. Editing the sold price invalidates unchanged percentage-based estimates.
- **Review** includes listings ready to check and those still needing assumptions. Open a listing and check its sources and amounts before ranking. Estimates alone earn no credits. **Ranked** shows the reviewed shortlist. Paper outcomes remain separate from reconciled profit.
- **Below target** includes projections that miss the modeled ceiling. Only a subset support a decision. **Review a pass** requires a dated comparison less than 90 days old, observed on or after the sale, with a known asking price and assessed quality. The asking price and recorded expenses must exceed 80% of the sale even if every missing cost is zero. A default calculator estimate alone can never justify a pass.
- To confirm a pass, check the item and amounts, record the reason and confirm. An outstanding check must finish or be released first. With a matching specialist proposal you can explicitly confirm a pass alongside the accepted evidence. **Passed** keeps that decision visible and closes the listing for this trial. It cannot be ranked, edited or simulated. A reviewed exclusion earns research credit at most once per listing across trials. It can inform a Night Shift resale shortlist as an exclusion only.

Open **Missions → Opportunity funnel** to jump to a filtered list. The **Team** view and agent inspector summarize outcomes from the latest 24 hours of the available timeline, counting each run ID once. Historical blocked reports are separate from actively blocked agents. Use the blocker controls to inspect a loop, review evidence or check the corresponding limits.

The importer rejects the batch if any URL duplicates an existing or imported listing. It ignores imported reviews and outcomes. Evidence quality can be `unknown`, `limited` or `strong`. Check each source and fill missing costs before confirming a review. Rank is based on expected net divided by the comparison sale price. Expected net subtracts asking price, fees, shipping and return allowance. A simulated sale records a separate hypothetical net. The trial never purchases an item, contacts a seller, posts a listing or changes the ledger. The latest twelve prior trial shortlists remain available after starting subsequent trials.

### Assign one evidence check

1. In **Team**, assign the specialist to Arbitrage. In **Finance → Evidence checks**, choose **Assign next check**. The default arbitrage agent uses its existing department unless you reassign it.
2. Select an enabled local research routine and one or two listings. Recent positive spreads come first, followed by older positive comparisons, missing comparisons and other candidates. The selection applies once to the next manual or scheduled model run. The host never creates an extra run, adds a grant or edits the schedule. Worker pilots, scripts, linked workflows and privileged routines are excluded.
3. The routine receives listing IDs, names, public links without query parameters, observed prices and missing fields as untrusted input. A changed listing or routine invalidates a queued selection. **Release check** clears it without cancelling active work. Check the run before reassigning after an interruption. A restored workspace requires a fresh assignment.
4. Open **Review** on the floor or return to **Finance**. Compare each proposed amount against the original reply, product, date and source. A replacement sale needs the exact independent sale URL, must be recent and cannot postdate the observation. Accepting a replacement clears costs. Confirming proposed costs fills missing amounts only. A proposal alone never grants credit. Confirm a qualifying pass explicitly or rank separately after a full review.

The controller recognizes one `SY_FINDING` JSON object per line. It checks the exact URL against a nonempty web fetch on that run. A receipt establishes that the agent read a page. The operator checks relevance and amounts. Agent confidence (low, medium, high or unknown) is descriptive only. It never grants credit or changes the listing’s evidence quality. The archive keeps a fingerprint and display label instead of the URL. Inaccessible pages, unsupported fields and malformed lines stay out of the proposal.

```text
SY_FINDING {"listing":"<assigned listing ID>","field":"shipping","usd":3.50,"source":"https://example.org/rates"}
SY_FINDING {"listing":"<assigned listing ID>","field":"sale","usd":31,"soldAt":"2026-11-28","source":"https://example.org/sold/456"}
```

Supported cost fields are `fees`, `shipping` including packing, and `returns`. General specialist research can use a numbered item with `observed` or `rejected` to distinguish an evidenced rejection from a missing source. Keep explanations and caveats in the reply.

### Night Shift and research

When automatic focus selects a business shortlist, the builder waits for reviewed findings or paper evidence. A tactic or marketplace trend brief requires a sourced finding and excludes paper prices. A cycle consumes that evidence version once for the objective, even across a restart or daily reset. The request asks for a reviewable document with the mission’s filename. Inspect the document and assumptions before accepting. A saved Workshop copy still requires review and placement. A direct manual run or explicit focus override is separate. No skill, receipt or research assignment increases a permission or a spending limit.

## Read private financial results

The version 1 read model uses the operator's existing `agent/profit-ledger/rules.json` and `ledger.db` inside the workspace. It reads the current UTC month. A missing ledger is reported as unavailable. Recorded net includes original entries once, including marketing expenses. Marketing credit for a sale cannot increase total revenue. Monthly caps use the private policy's cost types and applicable cost of goods.

Match each entry to an actual statement and verify all costs before reconciling. Estimated entries prevent confirmation. The realized figure appears only for the confirmed snapshot. Changes require a new check. No paper result or skill credit enters this calculation. Keep ledgers, imports, private workspaces and backups outside this repository.

## Upgrade and recovery

Preserve the existing workspace and make a restorable volume backup before upgrading. The game creates `_switchyard.business.json` on first change. `GET /api/operations/status`, `GET /api/business` and `GET /api/runtimes` use the existing authenticated API. Business actions carry the current revision. A conflict means another window changed the state. Reopen the form with the latest values.

Use the [deployment rehearsal](dokploy.md#rehearse-an-upgrade) and [worker pilot](harnesses.md#pilot-an-isolated-scheduled-draft) before moving a schedule. Mixed mode preserves existing workflows. Worker routing starts off. The optional external-only setting disables remaining managed model jobs. Restore the prior revision on the same volume if the upgrade fails. Keep the old chat view accessible with `?view=chat` during the migration.
