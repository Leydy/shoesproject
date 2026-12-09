import { inject, Pipe, PipeTransform } from '@angular/core';
import { ShopService } from '../../core/shop.service';

/** Prefija los enlaces de la tienda con /t/{slug}: '/carrito' | store → '/t/zapateria-ana/carrito'. */
@Pipe({ name: 'store' })
export class StoreLinkPipe implements PipeTransform {
  private shop = inject(ShopService);

  transform(value: string | (string | number)[]): string | (string | number)[] {
    if (Array.isArray(value)) {
      const [first, ...rest] = value;
      return [this.shop.url(String(first)), ...rest];
    }
    return this.shop.url(value);
  }
}
