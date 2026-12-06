import type { RegionDocumentSrd35e } from '../regionDocument/RegionDocumentSrd35e.mjs';
import coreBehaviors = foundry.data.regionBehaviors;
import { type RegionEvent } from '@client/documents/region.mjs';

import { DIFFICULT_TERRAIN_GRADES } from './constants.mjs';
import { EnvironmentBehaviorType } from './environment.mjs';
import { EnvironmentFeatureBehaviorType } from './environment-feature.mjs';
import { RegionBehaviorSrd35e } from './RegionBehaviorSrd35e.mjs';

interface AdjustDarknessLevelRegionBehavior<TParent extends RegionDocumentSrd35e | null = RegionDocumentSrd35e | null>
    extends RegionBehaviorSrd35e<TParent> {
    type: 'adjustDarknessLevel';
    system: coreBehaviors.AdjustDarknessLevelRegionBehaviorType;
}

interface ExecuteMacroRegionBehavior<TParent extends RegionDocumentSrd35e | null = RegionDocumentSrd35e | null>
    extends RegionBehaviorSrd35e<TParent> {
    type: 'executeMacro';
    system: coreBehaviors.ExecuteMacroRegionBehaviorType;
}

interface ExecuteScriptRegionBehavior<TParent extends RegionDocumentSrd35e | null = RegionDocumentSrd35e | null>
    extends RegionBehaviorSrd35e<TParent> {
    type: 'executeScript';
    system: coreBehaviors.ExecuteScriptRegionBehaviorType;
}

interface PauseGameRegionBehavior<TParent extends RegionDocumentSrd35e | null = RegionDocumentSrd35e | null>
    extends RegionBehaviorSrd35e<TParent> {
    type: 'pauseGame';
    system: coreBehaviors.PauseGameRegionBehaviorType;
}

interface SuppressWeatherRegionBehavior<TParent extends RegionDocumentSrd35e | null = RegionDocumentSrd35e | null>
    extends RegionBehaviorSrd35e<TParent> {
    type: 'suppressWeather';
    system: coreBehaviors.SuppressWeatherRegionBehaviorType;
}

interface TeleportTokenRegionBehavior<TParent extends RegionDocumentSrd35e | null = RegionDocumentSrd35e | null>
    extends RegionBehaviorSrd35e<TParent> {
    type: 'teleportToken';
    system: coreBehaviors.TeleportTokenRegionBehaviorType;
}

interface ToggleBehaviorRegionBehavior<TParent extends RegionDocumentSrd35e | null = RegionDocumentSrd35e | null>
    extends RegionBehaviorSrd35e<TParent> {
    type: 'toggleBehavior';
    system: coreBehaviors.ToggleBehaviorRegionBehaviorType;
}

interface EnvironmentRegionBehavior<TParent extends RegionDocumentSrd35e | null = RegionDocumentSrd35e | null>
    extends RegionBehaviorSrd35e<TParent> {
    type: 'environment';
    system: EnvironmentBehaviorType;
}

interface EnvironmentFeatureRegionBehavior<TParent extends RegionDocumentSrd35e | null = RegionDocumentSrd35e | null>
    extends RegionBehaviorSrd35e<TParent> {
    type: 'environmentFeature';
    system: EnvironmentFeatureBehaviorType;
}

type SpecificRegionBehavior<TParent extends RegionDocumentSrd35e | null = RegionDocumentSrd35e | null> =
    | AdjustDarknessLevelRegionBehavior<TParent>
    | ExecuteMacroRegionBehavior<TParent>
    | ExecuteScriptRegionBehavior<TParent>
    | PauseGameRegionBehavior<TParent>
    | SuppressWeatherRegionBehavior<TParent>
    | TeleportTokenRegionBehavior<TParent>
    | ToggleBehaviorRegionBehavior<TParent>
    | EnvironmentRegionBehavior<TParent>
    | EnvironmentFeatureRegionBehavior<TParent>;

type DifficultTerrainGrade = (typeof DIFFICULT_TERRAIN_GRADES)[keyof typeof DIFFICULT_TERRAIN_GRADES];

type RegionEventSrd35e = RegionEvent<RegionDocumentSrd35e, User>;

export type {
  AdjustDarknessLevelRegionBehavior,
  DifficultTerrainGrade,
  EnvironmentFeatureRegionBehavior,
  EnvironmentRegionBehavior,
  ExecuteMacroRegionBehavior,
  ExecuteScriptRegionBehavior,
  PauseGameRegionBehavior,
  RegionEventSrd35e,
  SpecificRegionBehavior,
  SuppressWeatherRegionBehavior,
  TeleportTokenRegionBehavior,
  ToggleBehaviorRegionBehavior,
};
