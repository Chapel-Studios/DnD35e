// Modified by dnd35e contributors.
import {
  DatabaseCreateCallbackOptions,
  DatabaseCreateOperation,
  DatabaseDeleteOperation,
} from '@common/abstract/_types.mjs';
import Document from '@common/abstract/document.mjs';
import { ActiveEffect, Actor, BaseItem, BaseUser, ItemUUID } from './_module.mjs';
import { ClientDocument, ClientDocumentStatic } from './abstract/client-document.mjs';
import EmbeddedCollection from '@common/abstract/embedded-collection.mjs';

interface ClientBaseItemStatic extends Omit<typeof BaseItem, 'new'>, ClientDocumentStatic {}

declare const ClientBaseItem: {
    new <TParent extends Actor | null>(...args: any): BaseItem<TParent> & ClientDocument<TParent>;
} & ClientBaseItemStatic;

declare interface ClientBaseItem<TParent extends Actor | null> extends InstanceType<typeof ClientBaseItem<TParent>> {}

/**
 * The client-side Item document which extends the common BaseItem model.
 *
 * @see {@link foundry.documents.collections.Items} The world-level collection of Item documents
 * @see {@link foundry.applications.sheets.ItemSheetV2} The Item configuration application
 */
declare class Item<TParent extends Actor | null = Actor | null> extends ClientBaseItem<TParent> {
  /** A convenience alias of Item#parent which is more semantically intuitive */
  get actor(): TParent;

  /** Provide a thumbnail image path used to represent this document. */
  get thumbnail(): this['img'];

  /** A convenience alias of Item#isEmbedded which is preserves legacy support */
  get isOwned(): boolean;

  /**
     * Return an array of the Active Effect instances which originated from this Item.
     * The returned instances are the ActiveEffect instances which exist on the Item itself.
     */
  get transferredEffects(): CollectionValue<this['effects']>[];

  /* -------------------------------------------- */
  /*  Methods                                     */
  /* -------------------------------------------- */

  /** Prepare a data object which defines the data schema used by dice roll commands against this Item */
  getRollData(): object;

  /* -------------------------------------------- */
  /*  Event Handlers                              */
  /* -------------------------------------------- */

  protected override _preCreate(
        data: this['_source'],
        options: DatabaseCreateCallbackOptions,
        user: BaseUser,
    ): Promise<boolean | void>;

  static override _onCreateOperation<TDocument extends Document>(
        this: ConstructorOf<TDocument>,
        items: TDocument[],
        context: DatabaseCreateOperation<TDocument['parent']>,
    ): Promise<void>;

  static override _onDeleteOperation(
        documents: Document[],
        operation: DatabaseDeleteOperation<Document | null>,
        user: BaseUser,
    ): Promise<void>;
}

declare interface Item<TParent extends Actor | null = Actor | null> extends ClientBaseItem<TParent> {
    get uuid(): ItemUUID;
    // dnd35e type-fix: upstream typed this as `ActiveEffect<this>`, self-referential and
    // circular for subclasses. Widened to a fixed, non-null `Actor | Item` union, matching
    // the same convention used for Actor's `effects`/`items` fields (see actor.d.mts) —
    // EmbeddedCollection requires embedded elements to have a non-null parent.
    readonly effects: EmbeddedCollection<ActiveEffect<Actor | Item>>;
    // get sheet(): ItemSheet<this, DocumentSheetV1Options>;
}

declare namespace Item {
    const implementation: typeof Item;
}

export default Item;

export {};
