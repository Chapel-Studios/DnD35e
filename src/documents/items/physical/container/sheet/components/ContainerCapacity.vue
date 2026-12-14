<template>
  <NumberFormGroup field-path="system.maxContentWeight" />
  <NumberFormGroup field-path="system.maxContentCount" />
  <CheckBoxFormGroup field-path="system.contentsAreWeightless" />
</template>

<script setup lang="ts">
  import { CheckBoxFormGroup, NumberFormGroup } from '@vc/fields/index.mjs';
</script>
