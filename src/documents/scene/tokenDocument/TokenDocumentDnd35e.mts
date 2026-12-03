import type { ActorDnd35e } from '@actors/baseActor/index.mjs';
import { applyChargedAE } from '@actors/creature/logic/combatConditionAEs.mjs';
import type { TokenResourceData } from '@client/canvas/placeables/token.mjs';
import type { TokenMovementOperation } from '@client/documents/_types.mjs';
import type { DatabaseCreateCallbackOptions, DatabaseUpdateOperation } from '@common/abstract/_types.mjs';
import type { ActionEconomyType } from '@constants/actionEconomy.mjs';
import { CHARGED_CONDITION_ID } from '@constants/conditions.mjs';
import { SIZE_REACH, SIZE_TOKEN_DIMENSIONS } from '@constants/sizes.mjs';
import { observeProvokingMovement, reportProvocationError } from '@documents/combat/aoo/detection.mjs';
import { findBonusMovementCombat, requestBonusMovement, settleBonusMovement } from '@documents/combat/bonusRoundMovement.mjs';
import { getActiveBonusBudgetId, getActiveBonusRound, getBonusRounds, runBonusRoundTask } from '@documents/combat/bonusRoundStore.mjs';
import { clearChargedThisTurn, getActionEconomy, markChargedThisTurn, refundAction, spendAction } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatantDnd35e } from '@documents/combat/combatant/CombatantDnd35e.mjs';
import type { MovementSession, MovementSessionCategory } from '@documents/combat/combatant/movementSession.mjs';
import { getMovementSession, setMovementSession } from '@documents/combat/combatant/movementSession.mjs';
import type { CombatDnd35e } from '@documents/combat/CombatDnd35e.mjs';
import { getDisplayName } from '@documents/document/logic/index.mjs';
import { getDocumentMasks } from '@documents/document/sheet/maskMap.mjs';
import { getTokenGmViewMode } from '@documents/token/logic/gmViewMode.mjs';
import {
  CHARGE_MOVEMENT_ACTION,
  DOUBLE_MOVE_MOVEMENT_ACTION,
  FIVE_FOOT_STEP_MOVEMENT_ACTION,
  WALK_MOVEMENT_ACTION,
  WITHDRAW_MOVEMENT_ACTION,
} from '@documents/token/logic/movementActionGating.mjs';
import { getMovementBudget } from '@documents/token/logic/movementBudget.mjs';
import { isWithinReach } from '@documents/token/logic/reach.mjs';
import type { TokenDnd35e } from '@documents/token/TokenDnd35e.mjs';
import { useSettingsStore } from '@settings/index.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';
import type { MoveActionCardData, MoveActionCardFlags } from '@source/dice/index.mjs';
import { buildMoveActionCard, buildMoveActionCardContent, upsertMoveActionCard } from '@source/dice/index.mjs';

import type { SceneDnd35e } from '../SceneDnd35e.mjs';

/** Full-round movement actions: always spend move + standard outright, regardless of distance covered, and never participate in the per-turn cumulative movement session. */
const FULL_ROUND_MOVEMENT_ACTIONS = new Set<string>([
  CHARGE_MOVEMENT_ACTION,
  WITHDRAW_MOVEMENT_ACTION,
  DOUBLE_MOVE_MOVEMENT_ACTION,
]);

/** Actions excluded from the ordinary cumulative movement session's cost accounting — full-round moves are tracked atomically instead (see `#reconcileFullRoundMove()`). Drop Prone/Stand Up no longer appear here at all: they're instant Token HUD clicks (see `TokenHudDnd35e#onMovementAction`/`proneToggle.mts`) that never enter the movement/waypoint pipeline. */
const NON_SESSION_MOVEMENT_ACTIONS = new Set<string>(FULL_ROUND_MOVEMENT_ACTIONS);

class TokenDocumentDnd35e<TParent extends SceneDnd35e | null = SceneDnd35e | null> extends TokenDocument<TParent> {
  protected override async _preCreate(
    data: this['_source'],
    options: DatabaseCreateCallbackOptions,
    user: foundry.documents.BaseUser
  ): Promise<boolean | void> {
    const result = await super._preCreate(data, options, user);
    if (result === false) return false;

    const actor = this.actor;
    const size = actor?.system?.size;
    if (size && size in SIZE_TOKEN_DIMENSIONS) {
      const dim = SIZE_TOKEN_DIMENSIONS[size];
      this.updateSource({ width: dim, height: dim });
    }

    // Concealment is a persisted (GM/owner-editable) baseline, not a derived stat - every newly
    // placed token starts unconcealed regardless of whatever value a previous placement left on
    // the actor. Skipped for linked tokens (mirrors core's own `isLinked` guard before touching
    // `delta` above) - a linked actor has no ActorDelta to write into, and its concealment is
    // shared, real character state that shouldn't be reset just because a new token references it.
    if (!this.isLinked) {
      this.updateSource({ delta: { system: { defense: { concealment: 0 } } } });
    }
  }

  protected override async _preUpdateMovement(
    movement: DeepReadonly<Omit<TokenMovementOperation, 'autoRotate' | 'showRuler'>>
      & Pick<TokenMovementOperation, 'autoRotate' | 'showRuler'>,
    operation: Partial<DatabaseUpdateOperation<TParent>>
  ): Promise<boolean | void> {
    const result = await super._preUpdateMovement(movement, operation);
    if (result === false) return false;
    if ((operation as { isUndo?: boolean }).isUndo) return;
    const action = movement.passed?.waypoints.at(-1)?.action;
    if (!action || action === 'displace') return;
    const combat = game.combat;
    if (!combat?.started || !getActiveBonusRound(combat) || !this.id) return;
    const combatant = combat.getCombatantsByToken(this.id)[0] as CombatantDnd35e | undefined;
    if (!combatant || combatant.token?.uuid !== this.uuid) return;
    if (getActiveBonusBudgetId(combat, combatant.id) === null) {
      ui.notifications.warn(game.i18n.localize('dnd35e.COMBAT.BONUS_ROUND.NotCurrentParticipant'));
      return false;
    }
    try {
      await requestBonusMovement(combat, combatant.id, movement.id);
    } catch (error) {
      console.error('dnd35e | Could not authorize bonus movement', error);
      ui.notifications.error(game.i18n.localize('dnd35e.COMBAT.BONUS_ROUND.MovementAuthorizationFailed'));
      return false;
    }
  }

  /**
   * Viewer-aware nameplate text (poc.10 Story I HUD extension, refined per review). The
   * token's own stored `name` is the "default, pulls from the sheet" state only when it
   * still matches the actor's true (unmasked) name — in that case a non-GM viewer with an
   * active name mask sees the masked value, and a GM sees the true value unless they've
   * toggled this token into preview ("play") mode via the Token HUD (`gmViewMode.mts`). The
   * moment a GM customizes a placed token's name (or its prototype token's name, inherited
   * at placement) away from the actor's true name, that's an explicit per-instance override
   * and always wins, for every viewer and both link states and regardless of the preview
   * toggle — it must never be silently replaced by a mask. Works identically for linked and
   * unlinked tokens: `this.actor` resolves to the real actor or the synthetic
   * (ActorDelta-overlaid) actor either way, and both can carry their own Secret AE.
   *
   * The actor's "true" name is resolved through `getDisplayName()` against
   * `system.nameFormula` (same helper `ActorDnd35e#name`/`ItemDnd35e#name` use), not just
   * the raw `_source.name` — an ordinary AE override redirected onto
   * `system.nameFormula.formula` (`resolveChangeKey.mts`) can make the actor's effective
   * name diverge from its source name, and Foundry copies the actor's *effective* name
   * into a newly placed token. Comparing the stored name against the raw source name only
   * would therefore misclassify such a token as a deliberate custom override (bypassing its
   * mask entirely) or, the other direction, show a stale source-name snapshot even to the
   * GM once an override changes the effective name after placement. The stored name is
   * still "default" if it matches EITHER the source or the effective name — covers tokens
   * placed before vs. after such a divergence existed — while a value matching neither is
   * still recognized as a deliberate per-token rename.
   *
   * Reads `this._source?.name` rather than `super.name`: schema fields are defined as
   * own-instance properties by `DataModel#_initialize()`, not prototype accessors, so
   * `super.name` can't see them and always resolves to `undefined` here. `ItemDnd35e#name`
   * and `ActorDnd35e#name` already avoid `super.name` for the same reason.
   */
  override get name (): string {
    const storedName = this._source?.name ?? '';
    const actor = this.actor;
    if (!actor) return storedName;

    const sourceActorName = (actor as unknown as { _source?: { name?: string } })._source?.name ?? '';
    const effectiveActorName = getDisplayName(sourceActorName, actor.system, actor);

    if (storedName !== sourceActorName && storedName !== effectiveActorName) return storedName;

    if (getTokenGmViewMode(this) === 'true') return effectiveActorName;

    const masks = getDocumentMasks(actor);
    const masked = masks?.name;
    return typeof masked === 'string'
      ? masked
      : effectiveActorName;
  }

  /**
   * Viewer-aware HP bar data (poc.10 Story I HUD extension). Only the `hp` attribute is
   * mask-substituted — this only ever matches this system's one configured bar attribute
   * (`prototypeToken.bar1.attribute === 'hp'`, see `buildPrototypeTokenDefaults.mts`); any
   * other configured bar attribute passes through untouched. A GM sees true values unless
   * this token has been toggled into preview ("play") mode via the Token HUD.
   */
  override getBarAttribute (barName: string, options?: { alternative?: string }): TokenResourceData | null {
    const data = super.getBarAttribute(barName, options);
    if (!data || data.attribute !== 'hp' || getTokenGmViewMode(this) === 'true' || !this.actor) return data;

    const masks = getDocumentMasks(this.actor);
    const maskedCurrent = masks?.['system.hp.current'];
    const maskedMax = masks?.['system.hp.max'];
    if (typeof maskedCurrent !== 'number' && typeof maskedMax !== 'number') return data;

    return {
      ...data,
      value: typeof maskedCurrent === 'number' ? maskedCurrent : data.value,
      max: typeof maskedMax === 'number' ? maskedMax : data.max,
    };
  }

  /**
   * Every remaining custom movement action (Drop Prone/Stand Up excepted — those are instant
   * Token HUD clicks now, see `TokenHudDnd35e#onMovementAction`/`proneToggle.mts`, and never
   * create a movement operation at all) routes here to spend action economy via
   * `#consumeMovementActionEconomy()`.
   */
  protected override _onUpdateMovement(
    movement: DeepReadonly<TokenMovementOperation>,
    operation: Partial<DatabaseUpdateOperation<TParent>>,
    user: User
  ): void {
    super._onUpdateMovement(movement, operation, user);

    const actor = this.actor;
    if (!actor) return;

    void observeProvokingMovement(this, movement, !!(operation as { isUndo?: boolean }).isUndo).catch(reportProvocationError);

    // Foundry's native movement Undo (Ctrl+Z / `TokenDocument#revertRecordedMovement`) snaps
    // the token back and marks the operation `isUndo: true`. `operation` is typed as the
    // generic `DatabaseUpdateOperation` here, but Token updates always carry the richer
    // `EmbeddedTokenUpdateOperation` shape at runtime (see `scene.d.mts`), which does.
    if ((operation as { isUndo?: boolean }).isUndo) {
      if (game.user?.id === user.id) {
        void this.#reconcileUndoneMovement(movement, actor, false).catch(error => {
          console.error('dnd35e | Could not reconcile movement Undo', error);
          ui.notifications.error(game.i18n.localize('dnd35e.COMBAT.BONUS_ROUND.MovementRecoveryRequired'));
        });
      }
      if (game.user?.isGM && game.users.activeGM?.id === game.user.id) {
        void this.#reconcileUndoneMovement(movement, actor, true).catch(error => {
          console.error('dnd35e | Could not reconcile bonus movement Undo', error);
          ui.notifications.error(game.i18n.localize('dnd35e.COMBAT.BONUS_ROUND.MovementRecoveryRequired'));
        });
      }
      return;
    }

    const bonusCombat = findBonusMovementCombat(this, movement.id);
    if (bonusCombat) {
      if (game.user?.isGM && game.users.activeGM?.id === game.user.id) {
        void settleBonusMovement(this, movement.id, user.id, (combat, budgetId) =>
          this.#consumeMovementActionEconomy(movement, actor, combat, budgetId)
        ).catch(error => {
          console.error('dnd35e | Could not settle bonus movement', error);
          ui.notifications.error(game.i18n.localize('dnd35e.COMBAT.BONUS_ROUND.MovementRecoveryRequired'));
        });
      }
      return;
    }
    if (game.user?.id === user.id) {
      void this.#consumeMovementActionEconomy(movement, actor).catch(error => {
        console.error('dnd35e | Could not account for movement', error);
        ui.notifications.error(game.i18n.localize('dnd35e.COMBAT.BONUS_ROUND.MovementRecoveryRequired'));
      });
    }
  }

  /**
   * Spends the move/standard action(s) a just-completed movement consumed (see
   * phase-10-basic-combat.md §10.6), posting the Move Action Spent chat card. Only runs
   * during an active encounter — outside combat there's no action economy to track.
   * Foundry's movement pipeline has no dedicated "which action was selected" field on
   * `movement` itself, so the movement action is read from the last completed waypoint's
   * `.action`.
   *
   * `displace` waypoints (the Move Action Undo snap-back — see `snapTokenToPosition()`) never
   * carry a real cost and must never be accounted for here, or an Undo would look like a
   * brand-new chargeable move.
   *
   * `charge`/`withdraw`/`doubleMove` are full-round actions: always spend a move + standard
   * action outright, in a single one-shot chat card, regardless of distance covered (see
   * `#performFullRoundMove()`). Everything else (`walk`/`run`/`crawl`/fly/swim/climb/burrow/
   * `fiveFootStep`) participates in the per-turn cumulative movement session (see
   * `#consumeSessionMovement()`/`movementSession.mts`), which accumulates cost across
   * multiple partial drags in the same turn. Ordinary walking starts as a protected step
   * and upgrades to normal movement when its cumulative distance exceeds 5 feet.
   */
  async #consumeMovementActionEconomy(
    movement: DeepReadonly<TokenMovementOperation>, actor: ActorDnd35e,
    recordedCombat?: CombatDnd35e, recordedBudgetId?: string
  ): Promise<void> {
    const combat = recordedCombat ?? game.combat;
    if (!combat?.started) return;

    const tokenId = this.id;
    if (!tokenId) return;
    const combatant = combat.getCombatantsByToken(tokenId)[0] as CombatantDnd35e | undefined;
    if (!combatant) return;

    const movementAction = (movement.passed?.waypoints ?? []).at(-1)?.action;
    if (!movementAction || movementAction === 'displace') return;

    const bonusRoundId = recordedBudgetId ?? getActiveBonusBudgetId(combat, combatant.id);
    if (bonusRoundId === null) {
      ui.notifications.warn(game.i18n.localize('dnd35e.COMBAT.BONUS_ROUND.NotCurrentParticipant'));
      return;
    }
    if (bonusRoundId !== undefined && recordedBudgetId === undefined) {
      const round = getActiveBonusRound(combat);
      const participant = round?.currentIndex === null || round?.currentIndex === undefined
        ? undefined
        : round.participants[round.currentIndex];
      if (!participant?.grants.some(grant => grant === 'move' || grant === 'standard' || grant === 'fullRound')) {
        ui.notifications.warn(game.i18n.localize('dnd35e.COMBAT.BONUS_ROUND.NoMovementGrant'));
        return;
      }
      if (!combat.uuid) throw new Error('Cannot track bonus movement without a combat UUID.');
    }
    const { measurement: { convertToLocalizedDistance } } = useSettingsStore();
    const cost = movement.passed?.cost ?? 0;
    const priorPosition = { x: movement.origin.x, y: movement.origin.y, elevation: movement.origin.elevation };

    if (FULL_ROUND_MOVEMENT_ACTIONS.has(movementAction)) {
      const budget = convertToLocalizedDistance(getMovementBudget(actor, movementAction));
      await this.#performFullRoundMove(combatant, actor, movementAction, cost, budget, priorPosition, movement.id, bonusRoundId);
      return;
    }

    await this.#consumeSessionMovement(combatant, actor, movementAction, cost, priorPosition, movement.id, bonusRoundId);
  }

  /**
   * Charge/Withdraw/Double Move: always a full-round action (spends move + standard
   * outright), resolved immediately in its own one-shot chat card — unlike ordinary
   * movement, these aren't split across a turn's multiple partial drags, so there's no
   * cumulative session to track. If the actions aren't both available (e.g. already spent
   * elsewhere this turn), the move is flagged over-budget with no snap-back position (this
   * mirrors the "insufficient actions" case in `#consumeSessionMovement()` rather than
   * silently succeeding with nothing spent).
   *
   * `movementId` (the drag's `movement.id`) is stashed on the movement session purely so
   * Foundry's native movement Undo (Ctrl+Z) can later tell whether this specific drag got
   * reverted (see `#reconcileUndoneMovement()`) — full-round moves are otherwise untouched
   * by the session's cumulative-cost bookkeeping.
   */
  async #performFullRoundMove(
    combatant: CombatantDnd35e,
    actor: ActorDnd35e,
    movementAction: string,
    cost: number,
    budget: number,
    priorPosition: { x: number; y: number; elevation: number },
    movementId: string,
    bonusRoundId?: string
  ): Promise<void> {
    const spent = await spendAction(combatant, ['move', 'standard'], bonusRoundId);
    if (!spent) {
      const data: MoveActionCardData = { spent: [], cost, budget, overBudget: true, overBudgetReason: 'insufficientActions' };
      await buildMoveActionCard(combatant, actor, movementAction, data, null, ...(bonusRoundId === undefined ? [] : [bonusRoundId]));
      return;
    }

    const messageId = await buildMoveActionCard(combatant, actor, movementAction, { spent, cost, budget, overBudget: false, movementIds: [movementId] }, priorPosition, ...(bonusRoundId === undefined ? [] : [bonusRoundId]));
    // dnd35e type-fix: `TokenDocument#object` reports the core `Token<this>` type, not the
    // registered `CONFIG.Token.objectClass` subclass (see CombatDnd35e's matching
    // Combatant cast) — same for `canvas.tokens.placeables`, which is core-typed too.
    const attackerToken = this.object as unknown as TokenDnd35e | null;
    const reach = SIZE_REACH[actor.system.size] ?? 1;
    const reachedTarget = movementAction === CHARGE_MOVEMENT_ACTION && attackerToken
      ? (canvas.tokens?.placeables ?? []).some((target) =>
        target.actor
          && target.document.disposition !== this.disposition
          && isWithinReach(attackerToken, target as unknown as TokenDnd35e, reach)
      )
      : false;
    const session = getMovementSession(combatant, bonusRoundId);
    await setMovementSession(combatant, {
      ...session,
      fullRoundMoves: [...session.fullRoundMoves, { movementId, spentTiers: spent, messageId, charged: reachedTarget }],
    }, bonusRoundId);
    if (reachedTarget) {
      await markChargedThisTurn(combatant, bonusRoundId);
      await applyChargedAE(actor);
    }
  }

  /**
   * Ordinary movement (walk/run/crawl/fly/swim/climb/burrow/fiveFootStep) accumulates into
   * the combatant's per-turn movement session (see `movementSession.mts`) instead of being
   * judged independently drag-by-drag. A step provisionally reserves the move action;
   * a full attack can claim that reservation without invalidating the step. Only the
   * newly required action tiers are spent when walking upgrades to a move or double move.
   */
  async #consumeSessionMovement(
    combatant: CombatantDnd35e,
    actor: ActorDnd35e,
    movementAction: string,
    stepCost: number,
    priorPosition: { x: number; y: number; elevation: number },
    movementId: string,
    bonusRoundId?: string
  ): Promise<void> {
    if (stepCost <= 0) return; // a zero-length confirming drag has nothing to account for

    const { measurement: { convertToLocalizedDistance } } = useSettingsStore();
    const session = getMovementSession(combatant, bonusRoundId);
    const cumulativeCost = session.cumulativeCost + stepCost;
    const stepBudget = convertToLocalizedDistance(1);
    const explicitStep = movementAction === FIVE_FOOT_STEP_MOVEMENT_ACTION;
    const category: MovementSessionCategory = explicitStep
      || (movementAction === WALK_MOVEMENT_ACTION && cumulativeCost <= stepBudget && session.category !== 'normal' && !session.fullRoundMoves.length)
      ? 'step'
      : 'normal';
    const budget = category === 'step'
      ? convertToLocalizedDistance(1)
      : convertToLocalizedDistance(getMovementBudget(actor, movementAction));

    const mixedCategory = (explicitStep && (session.category === 'normal' || session.fullRoundMoves.length > 0))
      || (session.lastMovementAction === FIVE_FOOT_STEP_MOVEMENT_ACTION && !explicitStep);
    const firstOrigin = session.firstOrigin ?? priorPosition;

    let spentTiers = session.spentTiers;
    let overBudget = false;
    let overBudgetReason: MoveActionCardData['overBudgetReason'];

    if (mixedCategory) {
      overBudget = true;
      overBudgetReason = 'mixedMovement';
    } else if (category === 'step') {
      if (cumulativeCost > budget) {
        overBudget = true;
        overBudgetReason = 'fiveFootStep';
      } else if (session.fullRoundMoves.length || getActionEconomy(combatant, bonusRoundId).used.chargedThisTurn) {
        overBudget = true;
        overBudgetReason = 'mixedMovement';
      } else if (spentTiers.length === 0 && !getActionEconomy(combatant, bonusRoundId).used.fullAttackUsed
        && (getActionEconomy(combatant, bonusRoundId).actions.move > 0
          || (bonusRoundId !== undefined && getActionEconomy(combatant, bonusRoundId).actions.standard > 0))) {
        const spent = await spendAction(combatant, ['move'], bonusRoundId);
        if (spent) spentTiers = [...spentTiers, ...spent];
        else {
          overBudget = true;
          overBudgetReason = 'insufficientActions';
        }
      }
    } else {
      const requiredTiers: ActionEconomyType[] =
        cumulativeCost <= budget ? ['move']
          : cumulativeCost <= budget * 2 ? ['move', 'standard']
            : [];
      if (requiredTiers.length === 0) {
        overBudget = true;
        overBudgetReason = 'doubleMove';
      } else {
        const missingTiers = requiredTiers.slice(spentTiers.length);
        if (missingTiers.length > 0) {
          const spent = await spendAction(combatant, missingTiers, bonusRoundId);
          if (spent) spentTiers = [...spentTiers, ...spent];
          else {
            overBudget = true;
            overBudgetReason = 'insufficientActions';
          }
        }
      }
    }

    const updatedSession: MovementSession = {
      category,
      cumulativeCost,
      movementIds: session.movementIds.includes(movementId) ? session.movementIds : [...session.movementIds, movementId],
      spentTiers,
      firstOrigin,
      messageId: session.messageId,
      lastMovementAction: movementAction,
      fullRoundMoves: session.fullRoundMoves,
    };

    // Once a session spends two actions, it's mechanically a
    // full-round Double Move (2x speed) rather than the single-move-action pace the drag's
    // own movement action implies — reflect that in the card's label and budget rather than
    // leaving both frozen at the original single-action values.
    const isDoubleMoveEscalation = category === 'normal' && spentTiers.length >= 2;
    const displayMovementAction = category === 'step'
      ? FIVE_FOOT_STEP_MOVEMENT_ACTION
      : isDoubleMoveEscalation ? DOUBLE_MOVE_MOVEMENT_ACTION : movementAction;
    const displayBudget = isDoubleMoveEscalation ? budget * 2 : budget;

    const cardData: MoveActionCardData = {
      spent: spentTiers, cost: cumulativeCost, budget: displayBudget, overBudget, overBudgetReason,
      provokes: category !== 'step',
      stepProtectionLost: category === 'normal' && (session.category === 'step' || session.stepProtectionLost),
      movementIds: updatedSession.movementIds,
    };
    updatedSession.stepProtectionLost = cardData.stepProtectionLost;
    updatedSession.messageId = await upsertMoveActionCard(combatant, actor, displayMovementAction, cardData, firstOrigin, session.messageId, ...(bonusRoundId === undefined ? [] : [bonusRoundId]));

    await setMovementSession(combatant, updatedSession, bonusRoundId);
  }

  /**
   * Reconciles the per-turn movement session/full-round tracking (see `movementSession.mts`)
   * against whatever's actually left standing after Foundry's native movement Undo (Ctrl+Z)
   * rolls the token back — that path bypasses `#consumeSessionMovement()`/`#performFullRoundMove()`
   * entirely (it snaps the token via a cost-free `displace` waypoint), so without this our
   * action economy and chat card(s) would keep reporting the pre-undo state forever.
   *
   * Full-round moves (atomic, all-or-nothing) and the cumulative session (partial,
   * distance-based) are reconciled independently, since either could have accumulated this
   * turn before the drag that just got undone.
   */
  async #reconcileUndoneMovement(movement: DeepReadonly<TokenMovementOperation>, actor: ActorDnd35e, bonusOnly: boolean): Promise<void> {
    const tokenId = this.id;
    if (!tokenId) return;
    const remaining = new Set(this.movementHistory.map(waypoint => waypoint.movementId));
    const removed = new Set(movement.history.recorded.waypoints.map(waypoint => waypoint.movementId).filter(id => !remaining.has(id)));
    if (!removed.size) return;

    const combats = [...(game.combats?.contents ?? [])];
    if (game.combat && !combats.includes(game.combat)) combats.push(game.combat);
    for (const combat of combats) {
      if (!combat.started) continue;
      const combatant = combat.getCombatantsByToken(tokenId)[0] as CombatantDnd35e | undefined;
      if (!combatant || (this.uuid && combatant.token?.uuid !== this.uuid)) continue;
      const bonusIds = getBonusRounds(combat)
        .filter(round => round.status !== 'pending' && round.participants.some(participant => participant.combatantId === combatant.id))
        .flatMap(round => round.roundIds);
      const reconcile = async () => {
        for (const budgetId of bonusOnly ? bonusIds : [undefined]) {
          const session = getMovementSession(combatant, budgetId);
          if (session.fullRoundMoves.some(move => removed.has(move.movementId))) {
            await this.#reconcileFullRoundMove(combatant, actor, removed, [undefined, ...bonusIds], budgetId);
          }
          if (session.movementIds.some(id => removed.has(id))) {
            await this.#reconcileSessionMovement(combatant, actor, budgetId);
          }
        }
      };
      if (bonusOnly && bonusIds.length) await runBonusRoundTask(combat, reconcile);
      else if (!bonusOnly) await reconcile();
    }
  }

  /**
   * A full-round move (Charge/Withdraw/Double Move) is an atomic one-shot spend — either the
   * whole drag survived Undo or it didn't, there's no partial distance to recompute. Detected
   * via `movementId` presence in `movementHistory` rather than leftover cost, since undoing
   * back to a position still covered by an earlier ordinary move could leave a nonzero total
   * cost behind that has nothing to do with the full-round move itself.
   */
  async #reconcileFullRoundMove(
    combatant: CombatantDnd35e,
    actor: ActorDnd35e,
    removed: ReadonlySet<string>,
    budgetIds: (string | undefined)[],
    bonusRoundId?: string
  ): Promise<void> {
    const session = getMovementSession(combatant, bonusRoundId);
    const undone = session.fullRoundMoves.filter(move => removed.has(move.movementId));
    const remaining = session.fullRoundMoves.filter(move => !removed.has(move.movementId));
    for (const move of undone) {
      await refundAction(combatant, move.spentTiers, bonusRoundId);
      await this.#markMoveActionCardUndone(combatant, move.messageId);
    }
    await setMovementSession(combatant, { ...session, fullRoundMoves: remaining }, bonusRoundId);
    if (undone.some(move => move.charged) && !remaining.some(move => move.charged)) {
      await clearChargedThisTurn(combatant, bonusRoundId);
      if (!budgetIds.some(id => getActionEconomy(combatant, id).used.chargedThisTurn)) {
        await actor.toggleStatusEffect(CHARGED_CONDITION_ID, { active: false });
      }
    }
  }

  /**
   * Rather than trying to subtract the exact amount undone (Foundry doesn't hand this hook
   * the specific recorded segment being reverted, and repeated Ctrl+Z presses can walk back
   * through several of this turn's drags one at a time), the remaining cumulative cost is
   * re-derived from this session's movement IDs in `movementHistory` — already rolled back by Foundry by
   * the time this runs, and expressed in the same scene distance-unit domain as the session's
   * `cumulativeCost` (see `TokenRulerDnd35e`'s matching use of native waypoint cost). Full-round
   * waypoints are excluded — they're accounted for separately by `#reconcileFullRoundMove()`
   * and never counted toward the ordinary session's budget.
   */
  async #reconcileSessionMovement(combatant: CombatantDnd35e, actor: ActorDnd35e, bonusRoundId?: string): Promise<void> {
    const session = getMovementSession(combatant, bonusRoundId);
    if (session.spentTiers.length === 0 && session.cumulativeCost === 0) return; // nothing of ours to reconcile

    const remainingWaypoints = this.movementHistory
      .filter((waypoint) => session.movementIds.includes(waypoint.movementId) && !NON_SESSION_MOVEMENT_ACTIONS.has(waypoint.action));
    const remainingCost = remainingWaypoints.reduce((total, waypoint) => total + waypoint.cost, 0);

    if (remainingCost <= 0) {
      await refundAction(combatant, session.spentTiers, bonusRoundId);
      await setMovementSession(combatant, {
        ...session,
        category: null,
        cumulativeCost: 0,
        movementIds: [],
        spentTiers: [],
        firstOrigin: null,
        messageId: null,
        lastMovementAction: null,
        stepProtectionLost: false,
      }, bonusRoundId);
      await this.#markMoveActionCardUndone(combatant, session.messageId);
      return;
    }

    const { measurement: { convertToLocalizedDistance } } = useSettingsStore();
    const movementAction = remainingWaypoints.at(-1)?.action ?? session.lastMovementAction ?? WALK_MOVEMENT_ACTION;
    const category = movementAction === FIVE_FOOT_STEP_MOVEMENT_ACTION
      || (movementAction === WALK_MOVEMENT_ACTION && remainingCost <= convertToLocalizedDistance(1))
      ? 'step'
      : 'normal';
    const budget = category === 'step'
      ? convertToLocalizedDistance(1)
      : convertToLocalizedDistance(getMovementBudget(actor, movementAction));

    const requiredTiers: ActionEconomyType[] = category === 'step' && getActionEconomy(combatant, bonusRoundId).used.fullAttackUsed
      ? []
      : remainingCost <= budget ? ['move'] : ['move', 'standard'];
    const tiersToRefund = session.spentTiers.slice(requiredTiers.length);
    if (tiersToRefund.length > 0) await refundAction(combatant, tiersToRefund, bonusRoundId);
    const spentTiers = session.spentTiers.slice(0, requiredTiers.length);

    const isDoubleMoveEscalation = category === 'normal' && spentTiers.length >= 2;
    const displayMovementAction = category === 'step'
      ? FIVE_FOOT_STEP_MOVEMENT_ACTION
      : isDoubleMoveEscalation ? DOUBLE_MOVE_MOVEMENT_ACTION : movementAction;
    const displayBudget = isDoubleMoveEscalation ? budget * 2 : budget;

    const cardData: MoveActionCardData = {
      spent: spentTiers, cost: remainingCost, budget: displayBudget, overBudget: false,
      provokes: category !== 'step', stepProtectionLost: category !== 'step' && session.stepProtectionLost,
      movementIds: session.movementIds.filter(id => remainingWaypoints.some(waypoint => waypoint.movementId === id)),
    };
    const messageId = await upsertMoveActionCard(combatant, actor, displayMovementAction, cardData, session.firstOrigin, session.messageId, ...(bonusRoundId === undefined ? [] : [bonusRoundId]));

    const remainingIds = new Set(remainingWaypoints.map(waypoint => waypoint.movementId));
    await setMovementSession(combatant, {
      ...session, category, cumulativeCost: remainingCost, spentTiers, messageId,
      movementIds: session.movementIds.filter(id => remainingIds.has(id)),
      lastMovementAction: movementAction, stepProtectionLost: cardData.stepProtectionLost,
    }, bonusRoundId);
  }

  /** Marks an existing Move Action card `undone` in place — no position snap-back needed here, Foundry's native Undo already repositioned the token. */
  async #markMoveActionCardUndone(combatant: CombatantDnd35e, messageId: string | null): Promise<void> {
    const message = messageId ? game.messages?.get(messageId) : undefined;
    if (!message) return;
    const flags = message.getFlag(SYSTEM_ID, 'moveActionCard') as MoveActionCardFlags | undefined;
    if (!flags || flags.undone) return;

    const updatedFlags: MoveActionCardFlags = { ...flags, undone: true };
    await message.update({
      content: buildMoveActionCardContent(combatant.name, updatedFlags),
      'flags.dnd35e.moveActionCard': updatedFlags,
    });
  }
}

// Type-only override merged onto the class — base getter resolves through
// `Actor<this | null>`, which is Foundry's own `Actor`, not `ActorDnd35e`.
interface TokenDocumentDnd35e<TParent extends SceneDnd35e | null = SceneDnd35e | null> extends TokenDocument<TParent> {
  get actor(): ActorDnd35e<this | null> | null;
}

export { TokenDocumentDnd35e };
