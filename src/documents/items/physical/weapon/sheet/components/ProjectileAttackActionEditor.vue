<template>
  <RangedAttackActionEditor>
    <template #append>
      <NumberFormGroup
        v-if="usesStrForDamage"
        :value="strRating"
        :min="0"
        :field-path="getFieldPath('strRating')"
        :on-update="(value) => updateViewAwareActionField(actionId, 'strRating', value)"
      />
      <AmmoRequirement />
    </template>
  </RangedAttackActionEditor>
</template>

<script setup lang="ts">
  import type { RenderModeStore } from '@documents/document/index.mjs';
  import { DocumentSheetStoreSymbol, RenderModeStoreSymbol } from '@documents/document/index.mjs';
  import { ActionEditorStoreSymbol } from '@items/baseItem/actions/ActionEditorStore.mjs';
  import type { ProjectileAttackEditorStore } from '@items/physical/weapon/actions/ProjectileAttack/ProjectileAttackEditorStore.mjs';
  import { RANGED_WEAPON_PROPERTY, type RangedWeaponProperty } from '@items/physical/weapon/actions/RangedAttack/constants.mjs';
  import type { WeaponStore } from '@items/physical/weapon/sheet/WeaponStore.mjs';
  import { NumberFormGroup } from '@vc/fields/index.mjs';
  import { computed, inject } from 'vue';

  import AmmoRequirement from './AmmoRequirement.vue';
  import RangedAttackActionEditor from './RangedAttackActionEditor.vue';

  const {
    getters: { actionId },
    actions: { getFieldPath, getOverrideFieldPath },
  } = inject(ActionEditorStoreSymbol) as ProjectileAttackEditorStore;
  const { isEditMode } = inject(RenderModeStoreSymbol) as RenderModeStore;
  const {
    documentGetters: { getViewAwareFieldValue },
    documentActions: { updateViewAwareActionField },
  } = inject(DocumentSheetStoreSymbol) as WeaponStore;

  const properties = computed(() => new Set(getViewAwareFieldValue<Iterable<RangedWeaponProperty>>(
    getOverrideFieldPath('properties'),
    isEditMode.value
  )));
  const strRating = computed(() => getViewAwareFieldValue<number>(
    getOverrideFieldPath('strRating'),
    isEditMode.value
  ));
  const usesStrForDamage = computed(() => properties.value.has(RANGED_WEAPON_PROPERTY.RANGED_USES_STR_DAMAGE));
</script>