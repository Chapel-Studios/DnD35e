import type { ActorSrd35e } from '@actors/baseActor/index.mjs';
import type { TokenDocumentSrd35e } from '@documents/scene/tokenDocument/index.mjs';

import type { CombatSrd35e } from '../CombatSrd35e.mjs';
import type { CombatantActionEconomy } from './combatantActionEconomy.mjs';
import { getActionEconomy } from './combatantActionEconomy.mjs';

/**
 * CombatantSrd35e — client-side Combatant document subclass.
 *
 * @module
 */
class CombatantSrd35e<
  TParent extends CombatSrd35e | null = CombatSrd35e | null,
> extends foundry.documents.Combatant<TParent, TokenDocumentSrd35e | null> {
  get actionEconomy(): CombatantActionEconomy {
    return getActionEconomy(this);
  }
}

// Type-only override merged onto the class — base getter resolves through
// `TTokenDocument['actor']`, which is Foundry's own `Actor`, not `ActorSrd35e`.
interface CombatantSrd35e<TParent extends CombatSrd35e | null = CombatSrd35e | null>
  extends foundry.documents.Combatant<TParent, TokenDocumentSrd35e | null>
{
  get actor(): ActorSrd35e | null;
}

export { CombatantSrd35e };
