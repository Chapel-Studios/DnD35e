import { COMBAT_KEYS, SQUARE_BADGE_CORNER } from '@settings/combat/constants.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';

type SquareBadgeCorner = (typeof SQUARE_BADGE_CORNER)[keyof typeof SQUARE_BADGE_CORNER];

/** One icon slot within a square badge. `role` is left open-ended for future hazard icons. */
interface SquareBadgeIcon {
  role: string;
  iconClass: string;
  color: number;
  tooltipKey: string;
}

interface SquareBadge extends GridOffset {
  icons: readonly SquareBadgeIcon[];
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

function clearSquareBadges(): void {
  for (const element of badges.values()) removeBadge(element);
  badges.clear();
  container?.remove();
  container = undefined;
}

function getBadgeAnchorPoint(i: number, j: number, corner: SquareBadgeCorner): { x: number; y: number } {
  const { x, y } = canvas.grid.getTopLeftPoint({ i, j });
  const { sizeX, sizeY } = canvas.grid;
  // Clearance from the grid cell's own border — the badge's anchored corner sits here, not
  // flush against the cell edge.
  const margin = Math.min(sizeX, sizeY) * 0.12;
  switch (corner) {
    case SQUARE_BADGE_CORNER.UPPER_RIGHT: return { x: x + sizeX - margin, y: y + margin };
    case SQUARE_BADGE_CORNER.LOWER_LEFT: return { x: x + margin, y: y + sizeY - margin };
    case SQUARE_BADGE_CORNER.LOWER_RIGHT: return { x: x + sizeX - margin, y: y + sizeY - margin };
    case SQUARE_BADGE_CORNER.CENTER: return { x: x + sizeX / 2, y: y + sizeY / 2 };
    case SQUARE_BADGE_CORNER.UPPER_LEFT:
    default: return { x: x + margin, y: y + margin };
  }
}

/**
 * A multi-icon badge must grow away from its anchored corner, not straddle it — e.g. an
 * upper-left badge keeps its own top-left pinned to the anchor point and grows rightward,
 * rather than centering (and thus creeping back toward the cell's center) as icons are added.
 */
function getBadgeTransform(corner: SquareBadgeCorner): string {
  switch (corner) {
    case SQUARE_BADGE_CORNER.UPPER_RIGHT: return 'translateX(-100%)';
    case SQUARE_BADGE_CORNER.LOWER_LEFT: return 'translateY(-100%)';
    case SQUARE_BADGE_CORNER.LOWER_RIGHT: return 'translate(-100%, -100%)';
    case SQUARE_BADGE_CORNER.CENTER: return 'translate(-50%, -50%)';
    case SQUARE_BADGE_CORNER.UPPER_LEFT:
    default: return '';
  }
}

function positionSquareBadges(): void {
  if (!canvas.ready) return;
  const corner = game.settings.get(SYSTEM_ID, COMBAT_KEYS.SQUARE_BADGE_CORNER) as SquareBadgeCorner;
  const transform = getBadgeTransform(corner);
  for (const [key, element] of badges) {
    const [i, j] = key.split(',').map(Number);
    const { x, y } = getBadgeAnchorPoint(i, j, corner);
    const point = canvas.stage.toGlobal({ x, y });
    element.style.left = `${point.x}px`;
    element.style.top = `${point.y}px`;
    element.style.transform = transform;
  }
}

function updateSquareBadges(squares: readonly SquareBadge[]): void {
  if (!squares.length) {
    clearSquareBadges();
    return;
  }
  if (!container) {
    container = document.createElement('div');
    container.className = 'srd35e-square-badges';
    document.body.append(container);
  }
  const active = new Set(squares.map(({ i, j }) => `${i},${j}`));
  for (const [key, element] of badges) {
    if (active.has(key)) continue;
    removeBadge(element);
    badges.delete(key);
  }
  for (const { i, j, icons } of squares) {
    const key = `${i},${j}`;
    let element = badges.get(key);
    if (!element) {
      element = document.createElement('span');
      element.className = 'srd35e-square-badge';
      element.dataset.square = key;
      element.setAttribute('role', 'img');
      container.append(element);
      badges.set(key, element);
    }
    element.replaceChildren();
    const tooltipParts: string[] = [];
    for (const icon of icons) {
      const iconElement = document.createElement('i');
      iconElement.className = icon.iconClass;
      iconElement.style.color = `#${icon.color.toString(16).padStart(6, '0')}`;
      iconElement.setAttribute('aria-hidden', 'true');
      element.append(iconElement);
      tooltipParts.push(game.i18n.localize(icon.tooltipKey));
    }
    const text = tooltipParts.join(' ');
    const tooltipChanged = element.dataset.tooltipText !== text;
    element.dataset.tooltipText = text;
    element.setAttribute('aria-label', text);
    if (tooltipChanged && game.tooltip.element === element) game.tooltip.activate(element, { text });
  }
  positionSquareBadges();
}

export { clearSquareBadges, positionSquareBadges, updateSquareBadges };
export type { SquareBadge, SquareBadgeIcon };
