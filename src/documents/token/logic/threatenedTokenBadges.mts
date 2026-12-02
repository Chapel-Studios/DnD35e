import type { ThreatenedTokenState } from './threatHighlights.mjs';

interface ThreatenedTokenBadge extends ThreatenedTokenState {
  id: string;
}

const badges = new Map<string, HTMLSpanElement>();
let container: HTMLDivElement | undefined;

function removeBadge(element: HTMLSpanElement): void {
  if (game.tooltip.element === element || element.matches(':hover')) {
    game.tooltip.clearPending();
    game.tooltip.deactivate();
  }
  element.remove();
}

function clearThreatenedTokenBadges(): void {
  for (const element of badges.values()) removeBadge(element);
  badges.clear();
  container?.remove();
  container = undefined;
}

function positionThreatenedTokenBadges(): void {
  if (!canvas.ready) return;
  for (const [id, element] of badges) {
    const token = canvas.tokens.get(id);
    if (!token || !token.controlled || !token.isVisible) {
      removeBadge(element);
      badges.delete(id);
      continue;
    }
    const { x, y, width } = token.bounds;
    const point = canvas.stage.toGlobal({ x: x + width / 2, y });
    element.style.left = `${point.x}px`;
    element.style.top = `${point.y}px`;
  }
}

function updateThreatenedTokenBadges(threatened: readonly ThreatenedTokenBadge[]): void {
  if (!threatened.length) {
    clearThreatenedTokenBadges();
    return;
  }
  if (!container) {
    container = document.createElement('div');
    container.className = 'dnd35e-threat-badges';
    document.body.append(container);
  }
  const active = new Set(threatened.map(({ id }) => id));
  for (const [id, element] of badges) {
    if (active.has(id)) continue;
    removeBadge(element);
    badges.delete(id);
  }
  for (const { id, color, aooAvailable } of threatened) {
    let element = badges.get(id);
    if (!element) {
      element = document.createElement('span');
      element.className = 'dnd35e-threat-badge';
      element.dataset.tokenId = id;
      element.setAttribute('role', 'img');
      const icon = document.createElement('i');
      icon.className = 'fa-solid fa-swords';
      icon.setAttribute('aria-hidden', 'true');
      element.append(icon);
      container.append(element);
      badges.set(id, element);
    }
    const availability = game.user.isGM ? aooAvailable : undefined;
    let tooltipKey = 'dnd35e.COMBAT.ThreatenedSpace';
    if (availability !== undefined) {
      tooltipKey = availability
        ? 'dnd35e.COMBAT.ThreatenedSpaceAoOAvailable'
        : 'dnd35e.COMBAT.ThreatenedSpaceAoOUnavailable';
    }
    const text = game.i18n.localize(tooltipKey);
    const tooltipChanged = element.dataset.tooltipText !== text;
    element.dataset.tooltipText = text;
    element.setAttribute('aria-label', text);
    if (tooltipChanged && game.tooltip.element === element) game.tooltip.activate(element, { text });
    element.style.color = `#${color.toString(16).padStart(6, '0')}`;
  }
  positionThreatenedTokenBadges();
}

export { clearThreatenedTokenBadges, positionThreatenedTokenBadges, updateThreatenedTokenBadges };
export type { ThreatenedTokenBadge };
