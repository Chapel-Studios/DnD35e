import type PrototypeTokenConfig from '@client/applications/sheets/token/prototype-config.mjs';
import type TokenConfig from '@client/applications/sheets/token/token-config.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';

const DISPLAY_EMITTED_THREAT_FLAG = 'displayEmittedThreat';

function decorateTokenConfig(app: TokenConfig | PrototypeTokenConfig, element: HTMLElement): void {
  element.querySelector('.srd35e-threat-display-option')?.remove();
  const disposition = element.querySelector('select[name="disposition"]')?.closest('.form-group');
  if (!disposition) return;

  const group = document.createElement('div');
  group.className = 'form-group srd35e-threat-display-option';
  const label = document.createElement('label');
  label.htmlFor = `${app.id}-display-emitted-threat`;
  label.textContent = game.i18n.localize('srd35e.TOKEN.DisplayEmittedThreat.label');
  const fields = document.createElement('div');
  fields.className = 'form-fields';
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.id = label.htmlFor;
  checkbox.name = `flags.${SYSTEM_ID}.${DISPLAY_EMITTED_THREAT_FLAG}`;
  checkbox.checked = app.token.getFlag(SYSTEM_ID, DISPLAY_EMITTED_THREAT_FLAG) !== false;
  fields.append(checkbox);
  const hint = document.createElement('p');
  hint.className = 'hint';
  hint.textContent = game.i18n.localize('srd35e.TOKEN.DisplayEmittedThreat.hint');
  group.append(label, fields, hint);
  disposition.insertAdjacentElement('afterend', group);
}

function registerTokenConfigThreatOption(): void {
  Hooks.on('renderTokenConfig', (app: TokenConfig, element: HTMLElement) => decorateTokenConfig(app, element));
  Hooks.on('renderPrototypeTokenConfig', (app: PrototypeTokenConfig, element: HTMLElement) => decorateTokenConfig(app, element));
}

export { DISPLAY_EMITTED_THREAT_FLAG, registerTokenConfigThreatOption };
