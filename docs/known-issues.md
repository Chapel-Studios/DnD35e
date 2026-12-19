# Accepted Known Issues

This is the register of behavior we know is imperfect and have **deliberately accepted** rather than fixed. Each entry records what can go wrong, how anyone would notice, why we accepted it, and what would make us look at it again.

Use this file to:

- check whether a reported bug is already known and accepted before investigating it;
- re-evaluate accepted issues when their trigger conditions change (new milestone, new feature, player reports);
- keep design docs short: phase specs link here instead of repeating edge-case lists.

An issue does **not** belong here if it's a bug we intend to fix. Put those in the relevant phase checklist or the [post-release wishlist](migration-plan/post-release/WISHLIST.md).

---

## How to add an entry

1. Add a row to the [Index](#index) with the next ID (`KI-NNN`). IDs are never reused.
2. Add the entry under its area section using the template below. Create a new area section if none fits.
3. Link to the entry from the design doc or phase spec that owns the behavior.

```markdown
### KI-NNN — Short title

- **Status**: Accepted | Revisit | Resolved (link) | Superseded (link)
- **Accepted**: milestone/phase/story, date
- **Case**: what has to happen for the issue to occur.
- **Outcome**: what goes wrong.
- **Signal**: how the GM or player notices (notification key, visible state), or "None".
- **Recovery**: what a user does to correct it.
- **Why accepted**: the cost of preventing it versus how rare or harmless it is.
- **Revisit when**: concrete triggers for re-evaluating.
```

When an entry is fixed, set its status to `Resolved` with a link to the change rather than deleting it, so the history of decisions stays searchable.

---

## Index

| ID | Area | Title | Status |
|---|---|---|---|
| [KI-001](#ki-001--simultaneous-shots-from-one-stack) | Ammunition | Simultaneous shots from one stack | Accepted |
| [KI-002](#ki-002--attack-card-update-fails-after-spending) | Ammunition | Attack card update fails after spending | Accepted |
| [KI-003](#ki-003--late-hit-after-recovery) | Ammunition | Late hit after recovery | Accepted |
| [KI-004](#ki-004--attack-undone-after-recovery) | Ammunition | Attack undone after recovery | Accepted |
| [KI-005](#ki-005--recovered-shot-hits-after-the-stack-is-empty) | Ammunition | Recovered shot hits after the stack is empty | Accepted |
| [KI-006](#ki-006--recovery-fails-partway) | Ammunition | Recovery fails partway | Accepted |
| [KI-007](#ki-007--hit-report-to-the-gm-fails) | Ammunition | Hit report to the GM fails | Accepted |
| [KI-008](#ki-008--queued-shots-stack-was-deleted) | Ammunition | Queued shot's stack was deleted | Accepted |
| [KI-009](#ki-009--recovery-undo-clicked-twice) | Ammunition | Recovery Undo clicked twice | Accepted |
| [KI-010](#ki-010--retarget-button-intermittently-still-visible-after-a-historical-aoo-attack) | Attacks of Opportunity | Retarget button intermittently still visible after a historical AoO attack | Revisit |

---

## Ammunition (poc.10 Stories F and U)

Spec: [phase-10-basic-combat.md — Ammo recovery](migration-plan/poc/phase-10-basic-combat.md#ammo-recovery--story-u).

**Shared rationale.** Only the active GM writes ammunition. Spending, refunding and recovery deliberately use no locks, per-stack receipts or per-shot reconciliation; the Attack card's `ammoSpend` is the single record of a shot, and the Combat recovery queue is keyed per shot so concurrent writes merge server-side. Each case below needs either near-simultaneous actions on one stack or a failed document update. Every outcome is corrected by editing the Ammo stack's quantity by hand.

**Revisit the whole area when**: players report miscounted ammunition; ammunition becomes economically significant (e.g. expensive magic ammunition in alpha); multiple GMs or automation can spend from the same stack concurrently; or Foundry adds atomic increments or transactions.

### KI-001 — Simultaneous shots from one stack

- **Status**: Accepted
- **Accepted**: poc.10 Story U, 2026-12-13
- **Case**: two shots from the same Ammo stack settle at the same instant.
- **Outcome**: the stack quantity is read, decremented and written for each shot; both can read the same starting value, so one decrement is lost.
- **Signal**: None.
- **Recovery**: reduce the stack quantity by one.
- **Why accepted**: one player can't fire twice at once; it needs two attackers sharing one stack, settling within one round-trip. A lock added complexity throughout the ammunition code.
- **Revisit when**: shared party ammunition stacks or automated multi-attacks become common.

### KI-002 — Attack card update fails after spending

- **Status**: Accepted
- **Accepted**: poc.10 Story U, 2026-12-13
- **Case**: the Ammo stack update succeeds but the Attack card update recording the spend fails.
- **Outcome**: the card stays `pending`; retrying settlement spends a second shot.
- **Signal**: settlement error notification (`srd35e.COMBAT.AmmoSettlementPending`).
- **Recovery**: add one back to the stack.
- **Why accepted**: requires a rejected chat-message update immediately after a successful item update. Preventing it needed per-attempt receipts on every stack.
- **Revisit when**: card update failures are observed in practice.

### KI-003 — Late hit after recovery

- **Status**: Accepted
- **Accepted**: poc.10 Story U, 2026-12-13
- **Case**: a shot is recovered (manually or at combat end) before its defense is resolved, and the attack then hits.
- **Outcome**: the shot stays recovered even though ordinary ammunition that hits is destroyed.
- **Signal**: None.
- **Recovery**: reduce the stack quantity by one.
- **Why accepted**: requires recovering mid-combat while a defense is still pending. Withdrawing it would mean reversing an already-posted recovery.
- **Revisit when**: GMs routinely recover mid-combat.

### KI-004 — Attack undone after recovery

- **Status**: Accepted
- **Accepted**: poc.10 Story U, 2026-12-13
- **Case**: an attack is undone after its shot was already recovered.
- **Outcome**: the shot is refunded on top of the recovery, so the stack gains one extra.
- **Signal**: `srd35e.COMBAT.AMMO_RECOVERY.AttackUndoCheck` warning naming the owner and stack.
- **Recovery**: reduce the stack quantity by one.
- **Why accepted**: avoids per-shot reconciliation between recovery cards and attack Undo.
- **Revisit when**: attack Undo after recovery becomes a common workflow.

### KI-005 — Recovered shot hits after the stack is empty

- **Status**: Accepted
- **Accepted**: poc.10 Story U, 2026-12-13
- **Case**: outside combat, a shot is recovered immediately, the stack is then spent to zero, and the original attack resolves as a hit.
- **Outcome**: the stack can't drop below zero, so the destroyed shot isn't removed.
- **Signal**: `srd35e.COMBAT.AMMO_RECOVERY.RecoveredAmmoAlreadySpent` warning.
- **Recovery**: none needed beyond awareness; the stack is already empty.
- **Why accepted**: negative quantities are invalid; the discrepancy is one shot.
- **Revisit when**: out-of-combat recovery is reworked.

### KI-006 — Recovery fails partway

- **Status**: Accepted
- **Accepted**: poc.10 Story U, 2026-12-13
- **Case**: during recovery, an Ammo stack update is rejected (or another error occurs) after some stacks were adjusted.
- **Outcome**: shots are removed from the queue before rolling, so unprocessed shots are lost, and no recovery card (and so no Undo) is posted for stacks already adjusted.
- **Signal**: `srd35e.COMBAT.AMMO_RECOVERY.Failed` error notification.
- **Recovery**: check the affected stacks and correct quantities by hand.
- **Why accepted**: removing shots first means a failure loses recovery rather than recovering twice. Rollback machinery wasn't worth it for a rejected item update.
- **Revisit when**: recovery failures are observed in practice.

### KI-007 — Hit report to the GM fails

- **Status**: Accepted
- **Accepted**: poc.10 Story U, 2026-12-13
- **Case**: a non-GM resolves a hit, but the request asking the active GM to withdraw the shot from recovery fails (no active GM, socket timeout).
- **Outcome**: the shot stays queued (or recovered, outside combat) as a presumed miss.
- **Signal**: `srd35e.COMBAT.AMMO_RECOVERY.Failed` error notification on the resolving client.
- **Recovery**: reduce the stack by one after recovery, or ignore the extra shot.
- **Why accepted**: GM requests already fail loudly; retry infrastructure isn't justified for one shot.
- **Revisit when**: GM-request reliability is reworked generally.

### KI-008 — Queued shot's stack was deleted

- **Status**: Accepted
- **Accepted**: poc.10 Story U, 2026-12-13
- **Case**: an Ammo stack is deleted while it still has shots in the recovery queue.
- **Outcome**: those shots are discarded at recovery; nothing is recovered for them.
- **Signal**: `srd35e.COMBAT.AMMO_RECOVERY.StackUnavailable` warning naming the ammunition.
- **Recovery**: add recovered ammunition to another stack by hand if desired.
- **Why accepted**: there is no stack to return them to; failing instead would block ending combat.
- **Revisit when**: ammunition stacks can be merged or split automatically.

### KI-009 — Recovery Undo clicked twice

- **Status**: Accepted
- **Accepted**: poc.10 Story U, 2026-12-13
- **Case**: the active GM clicks Undo on the same recovery card in two renderings (for example, the chat log and a popped-out chat) before the first Undo finishes.
- **Outcome**: both Undos can pass the stock check, so the recovered ammunition is deducted twice and the shots re-queued twice (the second re-queue is harmless because the queue is keyed per shot).
- **Signal**: None.
- **Recovery**: add the recovered quantity back to each affected stack.
- **Why accepted**: only the active GM can Undo, the window is one round-trip, and each rendering disables its own button on click. Serializing Undo across renderings reintroduces the promise-queue machinery removed in the architecture review.
- **Revisit when**: duplicate Undo is observed in practice.

## Attacks of Opportunity (poc.10 Story G)

Spec: [phase-10-basic-combat.md — Attacks of Opportunity](migration-plan/poc/phase-10-basic-combat.md#story-g--attacks-of-opportunity).

### KI-010 — Retarget button intermittently still visible after a historical AoO attack

- **Status**: Revisit
- **Accepted**: poc.10 Story R PR feedback round, 2026-12-19
- **Case**: the GM attacks the historical provoker from the AoO HUD without selecting a target or spending normal actions (`tests/e2e/threatened-squares.spec.ts` — "GM attacks the historical provoker..."). Observed intermittently (failed 2 of 3 consecutive full-suite runs; passed cleanly the other).
- **Outcome**: the attack card's `[data-action="retarget"]` control is still present a few seconds after the attack resolves, where it's expected to have been removed.
- **Signal**: only surfaces as an E2E assertion timeout; not reported from manual play.
- **Recovery**: none observed needed in manual play; unconfirmed whether this is a cosmetic UI race or purely a test-timing artifact.
- **Why not root-caused now**: discovered as a side effect of unrelated Story R PR-feedback work (flanking/threat badge fixes); not touched by that change. Chasing a non-reproducing intermittent failure wasn't a good use of time against a PR that didn't introduce it.
- **Revisit when**: a player reports a stuck retarget button, or this failure is seen again while touching AoO/attack-card code.

---
