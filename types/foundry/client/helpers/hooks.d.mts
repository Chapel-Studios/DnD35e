// Modified by dnd35e contributors.
import type { DialogV2 } from '@client/applications/api/_module.mjs';
import type { CombatTrackerConfig } from '@client/applications/apps/_module.mjs';
import SettingsConfig from '@client/applications/settings/config.mjs';
import { ContextMenuEntry } from '@client/applications/ux/context-menu.mjs';
import Canvas from '@client/canvas/board.mjs';
import LightingLayer from '@client/canvas/layers/lighting.mjs';
import Token from '@client/canvas/placeables/token.mjs';
import {
  ActiveEffect,
  Actor,
  Combat,
  Item,
  JournalEntry,
  JournalEntryPage,
  Macro,
  Scene,
  TokenDocument,
  User,
} from '@client/documents/_module.mjs';
import { DocumentUUID } from '@client/utils/helpers.mjs';
import { DatabaseCreateOperation, DatabaseDeleteOperation, DatabaseUpdateOperation } from '@common/abstract/_types.mjs';
import Document from '@common/abstract/document.mjs';
import type ApplicationV2 from '../applications/api/application.mjs';
import type TokenHUD from '../applications/hud/token-hud.mjs';
import type PrototypeTokenConfig from '../applications/sheets/token/prototype-config.mjs';
import type TokenConfig from '../applications/sheets/token/token-config.mjs';
import { ChatLog, CompendiumDirectory, ItemDirectory } from '../applications/sidebar/tabs/_module.mjs';
import type ActorDirectory from '../applications/sidebar/tabs/actor-directory.mjs';
import type Hotbar from '../applications/ui/hotbar.mjs';
import type SceneControls from '../applications/ui/scene-controls.mjs';
import type { SceneControl } from '../applications/ui/scene-controls.mjs';
// AppV1 imports — commented out; all remaining render hooks use ApplicationV2
// import Application from '../appv1/api/application-v1.mjs';
// import Dialog from '../appv1/api/dialog-v1.mjs';
// import { JournalPageSheet, JournalTextPageSheet } from '../appv1/sheets/journal-page-sheet.mjs';

type HookCallback<P extends unknown[]> = (...args: P) => boolean | void | Promise<boolean | void>;
type HookParameters<H extends string, C extends unknown[]> = [hook: H, callback: HookCallback<C>];

// Sequence of hooks called on world load
type HookParamsInit = HookParameters<'init', never[]>;
type HookParamsSetup = HookParameters<'setup', never[]>;
type HookParamsI18nInit = HookParameters<'i18nInit', never[]>;
type HookParamsCanvasInit = HookParameters<'canvasInit', [Canvas]>;
type HookParamsCanvasReady = HookParameters<'canvasReady', [Canvas]>;
type HookParamsReady = HookParameters<'ready', never[]>;

type HookParamsClose<T extends ApplicationV2, N extends string> = HookParameters<`close${N}`, [T]>;
type HookParamsDropCanvasData = HookParameters<'dropCanvasData', [Canvas, DropCanvasData, DragEvent]>;
type HookParamsGetChatLogEntryContext = HookParameters<'getChatLogEntryContext', [HTMLElement, ContextMenuEntry[]]>;
type HookParamsGetSceneControlButtons = HookParameters<'getSceneControlButtons', [Record<string, SceneControl>]>;
type HookParamsHotbarDrop = HookParameters<'hotbarDrop', [Hotbar<Macro>, DropCanvasData, string]>;
type HookParamsLightingRefresh = HookParameters<'lightingRefresh', [LightingLayer]>;
type HookParamsPreCreate<T extends foundry.abstract.Document, N extends string> = HookParameters<
    `preCreate${N}`,
    [T, Record<string, unknown>, DatabaseCreateOperation<T['parent']>, string]
>;
type HookParamsCreate<T extends foundry.abstract.Document, N extends string> = HookParameters<
    `create${N}`,
    [T, DatabaseCreateOperation<T['parent']>, string]
>;
type HookParamsPreUpdateCombat = HookParameters<
    'preUpdateCombat',
    [Combat, object, { diff: boolean; advanceTime: number; [key: string]: unknown }, string]
>;
type HookParamsPreUpdateToken = HookParameters<
    'preUpdateToken',
    [
        Scene,
        foundry.documents.TokenSource,
        DeepPartial<foundry.documents.TokenSource>,
        { diff: boolean; [key: string]: unknown },
        string,
    ]
>;
// AppV1 render hook type — commented out
// type HookParamsRender<T extends Application | ApplicationV2, N extends string> = HookParameters<
//     `render${N}`,
//     T extends Application
//         ? [T, JQuery, Awaited<ReturnType<T['getData']>>]
//         : [T, HTMLElement, T extends ApplicationV2<infer _First, infer _Second, infer U> ? U : never]
// >;
type HookParamsRender<T extends ApplicationV2, N extends string> = HookParameters<
    `render${N}`,
    [T, HTMLElement, T extends ApplicationV2<infer _First, infer _Second, infer U> ? U : never]
>;
type HookParamsTargetToken = HookParameters<'targetToken', [User, Token<TokenDocument<Scene>>, boolean]>;
type HookParamsPreUpdate<T extends foundry.abstract.Document, N extends string> = HookParameters<
    `preUpdate${N}`,
    [T, Record<string, unknown>, DatabaseUpdateOperation<T['parent']>, string]
>;
type HookParamsUpdate<T extends foundry.abstract.Document, N extends string> = HookParameters<
    `update${N}`,
    [T, Record<string, unknown>, DatabaseUpdateOperation<T['parent']>, string]
>;
type HookParamsPreDelete<T extends foundry.abstract.Document, N extends string> = HookParameters<
    `preDelete${N}`,
    [T, DatabaseDeleteOperation<T['parent']>, string]
>;
type HookParamsDelete<T extends foundry.abstract.Document, N extends string> = HookParameters<
    `delete${N}`,
    [T, DatabaseDeleteOperation<T['parent']>, string]
>;
type HookParamsUpdateWorldTime = HookParameters<'updateWorldTime', [number, number, Record<string, unknown>, string]>;
type HookParamsGetProseMirrorMenuDropDowns = HookParameters<
    'getProseMirrorMenuDropDowns',
    [foundry.prosemirror.ProseMirrorMenu, Record<string, ProseMirrorDropDownConfig>]
>;

export default class Hooks {
  /**
     * Register a callback handler which should be triggered when a hook is triggered.
     *
     * @param hook The unique name of the hooked event
     * @param fn   The callback function which should be triggered when the hook event occurs
     */
  static on(...args: HookParamsSetup): number;
  static on(...args: HookParamsInit): number;
  static on(...args: HookParamsReady): number;
  static on(...args: HookParamsI18nInit): number;
  static on(...args: HookParamsCanvasInit): number;
  static on(...args: HookParamsCanvasReady): number;
  static on(...args: HookParamsClose<CombatTrackerConfig, 'CombatTrackerConfig'>): number;
  static on(...args: HookParamsDropCanvasData): number;
  static on(...args: HookParamsGetChatLogEntryContext): number;
  static on(...args: HookParamsGetSceneControlButtons): number;
  static on(...args: HookParamsHotbarDrop): number;
  static on(...args: HookParamsLightingRefresh): number;
  static on(...args: HookParamsPreCreate<Actor, 'Actor'>): number;
  static on(...args: HookParamsCreate<Actor, 'Actor'>): number;
  static on(...args: HookParamsPreCreate<Item, 'Item'>): number;
  static on(...args: HookParamsCreate<Item, 'Item'>): number;
  static on(...args: HookParamsPreCreate<ActiveEffect, 'ActiveEffect'>): number;
  static on(...args: HookParamsCreate<ActiveEffect, 'ActiveEffect'>): number;
  static on(...args: HookParamsPreCreate<Scene, 'Scene'>): number;
  static on(...args: HookParamsCreate<Scene, 'Scene'>): number;
  static on(...args: HookParamsPreUpdateCombat): number;
  static on(...args: HookParamsPreUpdateToken): number;
  static on(...args: HookParamsRender<ChatLog, 'ChatLog'>): number;
  static on(...args: HookParamsRender<CombatTrackerConfig, 'CombatTrackerConfig'>): number;
  static on(...args: HookParamsRender<CompendiumDirectory, 'CompendiumDirectory'>): number;
  // static on(...args: HookParamsRender<Dialog, 'Dialog'>): number;
  static on(...args: HookParamsRender<DialogV2, 'DialogV2'>): number;
  // static on(...args: HookParamsRender<ActorDirectory<Actor<null>>, 'ActorDirectory'>): number;
  // static on(...args: HookParamsRender<ItemDirectory<Item<null>>, 'ItemDirectory'>): number;
  static on(...args: HookParamsRender<SceneControls, 'SceneControls'>): number;
  static on(...args: HookParamsRender<SettingsConfig, 'SettingsConfig'>): number;
  static on(...args: HookParamsRender<TokenHUD, 'TokenHUD'>): number;
  static on(...args: HookParamsRender<TokenConfig, 'TokenConfig'>): number;
  static on(...args: HookParamsRender<PrototypeTokenConfig, 'PrototypeTokenConfig'>): number;
  static on(...args: HookParamsPreUpdate<Actor, 'Actor'>): number;
  static on(...args: HookParamsUpdate<Actor, 'Actor'>): number;
  static on(...args: HookParamsPreUpdate<Item, 'Item'>): number;
  static on(...args: HookParamsUpdate<Item, 'Item'>): number;
  // static on(
  //       ...args: HookParamsRender<JournalPageSheet<JournalEntryPage<JournalEntry | null>>, 'JournalPageSheet'>
  //   ): number;

  // static on(
  //       ...args: HookParamsRender<JournalTextPageSheet<JournalEntryPage<JournalEntry | null>>, 'JournalTextPageSheet'>
  //   ): number;

  static on(...args: HookParamsRender<ApplicationV2, 'RegionLegend'>): number;
  static on(...args: HookParamsTargetToken): number;
  static on(...args: HookParamsUpdate<Combat, 'Combat'>): number;
  static on(...args: HookParamsUpdate<Scene, 'Scene'>): number;
  static on(...args: HookParamsPreUpdate<Scene, 'Scene'>): number;
  static on(...args: HookParamsPreDelete<Actor, 'Actor'>): number;
  static on(...args: HookParamsDelete<Actor, 'Actor'>): number;
  static on(...args: HookParamsPreDelete<Item, 'Item'>): number;
  static on(...args: HookParamsDelete<Item, 'Item'>): number;
  static on(...args: HookParamsPreDelete<ActiveEffect, 'ActiveEffect'>): number;
  static on(...args: HookParamsDelete<ActiveEffect, 'ActiveEffect'>): number;
  static on(...args: HookParamsPreDelete<Combat, 'Combat'>): number;
  static on(...args: HookParamsDelete<Combat, 'Combat'>): number;
  static on(...args: HookParamsPreDelete<Scene, 'Scene'>): number;
  static on(...args: HookParamsDelete<Scene, 'Scene'>): number;
  static on(...args: HookParamsUpdateWorldTime): number;
  static on(...args: HookParamsGetProseMirrorMenuDropDowns): number;
  static on(...args: HookParameters<string, unknown[]>): number;

  /**
     * Register a callback handler for an event which is only triggered once the first time the event occurs.
     * After a "once" hook is triggered the hook is automatically removed.
     *
     * @param hook  The unique name of the hooked event
     * @param fn    The callback function which should be triggered when the hook event occurs
     */
  static once(...args: HookParamsSetup): number;
  static once(...args: HookParamsInit): number;
  static once(...args: HookParamsReady): number;
  static once(...args: HookParamsCanvasInit): number;
  static once(...args: HookParamsCanvasReady): number;
  static once(...args: HookParamsClose<CombatTrackerConfig, 'CombatTrackerConfig'>): number;
  static once(...args: HookParamsDropCanvasData): number;
  static once(...args: HookParamsGetChatLogEntryContext): number;
  static once(...args: HookParamsGetSceneControlButtons): number;
  static once(...args: HookParamsHotbarDrop): number;
  static once(...args: HookParamsLightingRefresh): number;
  static once(...args: HookParamsPreCreate<Actor, 'Actor'>): number;
  static once(...args: HookParamsCreate<Actor, 'Actor'>): number;
  static once(...args: HookParamsPreCreate<Item, 'Item'>): number;
  static once(...args: HookParamsCreate<Item, 'Item'>): number;
  static once(...args: HookParamsPreCreate<ActiveEffect, 'ActiveEffect'>): number;
  static once(...args: HookParamsCreate<ActiveEffect, 'ActiveEffect'>): number;
  static once(...args: HookParamsPreUpdateToken): number;
  // static once(...args: HookParamsRender<ActorDirectory<Actor<null>>, 'ActorDirectory'>): number;
  static once(...args: HookParamsRender<ChatLog, 'ChatLog'>): number;
  static once(...args: HookParamsRender<CombatTrackerConfig, 'CombatTrackerConfig'>): number;
  static once(...args: HookParamsRender<CompendiumDirectory, 'CompendiumDirectory'>): number;
  // static once(...args: HookParamsRender<Dialog, 'Dialog'>): number;
  // static once(...args: HookParamsRender<ItemDirectory<Item<null>>, 'ItemDirectory'>): number;
  // static once(
  //       ...args: HookParamsRender<JournalPageSheet<JournalEntryPage<JournalEntry | null>>, 'JournalPageSheet'>
  //   ): number;

  // static once(
  //       ...args: HookParamsRender<JournalTextPageSheet<JournalEntryPage<JournalEntry | null>>, 'JournalTextPageSheet'>
  //   ): number;

  static once(...args: HookParamsRender<SceneControls, 'SceneControls'>): number;
  static once(...args: HookParamsRender<TokenHUD, 'TokenHUD'>): number;
  static once(...args: HookParamsTargetToken): number;
  static once(...args: HookParamsPreUpdate<Actor, 'Actor'>): number;
  static once(...args: HookParamsUpdate<Actor, 'Actor'>): number;
  static once(...args: HookParamsPreUpdate<Item, 'Item'>): number;
  static once(...args: HookParamsUpdate<Item, 'Item'>): number;
  static once(...args: HookParamsUpdate<Combat, 'Combat'>): number;
  static once(...args: HookParamsUpdate<Scene, 'Scene'>): number;
  static once(...args: HookParamsPreDelete<Actor, 'Actor'>): number;
  static once(...args: HookParamsDelete<Actor, 'Actor'>): number;
  static once(...args: HookParamsPreDelete<Item, 'Item'>): number;
  static once(...args: HookParamsDelete<Item, 'Item'>): number;
  static once(...args: HookParamsPreDelete<ActiveEffect, 'ActiveEffect'>): number;
  static once(...args: HookParamsDelete<ActiveEffect, 'ActiveEffect'>): number;
  static once(...args: HookParamsPreDelete<Combat, 'Combat'>): number;
  static once(...args: HookParamsDelete<Combat, 'Combat'>): number;
  static once(...args: HookParamsPreDelete<Scene, 'Scene'>): number;
  static once(...args: HookParamsDelete<Scene, 'Scene'>): number;
  static once(...args: HookParamsUpdateWorldTime): number;
  static once(...args: HookParamsI18nInit): number;
  static once(...args: HookParameters<string, unknown[]>): number;

  /**
     * Unregister a callback handler for a particular hook event
     *
     * @param hook  The unique name of the hooked event
     * @param fn    The function that should be removed from the set of hooked callbacks
     */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  static off(hook: string, fn: number | ((...args: any[]) => boolean | void | Promise<boolean | void>)): void;

  /**
     * Call all hook listeners in the order in which they were registered
     * Hooks called this way can not be handled by returning false and will always trigger every hook callback.
     *
     * @param hook  The hook being triggered
     * @param args  Arguments passed to the hook callback functions
     */
  static callAll(hook: string, ...args: unknown[]): void;

  /**
     * Call hook listeners in the order in which they were registered.
     * Continue calling hooks until either all have been called or one returns `false`.
     *
     * Hook listeners which return `false` denote that the original event has been adequately handled and no further
     * hooks should be called.
     *
     * @param hook  The hook being triggered
     * @param args  Arguments passed to the hook callback functions
     */
  static call(hook: string, ...args: unknown[]): boolean;

  /**
     * Handle an error which occurred during hook execution.
     *
     * @param location  The location where the error occurred
     * @param error     The error that was thrown
     * @param options   Additional options for error handling
     */
  static onError(location: string, error: Error, options?: {
    msg?: string;
    notify?: 'info' | 'warn' | 'error' | null;
    log?: 'info' | 'warn' | 'error' | 'debug' | null;
    [key: string]: unknown;
  }): void;
}

export interface DropCanvasData<T extends string = string, D extends object = object> {
    type?: T;
    data?: D extends Document ? D['_source'] : D;
    uuid?: DocumentUUID;
    id?: string;
    pack?: string;
    x: number;
    y: number;
    documentName?: string;
    actorId?: string;
    tokenId?: string;
}
