<template>
  <RangedAttackActionEditor>
    <template #append>
      <NumberFormGroup
        v-if="usesStrForDamage"
        :value="strRating"
        :min="0"
        :field-path="getFieldPath('strRating')"
        :on-update="(value) => updateActionField('strRating', value)"
      />
      <AmmoRequirement />
    </template>
  </RangedAttackActionEditor>
</template>

<script setup lang="ts">
  import { ActionEditorStoreSymbol } from '@items/baseItem/actions/ActionEditorStore.mjs';
  import type { ProjectileAttackEditorStore } from '@items/physical/weapon/actions/ProjectileAttack/ProjectileAttackEditorStore.mjs';
  import { RANGED_WEAPON_PROPERTY } from '@items/physical/weapon/actions/RangedAttack/constants.mjs';
  import { NumberFormGroup } from '@vc/fields/index.mjs';
  import { computed, inject } from 'vue';

  import AmmoRequirement from './AmmoRequirement.vue';
  import RangedAttackActionEditor from './RangedAttackActionEditor.vue';

  const {
    getters: { properties, strRating },
    actions: { getFieldPath, updateActionField },
  } = inject(ActionEditorStoreSymbol) as ProjectileAttackEditorStore;
  const usesStrForDamage = computed(() => properties.value.has(RANGED_WEAPON_PROPERTY.RANGED_USES_STR_DAMAGE));
</script>