export const BIR_CART_EVENT = 'bir-cart-updated';

export function getShopCartStorageKey(userId?: string | null): string {
  return `bir_shop_cart_${userId || 'guest'}`;
}

export function readStoredCart(userId?: string | null): Record<string, number> {
  if (typeof window === 'undefined') return {};
  const storageKey = getShopCartStorageKey(userId);
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const clean: Record<string, number> = {};
    for (const [id, qty] of Object.entries(parsed)) {
      const n = Number(qty);
      if (typeof id === 'string' && id && Number.isFinite(n) && n > 0) {
        clean[id] = Math.floor(n);
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function writeStoredCart(userId: string | null | undefined, cart: Record<string, number>): void {
  if (typeof window === 'undefined') return;
  const storageKey = getShopCartStorageKey(userId);
  try {
    if (Object.keys(cart).length === 0) {
      localStorage.removeItem(storageKey);
    } else {
      localStorage.setItem(storageKey, JSON.stringify(cart));
    }
  } catch {
    // ignore storage quota errors
  }
  window.dispatchEvent(new CustomEvent(BIR_CART_EVENT));
}

export function countCartItems(cart: Record<string, number>): number {
  return Object.values(cart).reduce((sum, n) => sum + (Number.isFinite(n) ? n : 0), 0);
}
