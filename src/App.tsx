import {
  BrainCircuit,
  Compass,
  FlaskConical,
  LogOut,
  Menu,
  Minus,
  Package,
  Plus,
  ShoppingBag,
  Sparkles,
  Terminal,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AuthModal } from './components/AuthModal';
import { BrandMark } from './components/BrandMark';
import { DiscoveryView } from './components/DiscoveryView';
import { EvalDashboardView } from './components/EvalDashboardView';
import { GenieWorkspace } from './components/GenieWorkspace';
import { GroupCartView } from './components/GroupCartView';
import { IntelligenceHubView } from './components/IntelligenceHubView';
import { LandingPage } from './components/LandingPage';
import { McpConsoleView } from './components/McpConsoleView';
import { OrderGuardModal } from './components/OrderGuardModal';
import { OrdersView } from './components/OrdersView';
import { ProfileView } from './components/ProfileView';
import { api, setUnauthorizedHandler } from './lib/api';
import type {
  CartDTO,
  DatasetStatsDTO,
  GroupRoomDTO,
  OrderDTO,
  OrderPreviewDTO,
  UserProfile,
} from './shared/types';

type ActiveTab = 'genie' | 'discover' | 'intelligence' | 'groups' | 'orders' | 'profile' | 'mcp' | 'eval';

interface Toast {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'error';
}

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [publicBrowse, setPublicBrowse] = useState(false);
  const [authModal, setAuthModal] = useState<'login' | 'signup' | null>(null);
  const [startingGuest, setStartingGuest] = useState(false);

  const [activeTab, setActiveTab] = useState<ActiveTab>('genie');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);

  const [stats, setStats] = useState<DatasetStatsDTO | null>(null);
  const [geminiConfigured, setGeminiConfigured] = useState(true);
  const [cart, setCart] = useState<CartDTO | null>(null);
  const [groups, setGroups] = useState<GroupRoomDTO[]>([]);
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [orders, setOrders] = useState<OrderDTO[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);

  const [preview, setPreview] = useState<OrderPreviewDTO | null>(null);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);

  const activeGroup = groups.find((g) => g.id === activeGroupId) ?? null;

  const showToast = useCallback((message: string, tone: Toast['tone'] = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  useEffect(() => {
    api.datasetStats().then(setStats).catch(() => {});
    api
      .health()
      .then((h) => setGeminiConfigured(h.geminiConfigured))
      .catch(() => {});
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
      setCart(null);
      setGroups([]);
      setActiveGroupId(null);
      setOrders([]);
      setSelectedOrderId(null);
      setPreview(null);
      setCartDrawerOpen(false);
      showToast('Your session expired or the server restarted. Please sign in again or start a Guest Session.', 'error');
    });
    return () => setUnauthorizedHandler(null);
  }, [showToast]);

  const refreshCart = useCallback(async (groupRoomId?: string | null) => {
    if (!user) return;
    try {
      const targetGroup = groupRoomId !== undefined ? groupRoomId : activeGroupId;
      const c = await api.getCart(targetGroup ?? undefined);
      setCart(c);
    } catch {
      // ignore transient
    }
  }, [user, activeGroupId]);

  const refreshGroups = useCallback(async () => {
    if (!user) return;
    try {
      const list = await api.listGroups();
      setGroups(list);
    } catch {
      // ignore
    }
  }, [user]);

  const refreshOrders = useCallback(async () => {
    if (!user) return;
    try {
      const list = await api.listOrders();
      setOrders(list);
      if (list.length > 0 && !selectedOrderId) {
        setSelectedOrderId(list[0].id);
      }
    } catch {
      // ignore
    }
  }, [user, selectedOrderId]);

  useEffect(() => {
    if (!user) return;
    refreshCart();
    refreshGroups();
    refreshOrders();
  }, [user, refreshCart, refreshGroups, refreshOrders]);

  async function handleStartGuest() {
    setStartingGuest(true);
    try {
      const guest = await api.startGuestSession({ city: 'Bengaluru', diet: 'veg', allergens: ['peanut'] });
      setUser(guest);
      setPublicBrowse(false);
      setActiveTab('genie');
      showToast(`Signed in as ${guest.name} (Bengaluru · veg · blocks peanut).`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create guest session.', 'error');
    } finally {
      setStartingGuest(false);
    }
  }

  function handleAuthenticated(u: UserProfile) {
    setUser(u);
    setAuthModal(null);
    setPublicBrowse(false);
    setActiveTab('genie');
    showToast(`Welcome, ${u.name}. AllergyShield is active.`, 'success');
  }

  async function handleLogout() {
    await api.logout();
    setUser(null);
    setCart(null);
    setGroups([]);
    setActiveGroupId(null);
    setOrders([]);
    setSelectedOrderId(null);
    setPreview(null);
    setPublicBrowse(false);
    setCartDrawerOpen(false);
  }

  async function handleRequestPreview(groupRoomId?: string) {
    try {
      const p = await api.previewOrder(groupRoomId ?? activeGroupId ?? undefined);
      setPreview(p);
      setCartDrawerOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not create order preview.', 'error');
    }
  }

  async function handleConfirmOrder(opts: {
    confirmationId: string;
    highValueConfirmed: boolean;
    paymentMode: 'COD' | 'UPI_DEMO' | 'CARD_DEMO';
  }) {
    setPlacingOrder(true);
    try {
      const idempotencyKey = `web_${opts.confirmationId.slice(-12)}`;
      const order = await api.placeOrder({
        confirmationId: opts.confirmationId,
        highValueConfirmed: opts.highValueConfirmed,
        paymentMode: opts.paymentMode,
        idempotencyKey,
      });
      setPreview(null);
      setOrders((prev) => [order, ...prev]);
      setSelectedOrderId(order.id);
      await refreshCart();
      await refreshGroups();
      setActiveTab('orders');
      showToast(`Order ${order.id} placed at ${order.restaurantName}.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'OrderGuard blocked order placement.', 'error');
    } finally {
      setPlacingOrder(false);
    }
  }

  async function handleCartQty(itemId: string, nextQty: number) {
    try {
      const updated = await api.updateCartItem(itemId, nextQty, activeGroupId ?? undefined);
      setCart(updated);
      await refreshGroups();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update cart.', 'error');
    }
  }

  async function handleRemoveItem(itemId: string) {
    try {
      const updated = await api.removeCartItem(itemId, activeGroupId ?? undefined);
      setCart(updated);
      await refreshGroups();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not remove item.', 'error');
    }
  }

  async function handleClearCart() {
    try {
      const updated = await api.clearCart(activeGroupId ?? undefined);
      setCart(updated);
      await refreshGroups();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not clear cart.', 'error');
    }
  }

  function handleSelectGroup(room: GroupRoomDTO | null) {
    setActiveGroupId(room?.id ?? null);
    refreshCart(room?.id ?? null);
  }

  function handleOrderUpdated(updated: OrderDTO) {
    setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
  }

  // Landing Page (unauthenticated & not browsing)
  if (!user && !publicBrowse) {
    return (
      <>
        <LandingPage
          stats={stats}
          onStartGuest={handleStartGuest}
          onOpenAuth={(m) => setAuthModal(m)}
          onBrowsePublic={() => setPublicBrowse(true)}
          startingGuest={startingGuest}
        />
        {authModal && (
          <AuthModal
            initialMode={authModal}
            onAuthenticated={handleAuthenticated}
            onClose={() => setAuthModal(null)}
          />
        )}
        <ToastStack toasts={toasts} />
      </>
    );
  }

  // Public Browse mode without login
  if (!user && publicBrowse) {
    return (
      <div className="min-h-screen bg-[#0B0F19] text-[#F1F5F9]">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-[rgba(148,163,184,0.14)] bg-[#0B0F19]/95 px-6 backdrop-blur-md">
          <button
            onClick={() => setPublicBrowse(false)}
            className="flex items-center gap-2.5"
          >
            <BrandMark size={26} />
            <span className="font-display text-base font-bold text-[#F1F5F9]">Twiggy Genie</span>
          </button>
          <div className="flex items-center gap-2.5">
            <button
              onClick={() => setAuthModal('login')}
              className="whitespace-nowrap rounded-lg px-3 py-1.5 text-sm text-[#94A3B8] hover:text-[#F1F5F9]"
            >
              Sign in
            </button>
            <button
              onClick={handleStartGuest}
              disabled={startingGuest}
              className="whitespace-nowrap rounded-lg bg-[#7C3AED] px-4 py-1.5 text-sm font-semibold text-white hover:bg-[#6D28D9]"
            >
              {startingGuest ? 'Starting...' : 'Start Guest Session'}
            </button>
          </div>
        </header>
        <DiscoveryView
          user={null}
          cuisines={stats?.cuisines ?? []}
          activeGroup={null}
          onCartChanged={async () => {}}
          onToast={showToast}
          onRequireAuth={() => setAuthModal('signup')}
        />
        {authModal && (
          <AuthModal
            initialMode={authModal}
            onAuthenticated={handleAuthenticated}
            onClose={() => setAuthModal(null)}
          />
        )}
        <ToastStack toasts={toasts} />
      </div>
    );
  }

  // Authenticated Full Workspace Shell
  const navItems: Array<{ id: ActiveTab; label: string; icon: typeof Sparkles }> = [
    { id: 'genie', label: 'Genie AI', icon: Sparkles },
    { id: 'discover', label: 'Restaurants', icon: Compass },
    { id: 'intelligence', label: 'Intelligence Lab', icon: BrainCircuit },
    { id: 'groups', label: 'Group Cart', icon: Users },
    { id: 'orders', label: 'Orders', icon: Package },
    { id: 'profile', label: 'Safety Profile', icon: User },
    { id: 'mcp', label: 'MCP Console', icon: Terminal },
    { id: 'eval', label: 'Eval Suite', icon: FlaskConical },
  ];

  const activeLabel = navItems.find((n) => n.id === activeTab)?.label ?? 'Genie AI';

  return (
    <div className="flex min-h-screen bg-[#0B0F19] text-[#F1F5F9]">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Left Sidebar (240px) */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-60 flex-col border-r border-[rgba(148,163,184,0.12)] bg-[#0E1320] transition-transform md:static md:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-[rgba(148,163,184,0.12)] px-4">
          <div className="flex items-center gap-2.5">
            <BrandMark size={26} />
            <span className="font-display text-base font-bold tracking-tight text-[#F1F5F9]">
              Twiggy Genie
            </span>
          </div>
          <button
            onClick={() => setSidebarOpen(false)}
            className="rounded p-1 text-[#94A3B8] md:hidden"
            aria-label="Close sidebar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setActiveTab(item.id);
                  setSidebarOpen(false);
                }}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
                  active
                    ? 'bg-[#7C3AED]/15 text-[#F1F5F9]'
                    : 'text-[#94A3B8] hover:bg-[#172033] hover:text-[#F1F5F9]'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#A78BFA]' : ''}`} />
                <span className="whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[rgba(148,163,184,0.12)] p-4">
          <div className="truncate text-xs font-medium text-[#F1F5F9]">{user!.name}</div>
          <div className="mt-0.5 truncate text-[11px] uppercase text-[#94A3B8]">
            {user!.city} · {user!.diet}
          </div>
          <button
            onClick={handleLogout}
            className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[rgba(148,163,184,0.18)] py-1.5 text-xs text-[#94A3B8] transition hover:bg-[#172033] hover:text-[#F1F5F9]"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar Contract */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-[rgba(148,163,184,0.12)] bg-[#0B0F19]/95 px-5 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSidebarOpen(true)}
              className="rounded-lg p-1.5 text-[#94A3B8] hover:bg-[#172033] md:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm">
              <span className="text-[#64748B]">Twiggy Genie</span>
              <span className="text-[#334155]">/</span>
              <span className="font-medium text-[#F1F5F9]">{activeLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              onClick={() => setCartDrawerOpen(true)}
              className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg border border-[rgba(148,163,184,0.2)] bg-[#111827] px-3.5 py-2 text-xs font-medium text-[#F1F5F9] transition hover:border-[#7C3AED]"
            >
              <ShoppingBag className="h-3.5 w-3.5 text-[#A78BFA]" />
              <span>{activeGroup ? 'Group Cart' : 'Cart'}</span>
              <span className="font-mono-num text-[#10B981]">
                {cart?.totals.itemCount ?? 0}
              </span>
            </button>
          </div>
        </header>

        {/* Active View */}
        <main className="min-w-0 flex-1">
          {activeTab === 'genie' && (
            <GenieWorkspace
              user={user!}
              cart={cart}
              activeGroup={activeGroup}
              geminiConfigured={geminiConfigured}
              onCartChanged={() => Promise.all([refreshCart(), refreshGroups()]).then(() => {})}
              onUserPreferencesChanged={(preferences) =>
                setUser((prev) => (prev ? { ...prev, preferences } : prev))
              }
              onOpenPreview={(p) => setPreview(p)}
              onRequestPreviewFromCart={() => handleRequestPreview()}
              onOpenCartDrawer={() => setCartDrawerOpen(true)}
              onNavigateProfile={() => setActiveTab('profile')}
              onToast={showToast}
            />
          )}
          {activeTab === 'discover' && (
            <DiscoveryView
              user={user!}
              cuisines={stats?.cuisines ?? []}
              activeGroup={activeGroup}
              onCartChanged={() => Promise.all([refreshCart(), refreshGroups()]).then(() => {})}
              onToast={showToast}
              onRequireAuth={() => setAuthModal('signup')}
            />
          )}
          {activeTab === 'intelligence' && (
            <IntelligenceHubView
              user={user!}
              activeGroup={activeGroup}
              cuisines={stats?.cuisines ?? []}
              onCartChanged={() => Promise.all([refreshCart(), refreshGroups()]).then(() => {})}
              onOpenPreview={(p) => setPreview(p)}
              onToast={showToast}
            />
          )}
          {activeTab === 'groups' && (
            <GroupCartView
              groups={groups}
              activeGroupId={activeGroupId}
              onSelectGroup={handleSelectGroup}
              onRefreshGroups={refreshGroups}
              onPreviewGroup={(roomId) => handleRequestPreview(roomId)}
              onToast={showToast}
            />
          )}
          {activeTab === 'orders' && (
            <OrdersView
              orders={orders}
              selectedOrderId={selectedOrderId}
              onSelectOrder={setSelectedOrderId}
              onOrdersUpdated={handleOrderUpdated}
              onToast={showToast}
            />
          )}
          {activeTab === 'profile' && (
            <ProfileView
              user={user!}
              onUserUpdated={(u) => {
                setUser(u);
                refreshCart();
              }}
              onToast={showToast}
            />
          )}
          {activeTab === 'mcp' && (
            <McpConsoleView onCartChanged={() => Promise.all([refreshCart(), refreshGroups()]).then(() => {})} />
          )}
          {activeTab === 'eval' && (
            <EvalDashboardView geminiConfigured={geminiConfigured} onToast={showToast} />
          )}
        </main>
      </div>

      {/* Slide-over Cart Drawer */}
      {cartDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs">
          <div className="flex h-full w-full max-w-md flex-col border-l border-[rgba(148,163,184,0.2)] bg-[#111827] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[rgba(148,163,184,0.14)] px-5 py-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#F1F5F9]">
                  {activeGroup ? `Group: ${activeGroup.name}` : 'Your SmartCart'}
                </h2>
                {cart && (
                  <p className="font-mono-num text-[11px] text-[#64748B]">
                    Cart v{cart.version} · {cart.restaurantName ?? 'Empty'}
                  </p>
                )}
              </div>
              <button
                onClick={() => setCartDrawerOpen(false)}
                className="rounded-lg p-1.5 text-[#94A3B8] hover:bg-[#172033] hover:text-[#F1F5F9]"
                aria-label="Close cart"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4">
              {!cart || cart.items.length === 0 ? (
                <div className="py-12 text-center text-sm text-[#94A3B8]">
                  Your cart is empty. Add AllergyShield-verified dishes from Discovery or ask Genie.
                </div>
              ) : (
                <div className="space-y-3">
                  {cart.items.map((item) => (
                    <div
                      key={item.itemId}
                      className="rounded-lg border border-[rgba(148,163,184,0.14)] bg-[#0B0F19] p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-medium text-[#F1F5F9]">{item.dishName}</div>
                          <div className="mt-0.5 text-[11px] text-[#64748B]">
                            ₹{item.unitPrice} each · added by {item.addedByName}
                          </div>
                        </div>
                        <button
                          onClick={() => handleRemoveItem(item.itemId)}
                          className="text-[#64748B] hover:text-[#EF4444]"
                          aria-label={`Remove ${item.dishName}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="mt-3 flex items-center justify-between">
                        <div className="inline-flex items-center gap-2 rounded-lg border border-[rgba(148,163,184,0.18)] bg-[#111827] px-1.5 py-1">
                          <button
                            onClick={() => handleCartQty(item.itemId, item.quantity - 1)}
                            className="p-0.5 text-[#94A3B8] hover:text-[#F1F5F9]"
                            aria-label="Decrease quantity"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="font-mono-num min-w-[20px] text-center text-xs text-[#F1F5F9]">
                            {item.quantity}
                          </span>
                          <button
                            onClick={() => handleCartQty(item.itemId, item.quantity + 1)}
                            className="p-0.5 text-[#94A3B8] hover:text-[#F1F5F9]"
                            aria-label="Increase quantity"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <span className="font-mono-num text-sm font-semibold text-[#F1F5F9]">
                          ₹{item.lineTotal}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {cart && cart.items.length > 0 && (
              <div className="space-y-3 border-t border-[rgba(148,163,184,0.14)] px-5 py-4">
                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between text-[#94A3B8]">
                    <span>Subtotal</span>
                    <span className="font-mono-num">₹{cart.totals.subtotal}</span>
                  </div>
                  <div className="flex justify-between text-[#94A3B8]">
                    <span>GST (5%)</span>
                    <span className="font-mono-num">₹{cart.totals.gstTax}</span>
                  </div>
                  <div className="flex justify-between text-[#94A3B8]">
                    <span>Delivery & Packaging</span>
                    <span className="font-mono-num">
                      ₹{cart.totals.deliveryFee + cart.totals.packagingFee}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-[rgba(148,163,184,0.14)] pt-2 text-sm font-semibold text-[#F1F5F9]">
                    <span>Total</span>
                    <span className="font-mono-num">₹{cart.totals.grandTotal}</span>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={handleClearCart}
                    className="rounded-lg border border-[rgba(148,163,184,0.2)] px-3 py-2.5 text-xs font-medium text-[#94A3B8] hover:bg-[#172033] hover:text-[#F1F5F9]"
                  >
                    Clear
                  </button>
                  <button
                    onClick={() => handleRequestPreview()}
                    className="flex-1 rounded-lg bg-[#7C3AED] py-2.5 text-sm font-semibold text-white hover:bg-[#6D28D9]"
                  >
                    Preview Order (OrderGuard)
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* OrderGuard Confirmation Modal */}
      {preview && (
        <OrderGuardModal
          preview={preview}
          submitting={placingOrder}
          onConfirm={handleConfirmOrder}
          onClose={() => setPreview(null)}
        />
      )}

      <ToastStack toasts={toasts} />
    </div>
  );
}

function ToastStack({ toasts }: { toasts: Toast[] }) {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-4 right-4 z-[60] flex max-w-sm flex-col gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`rounded-lg border px-3.5 py-2.5 text-xs shadow-xl ${
            t.tone === 'success'
              ? 'border-[#10B981]/40 bg-[#0B1F19] text-[#6EE7B7]'
              : t.tone === 'error'
                ? 'border-[#EF4444]/40 bg-[#200E13] text-[#FCA5A5]'
                : 'border-[rgba(148,163,184,0.2)] bg-[#172033] text-[#E2E8F0]'
          }`}
        >
          {t.message}
        </div>
      ))}
    </div>
  );
}
