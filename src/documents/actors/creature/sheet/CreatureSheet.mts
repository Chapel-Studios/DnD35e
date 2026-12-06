import { ActorSheetSrd35e } from '@actors/baseActor/sheet/ActorSheetSrd35e.mjs';

/**
 * Abstract sheet layer for creature-type actors (PCs, NPCs).
 * Sits between ActorSheetSrd35e and character/NPC-specific sheets.
 * Non-creature types (traps, objects — a future, not-yet-scheduled phase) extend ActorSheetSrd35e directly.
 */
abstract class CreatureSheet extends ActorSheetSrd35e {}

export { CreatureSheet };
