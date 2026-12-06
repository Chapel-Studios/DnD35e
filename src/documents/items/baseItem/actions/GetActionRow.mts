import MeleeAttackActionEditor from '@items/physical/weapon/sheet/components/MeleeAttackActionEditor.vue';
import ProjectileAttackActionEditor from '@items/physical/weapon/sheet/components/ProjectileAttackActionEditor.vue';

import type { ActionType } from './constants.mjs';
import { ACTION_TYPE } from './constants.mjs';

const RowLookup: Record<ActionType, any> = {
  [ACTION_TYPE.MELEE]: MeleeAttackActionEditor,
  [ACTION_TYPE.PROJECTILE]: ProjectileAttackActionEditor,
  // [ACTION_TYPE.SPELL_CAST]: ActionAccordionRow,
};

const getActionRow = (actionType: ActionType) => {
  return RowLookup[actionType];
};

export { getActionRow };
