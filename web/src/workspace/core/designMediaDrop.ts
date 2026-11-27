interface DropCard { id: string; x: number; y: number; w: number; h: number; rotation?: number; zIndex?: number; hidden?: boolean; locked?: boolean }

/** Hit testing in canvas coordinates also works while the source owns pointer
 * capture. Callers provide only the current page's generation cards. */
export function designMediaDropTarget(cards: readonly DropCard[], point: { x: number; y: number }): string | undefined {
  return cards.map((card, order) => ({ card, order }))
    .filter(({ card }) => {
      if (card.hidden || card.locked) return false;
      const angle = -(card.rotation ?? 0) * Math.PI / 180;
      const dx = point.x - card.x - card.w / 2, dy = point.y - card.y - card.h / 2;
      const x = dx * Math.cos(angle) - dy * Math.sin(angle), y = dx * Math.sin(angle) + dy * Math.cos(angle);
      return Math.abs(x) <= card.w / 2 && Math.abs(y) <= card.h / 2;
    })
    .sort((a, b) => (b.card.zIndex ?? 0) - (a.card.zIndex ?? 0) || b.order - a.order)[0]?.card.id;
}
