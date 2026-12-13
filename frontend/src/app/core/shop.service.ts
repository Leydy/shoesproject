import { computed, effect, inject, Injectable, signal } from '@angular/core';
import { ApiService, mediaUrl } from './api.service';
import { Bale, CustomerInfo, StoreInfo } from './models';

/** Claves de localStorage por tienda: cada empresa tiene su propio carrito y favoritos. */
const key = (slug: string, name: string) => `shoes.${slug}.${name}`;

export interface CartLine {
  bale: Bale;
  quantity: number;
}

/** Estado del cliente en la tienda: carrito, favoritos, datos recordados e info de la tienda. */
@Injectable({ providedIn: 'root' })
export class ShopService {
  private api = inject(ApiService);

  // ---- tienda actual (/t/{slug}); null fuera de la tienda pública
  readonly slug = signal<string | null>(null);
  readonly base = computed(() => (this.slug() ? `/t/${this.slug()}` : ''));

  // ---- info de la tienda
  readonly info = signal<StoreInfo | null>(null);
  readonly notFound = signal(false);

  // ---- carrito
  private readonly _cart = signal<CartLine[]>([]);
  readonly cart = this._cart.asReadonly();
  readonly cartCount = computed(() => this._cart().reduce((n, l) => n + l.quantity, 0));
  readonly cartTotal = computed(() => this._cart().reduce((t, l) => t + l.bale.price * l.quantity, 0));
  /** Último aviso del carrito (para mostrar un toast al agregar). */
  readonly toast = signal<string | null>(null);
  private toastTimer?: ReturnType<typeof setTimeout>;

  // ---- fotos de cada fardo (fardo → URLs en orden; la primera es la principal)
  readonly gallery = signal<Record<number, string[]>>({});

  /** Fardos para la vitrina: el precio que se muestra y se cobra es el más caro de las listas de precios vigentes. */
  forStore(list: Bale[]): Bale[] {
    return list.map((b) => (b.storePrice != null ? { ...b, price: b.storePrice } : b));
  }

  /** Fotos del fardo: las de la galería o, si no tiene, su imagen principal. */
  photos(bale: Pick<Bale, 'id' | 'imageUrl'>): string[] {
    const list = this.gallery()[bale.id];
    if (list?.length) return list.map((u) => mediaUrl(u));
    return bale.imageUrl ? [mediaUrl(bale.imageUrl)] : [];
  }

  // ---- favoritos
  private readonly _favorites = signal<number[]>([]);
  readonly favorites = this._favorites.asReadonly();

  // ---- datos del cliente para no volver a escribirlos
  readonly savedCustomer = signal<CustomerInfo | null>(null);

  constructor() {
    effect(() => {
      const s = this.slug();
      if (s) localStorage.setItem(key(s, 'cart'), JSON.stringify(this._cart()));
    });
    effect(() => {
      const s = this.slug();
      if (s) localStorage.setItem(key(s, 'favorites'), JSON.stringify(this._favorites()));
    });
  }

  /** Entra a la tienda de una empresa: carga sus datos y el carrito guardado de esa tienda. */
  enter(slug: string) {
    if (this.slug() === slug) return;
    this.slug.set(null); // evita guardar el carrito anterior con la clave nueva
    this._cart.set(read<CartLine[]>(key(slug, 'cart'), []));
    this._favorites.set(read<number[]>(key(slug, 'favorites'), []));
    this.savedCustomer.set(read<CustomerInfo | null>(key(slug, 'customer'), null));
    this.info.set(null);
    this.notFound.set(false);
    this.slug.set(slug);
    this.gallery.set({});
    this.api.storeInfo().subscribe({ next: (i) => this.info.set(i), error: () => this.notFound.set(true) });
    this.api.baleGallery().subscribe({ next: (g) => this.gallery.set(g), error: () => undefined });
  }

  leave() {
    this.slug.set(null);
  }

  /** Ruta dentro de la tienda actual: url('/carrito') → /t/{slug}/carrito. */
  url(path: string): string {
    const b = this.base();
    if (!b) return path;
    return path === '/' || path === '' ? b : b + (path.startsWith('/') ? path : '/' + path);
  }

  get maxQuantity(): number {
    return this.info()?.maxWebQuantity ?? 20;
  }

  quantityOf(baleId: number): number {
    return this._cart().find((l) => l.bale.id === baleId)?.quantity ?? 0;
  }

  /** Agrega al carrito respetando el stock y el máximo por pedido web. Devuelve lo realmente agregado. */
  add(bale: Bale, quantity = 1): number {
    const limit = Math.min(bale.stock, this.maxQuantity);
    const current = this.quantityOf(bale.id);
    const next = Math.min(current + quantity, limit);
    const added = next - current;
    if (added <= 0) {
      this.notify(`No hay más stock disponible de ${bale.name}`);
      return 0;
    }
    this.upsert(bale, next);
    this.notify(`Agregaste ${added} × ${bale.name} al carrito`);
    return added;
  }

  setQuantity(baleId: number, quantity: number) {
    const line = this._cart().find((l) => l.bale.id === baleId);
    if (!line) return;
    const q = Math.max(1, Math.min(quantity, line.bale.stock, this.maxQuantity));
    this.upsert(line.bale, q);
  }

  remove(baleId: number) {
    this._cart.update((c) => c.filter((l) => l.bale.id !== baleId));
  }

  clearCart() {
    this._cart.set([]);
  }

  /** Reemplaza los datos guardados de cada fardo (precio y stock actuales). */
  refreshCart(fresh: Bale[]) {
    this._cart.update((c) =>
      c
        .map((l) => {
          const b = fresh.find((x) => x.id === l.bale.id);
          return b ? { bale: b, quantity: Math.min(l.quantity, Math.max(b.stock, 0)) } : l;
        })
        .filter((l) => l.quantity > 0 && l.bale.active),
    );
  }

  isFavorite(baleId: number): boolean {
    return this._favorites().includes(baleId);
  }

  toggleFavorite(baleId: number) {
    this._favorites.update((f) => (f.includes(baleId) ? f.filter((x) => x !== baleId) : [...f, baleId]));
  }

  rememberCustomer(c: CustomerInfo) {
    this.savedCustomer.set(c);
    localStorage.setItem(key(this.slug() ?? '_', 'customer'), JSON.stringify(c));
  }

  whatsappLink(text: string): string {
    const n = this.info()?.whatsapp ?? '';
    return `https://wa.me/${n}?text=${encodeURIComponent(text)}`;
  }

  notify(message: string) {
    this.toast.set(message);
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toast.set(null), 2500);
  }

  private upsert(bale: Bale, quantity: number) {
    this._cart.update((c) =>
      c.some((l) => l.bale.id === bale.id)
        ? c.map((l) => (l.bale.id === bale.id ? { bale, quantity } : l))
        : [...c, { bale, quantity }],
    );
  }
}

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
