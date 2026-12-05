<template>
  <RangedAttackActionEditor>
    <template #append>
      <AmmoRequirement />
    </template>
  </RangedAttackActionEditor>
</template>

<script setup lang="ts">
  import AmmoRequirement from './AmmoRequirement.vue';
  import RangedAttackActionEditor from './RangedAttackActionEditor.vue';
</script>