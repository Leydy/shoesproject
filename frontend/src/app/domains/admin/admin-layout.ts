import { DatePipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { BranchService } from '../../core/branch.service';
import { MenuItem, MenuSection } from '../../core/models';
import { AdminIcon } from './admin-icon';

/**
 * Panel interno, con el diseño de Financial: menú lateral oscuro con grupos que se abren
 * uno a la vez, barra superior blanca y contenido sobre fondo gris claro.
 * El menú viene del backend según los roles del usuario.
 */
@Component({
  selector: 'app-admin-layout',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, DatePipe, AdminIcon],
  template: `
    <div class="admin-shell flex min-h-full">
      <!-- Fondo oscuro del menú en celular -->
      @if (menuOpen()) {
        <div class="fixed inset-0 z-30 bg-slate-900/40 lg:hidden" (click)="menuOpen.set(false)"></div>
      }

      <aside class="no-print fixed inset-y-0 left-0 z-40 flex w-[280px] shrink-0 flex-col bg-[#111827] text-slate-300 transition-all duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0"
             [class.-translate-x-full]="!menuOpen()"
             [class.lg:!w-0]="!sidebarOpen()" [class.lg:overflow-hidden]="!sidebarOpen()">
        <!-- Logo -->
        <div class="flex items-center justify-between px-6 pt-5">
          <a routerLink="/admin/dashboard" class="flex items-center gap-2 text-white" title="Inicio">
            <svg viewBox="0 0 32 32" class="h-8 w-8"><path d="M16 2 30 16 16 30 2 16Z" fill="#3b82f6"/><path d="M16 9 23 16 16 23 9 16Z" fill="#111827"/><path d="M16 13 19 16 16 19 13 16Z" fill="#93c5fd"/></svg>
          </a>
          <a routerLink="/admin/account" class="text-slate-400 hover:text-white" title="Mi cuenta">
            <app-admin-icon name="user" cls="h-6 w-6" />
          </a>
        </div>

        <!-- Empresa y usuario -->
        <div class="flex flex-col items-center px-6 pb-4 pt-4 text-center">
          <div class="flex h-24 w-24 items-center justify-center rounded-full border-2 border-slate-500/60 bg-[#1e3a5f] text-4xl font-bold text-white shadow-inner">
            {{ initial() }}
          </div>
          <p class="mt-4 w-full truncate text-[15px] font-semibold text-white">{{ auth.user()?.fullName }}</p>
          <p class="w-full truncate text-sm text-slate-400">{{ auth.user()?.email }}</p>
        </div>

        <!-- Menú: un grupo abierto a la vez -->
        <nav class="flex-1 overflow-y-auto px-3 pb-4">
          @if (auth.canAccess('/admin/orders/new')) {
            <a routerLink="/admin/orders/new"
               class="mx-1 mb-3 flex items-center justify-center gap-2 rounded-md bg-blue-600 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-500">
              <app-admin-icon name="plus" cls="h-5 w-5" /> Nueva venta
            </a>
          }
          @for (group of auth.menu() ?? []; track group.id) {
            <button type="button" (click)="toggle(group.id)"
                    class="group flex w-full items-center gap-4 rounded-md px-4 py-3 text-left transition hover:bg-white/5"
                    [class.text-white]="openGroup() === group.id">
              <app-admin-icon [group]="group.title" cls="h-6 w-6 text-slate-400 group-hover:text-slate-200" />
              <span class="min-w-0 flex-1">
                <span class="block truncate text-sm font-semibold text-slate-100">{{ group.title }}</span>
                <span class="block truncate text-xs text-slate-400">{{ group.subtitle || group.title }}</span>
              </span>
              <svg class="h-4 w-4 text-slate-400 transition-transform" [class.rotate-90]="openGroup() === group.id" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" /></svg>
            </button>
            @if (openGroup() === group.id) {
              <div class="mb-1 space-y-0.5">
                @for (item of group.children; track item.id) {
                  <a [routerLink]="item.link" routerLinkActive="!bg-white/10 !text-white"
                     [routerLinkActiveOptions]="{ exact: item.link === '/admin/orders' }"
                     class="flex items-center gap-4 rounded-md py-2.5 pl-14 pr-4 text-sm font-medium text-slate-300 transition hover:bg-white/5 hover:text-white">
                    <app-admin-icon [link]="item.link" cls="h-5 w-5" />
                    <span class="truncate">{{ item.title }}</span>
                  </a>
                }
              </div>
            }
          } @empty {
            <p class="px-4 text-sm text-slate-500">{{ auth.menu() ? 'Sin opciones asignadas' : 'Cargando menú…' }}</p>
          }
        </nav>

        <div class="border-t border-white/10 p-3">
          <button class="flex w-full items-center gap-4 rounded-md px-4 py-2.5 text-sm font-medium text-slate-300 hover:bg-white/5 hover:text-white" (click)="auth.logout()">
            <svg class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15M12 9l-3 3m0 0l3 3m-3-3h12.75" /></svg>
            Cerrar sesión
          </button>
        </div>
      </aside>

      <div class="flex min-w-0 flex-1 flex-col">
        <!-- Barra superior -->
        <header class="no-print sticky top-0 z-20 flex h-16 items-center gap-4 border-b border-slate-200 bg-white px-4 shadow-sm lg:px-6">
          <button class="rounded-md p-2 text-slate-600 hover:bg-slate-100" (click)="toggleSidebar()" aria-label="Menú">
            <svg class="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" /></svg>
          </button>
          <div class="min-w-0 flex-1 leading-tight">
            <p class="truncate text-[15px] font-medium uppercase text-slate-800">{{ companyName() }}</p>
            <p class="truncate text-xs text-slate-500 first-letter:uppercase">{{ today | date: "EEEE d 'de' MMMM" : '' : 'es-PE' }}</p>
          </div>
          @if (branch.multi()) {
            @if (branch.canChoose()) {
              <label class="flex items-center gap-2 rounded-md border border-slate-200 px-3 py-1.5 text-sm" title="Sucursal en la que estás trabajando">
                <span class="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Sucursal</span>
                <select class="bg-transparent font-medium uppercase text-slate-800 outline-none" [value]="branch.currentId()" (change)="branch.choose(+$any($event.target).value)">
                  @for (b of branch.active(); track b.id) { <option [value]="b.id">{{ b.name }}</option> }
                </select>
              </label>
            } @else {
              <span class="rounded-md border border-slate-200 px-3 py-1.5 text-sm font-medium uppercase text-slate-700">{{ branch.current()?.name }}</span>
            }
          }
          @if (auth.user()?.companySlug; as slug) {
            <a class="hidden items-center gap-2 rounded-md border border-slate-200 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 sm:inline-flex" [href]="'/t/' + slug" target="_blank" title="Abre tu tienda online en otra pestaña">
              <app-admin-icon name="globe" cls="h-4 w-4" /> Ver mi tienda
            </a>
          }
        </header>

        @if (daysLeft() !== null && daysLeft()! <= 7) {
          <div class="no-print mx-4 mt-4 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 lg:mx-8">
            Tu plan vence {{ daysLeft() === 0 ? 'hoy' : 'en ' + daysLeft() + ' día(s)' }}. Renuévalo con tu proveedor para no perder el acceso.
          </div>
        }

        <main class="flex-1 overflow-auto p-4 lg:p-8">
          <!-- Encabezado como en Financial: § 01 · GRUPO -->
          @if (current(); as c) {
            <p class="no-print page-kicker">§ {{ c.num }} · {{ c.group }}</p>
          }
          <router-outlet />
        </main>
      </div>
    </div>
  `,
})
export class AdminLayout implements OnInit {
  protected auth = inject(AuthService);
  protected branch = inject(BranchService);
  private router = inject(Router);
  protected readonly openGroup = signal<number | null>(null);
  protected readonly menuOpen = signal(false);
  protected readonly sidebarOpen = signal(true);
  protected readonly today = new Date();
  private readonly url = signal(this.router.url);

  protected readonly companyName = computed(() => this.auth.user()?.companyName ?? 'Plataforma');
  protected readonly initial = computed(() => this.companyName().charAt(0).toUpperCase());
  protected readonly daysLeft = computed(() => this.auth.user()?.subscriptionDaysLeft ?? null);

  /** Opción del menú que corresponde a la pantalla actual (la de enlace más largo que coincide). */
  protected readonly current = computed(() => {
    const url = this.url().split('?')[0];
    let best: { group: MenuSection; item: MenuItem; index: number } | null = null;
    for (const group of this.auth.menu() ?? []) {
      group.children.forEach((item, index) => {
        const hit = url === item.link || url.startsWith(item.link + '/');
        if (hit && (!best || item.link.length > best.item.link.length)) best = { group, item, index };
      });
    }
    if (!best) return null;
    const b = best as { group: MenuSection; item: MenuItem; index: number };
    return { group: b.group.title, groupId: b.group.id, num: String(b.index + 1).padStart(2, '0') };
  });

  ngOnInit() {
    this.auth.loadMenu().subscribe(() => this.openCurrentGroup());
    if (this.auth.user()?.companyId) this.branch.load();
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd)).subscribe((e) => {
      this.url.set((e as NavigationEnd).urlAfterRedirects);
      this.menuOpen.set(false); // en celular, el menú se cierra al elegir una opción
      this.openCurrentGroup();
    });
  }

  /** Abre el grupo de la pantalla actual, como hace Financial. */
  private openCurrentGroup() {
    const c = this.current();
    if (c) this.openGroup.set(c.groupId);
  }

  toggle(id: number) {
    this.openGroup.set(this.openGroup() === id ? null : id);
  }

  toggleSidebar() {
    if (window.matchMedia('(min-width: 1024px)').matches) this.sidebarOpen.set(!this.sidebarOpen());
    else this.menuOpen.set(!this.menuOpen());
  }
}
