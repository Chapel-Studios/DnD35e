import type { PreferredContextAlias } from '@helpers/formulae/types.mjs';

function buildAttackerSelfAlias(): PreferredContextAlias {
  return { term: 'attacker', label: game.i18n.localize('srd35e.Formula.Context.Attacker') };
}

export { buildAttackerSelfAlias };
