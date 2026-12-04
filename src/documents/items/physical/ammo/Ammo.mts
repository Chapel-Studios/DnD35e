import type { DatabaseCreateCallbackOptions, DatabaseDeleteCallbackOptions } from '@common/abstract/_types.mjs';
import type { DocumentUpdateCallbackOptions } from '@documents/document/DocumentSrd35e.mjs';
import { pushPreparationWarningToHosts } from '@documents/document/preparationWarnings.mjs';
import { EFFECT_CHANGE_PHASE, EFFECT_CHANGE_TARGET, EFFECT_CHANGE_TYPE } from '@effects/baseActiveEffect/data/constants.mjs';
import type { AmmoItemType } from '@items/itemTypes.mjs';
import { containerItemType } from '@items/itemTypes.mjs';

import type { Container } from '../container/Container.mjs';
import { CONTAINER_TYPE } from '../container/data/constants.mjs';
import { PhysicalItem, type PhysicalItemSourceProps } from '../physicalItem/PhysicalItem.mjs';
import type { AmmoSystemData, AmmoSystemSource } from './data/AmmoSystemData.mjs';
import { AmmoTypeCache } from './logic/AmmoTypeCache.mjs';

type AmmoSource = Omit<foundry.documents.ItemSource, 'system'>
  & Omit<PhysicalItemSourceProps, 'system'>
  & { system: AmmoSystemSource; };

function getAmmoType(ammo: Pick<Ammo, '_source' | 'system'>): string {
  return ammo.system.isBaseAmmoType ? ammo._source.name : ammo.system.ammoType;
}

class Ammo extends PhysicalItem {
  declare system: AmmoSystemData;
  declare type: AmmoItemType;

  override getContributedActorChanges(phase: string) {
    const changes = super.getContributedActorChanges(phase);
    if (
      phase !== EFFECT_CHANGE_PHASE.POST
      || !this.system.quantity
      || this.system.isBroken
      || !this.system.isCarried
    ) return changes;

    if (this.system.containerUuid) {
      const container = this.actor?.items.find(item =>
        item.uuid === this.system.containerUuid && item.type === containerItemType
      ) as Container | undefined;

      if (!container) {
        pushPreparationWarningToHosts(
          [this, this.actor],
          'system.containerUuid',
          `Unable to resolve ammunition container "${this.system.containerUuid}" on the owning actor.`
        );
        return changes;
      }

      if (
        !container.system.isCarried
        || !container.system.quantity
        || container.system.isBroken
        || container.system.containerType !== CONTAINER_TYPE.QUIVER
      ) return changes;
    }
    
    changes.push({
      isSystem: true,
      phase: EFFECT_CHANGE_PHASE.POST,
      key: 'system.attacks.ammoOptions',
      target: EFFECT_CHANGE_TARGET.ACTOR,
      type: EFFECT_CHANGE_TYPE.ADD,
      value: {
        itemUuid: this.uuid,
        name: this.name,
        ammoType: getAmmoType(this),
        quantity: this.system.quantity,
      },
      hideFromEffectsTab: true,
    });
    
    return changes;
  }

  protected override _onCreate(
    data: DeepPartial<this['_source']>,
    options: DatabaseCreateCallbackOptions,
    userId: string
  ): void {
    super._onCreate(data, options, userId);
    this.invalidateAmmoTypeCacheIfNeeded(data);
  }

  protected override async _onUpdate(
    data: DeepPartial<this['_source']>,
    options: DocumentUpdateCallbackOptions,
    userId: string
  ): Promise<void> {
    await super._onUpdate(data, options, userId);
    this.invalidateAmmoTypeCacheIfNeeded(data);
  }

  protected override _onDelete(options: DatabaseDeleteCallbackOptions, userId: string): void {
    super._onDelete(options, userId);
    if (this.pack && this.system.isBaseAmmoType) AmmoTypeCache.invalidate();
  }

  private invalidateAmmoTypeCacheIfNeeded(data: DeepPartial<this['_source']>): void {
    if (
      this.pack
      && (('name' in data && this.system.isBaseAmmoType) || 'isBaseAmmoType' in (data.system ?? {}))
    ) AmmoTypeCache.invalidate();
  }
}

type AmmoType = Ammo;

export type { AmmoSource, AmmoType };
export { Ammo, getAmmoType };
