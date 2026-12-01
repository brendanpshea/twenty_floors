import type { ItemDef } from '../core/types';
import { KEY_ITEM_ID } from '../data/keys';
import { itemIconImg, itemIconUrl } from './itemIcons';

/**
 * The floor's key (src/data/keys.ts) wears the painted `key` icon (public/assets/icons/key.webp). The item icon table in itemIcons.ts
 * maps items by id and has no row for it, so the key is mapped here, and `itemImg` is the one call the item rows use in place of
 * `itemIconImg`: the key's icon, else whatever the table says.
 */
export function itemImg(item: ItemDef, px: number): HTMLImageElement | null {
  if (item.id !== KEY_ITEM_ID) return itemIconImg(item, px);
  const img = document.createElement('img');
  img.className = 'tf-item-img';
  img.src = itemIconUrl('key');
  img.alt = '';
  img.loading = 'lazy';
  img.decoding = 'async';
  img.width = px;
  img.height = px;
  img.draggable = false;
  return img;
}
