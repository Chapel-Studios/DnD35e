import { undoAmmoRecovery } from '@items/physical/ammo/logic/ammoRecovery.mjs';

function wireAmmoRecoveryCardButton(message: ChatMessage, html: HTMLElement): void {
  const button = html.querySelector<HTMLButtonElement>('[data-action="undo-ammo-recovery"]');
  if (!button) return;
  if (!game.user?.isGM) {
    button.remove();
    return;
  }
  button.addEventListener('click', () => {
    if (game.users.activeGM?.id !== game.user?.id) {
      ui.notifications.warn('srd35e.COMBAT.AMMO_RECOVERY.ActiveGmOnly', { localize: true });
      return;
    }
    button.disabled = true;
    void undoAmmoRecovery(message).catch((error: unknown) => {
      console.error('srd35e | Could not undo ammunition recovery', error);
      ui.notifications.error('srd35e.COMBAT.AMMO_RECOVERY.UndoFailed', { localize: true });
      button.disabled = false;
    });
  });
}

export { wireAmmoRecoveryCardButton };
