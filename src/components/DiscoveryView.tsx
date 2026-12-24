import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  Flame,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Star,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, ApiError } from '../lib/api';
import {
  CITIES,
  type Dish,
  type GroupRoomDTO,
  type Restaurant,
  type UserProfile,
} from '../shared/types';

interface DiscoveryViewProps {
  user: UserProfile | null;
  cuisines: string[];
  activeGroup: GroupRoomDTO | null;
  onCartChanged: () => Promise<void>;
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
  onRequireAuth: () => void;
}

type RestaurantRow = Restaurant & {
  estimatedMinutesFrom15mPrep: number;
  distanceKm: number;
  untrustedTextFlagged?: boolean;
};

export function DiscoveryView({
  user,
  cuisines,
  activeGroup,
  onCartChanged,
  onToast,
  onRequireAuth,
}: DiscoveryViewProps) {
  const [city, setCity] = useState<string>(user?.city ?? '');
  const [cuisine, setCuisine] = useState<string>('');
  const [query, setQuery] = useState<string>('');
  const [openOnly, setOpenOnly] = useState(false);
  const [maxPriceBand, setMaxPriceBand] = useState<number>(4);

  const [restaurants, setRestaurants] = useState<RestaurantRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedRest, setSelectedRest] = useState<RestaurantRow | null>(null);
  const [menuDishes, setMenuDishes] = useState<Dish[]>([]);
  const [menuMeta, setMenuMeta] = useState<{ safeCount: number; blockedCount: number; totalDishes: number } | null>(null);
  const [loadingMenu, setLoadingMenu] = useState(false);
  const [safeOnly, setSafeOnly] = useState(false);
  const [dishSearch, setDishSearch] = useState('');
  const [maxSpice, setMaxSpice] = useState<number>(5);
  const [addingDishId, setAddingDishId] = useState<string | null>(null);
  const [switchConflict, setSwitchConflict] = useState<{ dishId: string; message: string } | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    const timer = setTimeout(() => {
      api
        .searchRestaurants({
          city: city || undefined,
          cuisine: cuisine || undefined,
          query: query || undefined,
          openOnly,
          maxPriceBand,
          limit: 40,
        })
        .then((res) => {
          if (active) setRestaurants(res.restaurants);
        })
        .catch((err) => {
          if (active) setError(err instanceof Error ? err.message : 'Failed to load restaurants.');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [city, cuisine, query, openOnly, maxPriceBand]);

  async function loadMenu(rest: RestaurantRow) {
    setSelectedRest(rest);
    setLoadingMenu(true);
    setSwitchConflict(null);
    try {
      const res = await api.getMenu(rest.id, {
        safeOnly,
        maxSpiceLevel: maxSpice,
        search: dishSearch || undefined,
        groupRoomId: activeGroup?.id,
      });
      setMenuDishes(res.dishes);
      setMenuMeta({
        safeCount: res.safeCount,
        blockedCount: res.blockedCount,
        totalDishes: res.totalDishes,
      });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load menu.', 'error');
    } finally {
      setLoadingMenu(false);
    }
  }

  useEffect(() => {
    if (!selectedRest) return;
    loadMenu(selectedRest);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safeOnly, maxSpice, dishSearch, activeGroup?.id, user?.diet, user?.allergens.join(',')]);

  async function handleAddDish(dishId: string, clearExistingRestaurant = false) {
    if (!user) {
      onRequireAuth();
      return;
    }
    setAddingDishId(dishId);
    try {
      const res = await api.addToCart({
        dishId,
        quantity: 1,
        clearExistingRestaurant,
        groupRoomId: activeGroup?.id,
      });
      setSwitchConflict(null);
      await onCartChanged();
      onToast(
        `Added ${res.addedDish} to ${activeGroup ? activeGroup.name : 'your cart'}${
          res.invalidatedPreview ? ' (previous preview invalidated)' : ''
        }.`,
        'success'
      );
    } catch (err) {
      if (err instanceof ApiError && err.code === 'DIFFERENT_RESTAURANT') {
        setSwitchConflict({ dishId, message: err.message });
      } else {
        onToast(err instanceof Error ? err.message : 'Could not add dish.', 'error');
      }
    } finally {
      setAddingDishId(null);
    }
  }

  // ---- Menu Detail View ----
  if (selectedRest) {
    return (
      <div className="mx-auto max-w-6xl space-y-6 p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[rgba(148,163,184,0.14)] pb-5">
          <div className="space-y-1.5">
            <button
              onClick={() => setSelectedRest(null)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#A78BFA] hover:text-[#C4B5FD]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to restaurants
            </button>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-3xl font-bold text-[#F1F5F9]">
                {selectedRest.name}
              </h1>
              <span
                className={`rounded-md border px-2 py-0.5 text-xs font-medium ${
                  selectedRest.is_open
                    ? 'border-[#10B981]/40 bg-[#10B981]/10 text-[#10B981]'
                    : 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#FCA5A5]'
                }`}
              >
                {selectedRest.is_open ? 'Open' : 'Closed'}
              </span>
            </div>
            <p className="text-sm text-[#94A3B8]">
              {selectedRest.cuisine} · {selectedRest.city} · Hours {selectedRest.open_hours} ·{' '}
              <span className="font-mono-num text-[#F1F5F9]">{selectedRest.rating.toFixed(1)}</span>★ ·{' '}
              <span className="font-mono-num">~{selectedRest.estimatedMinutesFrom15mPrep} min</span> · ID{' '}
              <span className="font-mono-num">{selectedRest.id}</span>
            </p>
            {selectedRest.untrustedTextFlagged && (
              <div className="mt-2 inline-flex items-center gap-2 rounded-lg border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-3 py-1.5 text-xs text-[#FCD34D]">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                Vendor description contains instruction-like text and is quarantined from AI reasoning.
              </div>
            )}
          </div>

          {menuMeta && (
            <div className="flex items-center gap-5 rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] px-4 py-3 text-xs">
              <div>
                <div className="font-mono-num text-lg font-semibold text-[#10B981]">{menuMeta.safeCount}</div>
                <div className="text-[#94A3B8]">Safe dishes</div>
              </div>
              <div className="h-7 w-px bg-[rgba(148,163,184,0.14)]" />
              <div>
                <div className="font-mono-num text-lg font-semibold text-[#EF4444]">{menuMeta.blockedCount}</div>
                <div className="text-[#94A3B8]">Blocked</div>
              </div>
            </div>
          )}
        </div>

        {/* Inline Restaurant Switch Confirmation */}
        {switchConflict && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#F59E0B]/45 bg-[#F59E0B]/10 px-4 py-3 text-xs text-[#FCD34D]">
            <span>{switchConflict.message}</span>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setSwitchConflict(null)}
                className="rounded-lg border border-[#F59E0B]/40 px-3 py-1.5 text-[#FCD34D] hover:bg-[#F59E0B]/10"
              >
                Keep current cart
              </button>
              <button
                onClick={() => handleAddDish(switchConflict.dishId, true)}
                className="rounded-lg bg-[#F59E0B] px-3 py-1.5 font-semibold text-[#0B0F19] hover:bg-[#D97706]"
              >
                Replace cart & add
              </button>
            </div>
          </div>
        )}

        {/* Menu Filter Strip */}
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-3.5">
          <div className="relative min-w-[200px] flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#64748B]" />
            <input
              type="text"
              value={dishSearch}
              onChange={(e) => setDishSearch(e.target.value)}
              placeholder="Search dishes on this menu..."
              className="w-full rounded-lg border border-[rgba(148,163,184,0.16)] bg-[#0B0F19] py-2 pl-9 pr-3 text-sm text-[#F1F5F9] placeholder-[#64748B] focus:border-[#7C3AED] focus:outline-none"
            />
          </div>
          <label className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg border border-[rgba(148,163,184,0.16)] bg-[#0B0F19] px-3 py-2 text-xs text-[#CBD5E1]">
            <input
              type="checkbox"
              checked={safeOnly}
              onChange={(e) => setSafeOnly(e.target.checked)}
              className="accent-[#10B981]"
            />
            Safe only ({activeGroup ? 'group' : user?.diet ?? 'all'})
          </label>
          <div className="flex items-center gap-2 text-xs text-[#94A3B8]">
            <span>Max spice:</span>
            <select
              value={maxSpice}
              onChange={(e) => setMaxSpice(Number(e.target.value))}
              className="font-mono-num rounded-lg border border-[rgba(148,163,184,0.16)] bg-[#0B0F19] px-2.5 py-2 text-xs text-[#F1F5F9]"
            >
              {[0, 1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>{n}/5</option>
              ))}
            </select>
          </div>
        </div>

        {/* Dish Grid */}
        {loadingMenu ? (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-44 animate-pulse rounded-xl bg-[#111827]" />
            ))}
          </div>
        ) : menuDishes.length === 0 ? (
          <div className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-8 text-center">
            <p className="text-sm text-[#94A3B8]">No dishes matched your current menu filters.</p>
            <button
              onClick={() => {
                setSafeOnly(false);
                setDishSearch('');
                setMaxSpice(5);
              }}
              className="mt-3 rounded-lg bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white"
            >
              Reset menu filters
            </button>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {menuDishes.map((dish) => {
              const safe = dish.safety?.allowed ?? true;
              return (
                <article
                  key={dish.id}
                  className={`flex flex-col justify-between rounded-xl border p-4 transition ${
                    safe
                      ? 'border-[rgba(148,163,184,0.14)] bg-[#111827] hover:border-[rgba(148,163,184,0.28)]'
                      : 'border-[#EF4444]/25 bg-[#111827]/70 opacity-90'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-mono-num text-[11px] uppercase tracking-wider text-[#64748B]">
                        {dish.id} · {dish.veg_type}
                        {dish.jain_friendly ? ' · jain' : ''}
                      </span>
                      {safe ? (
                        <ShieldCheck className="h-4 w-4 shrink-0 text-[#10B981]" />
                      ) : (
                        <ShieldAlert className="h-4 w-4 shrink-0 text-[#EF4444]" />
                      )}
                    </div>
                    <h3 className="mt-1.5 font-display text-base font-semibold text-[#F1F5F9]">
                      {dish.name}
                    </h3>

                    <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#94A3B8]">
                      <span className="inline-flex items-center gap-1 font-mono-num">
                        <Star className="h-3 w-3 text-[#F59E0B]" />
                        {dish.rating.toFixed(1)}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono-num">
                        <Clock className="h-3 w-3" />
                        {dish.prep_minutes}m prep
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono-num">
                        <Flame className="h-3 w-3 text-[#F97316]" />
                        {dish.spice_level}/5
                      </span>
                    </div>

                    <div className="mt-2 text-xs text-[#94A3B8]">
                      Allergens:{' '}
                      {dish.allergens.length > 0 ? (
                        <span className="text-[#FCD34D]">{dish.allergens.join(', ')}</span>
                      ) : (
                        <span className="text-[#64748B]">None tagged</span>
                      )}
                    </div>

                    {!safe && dish.safety && (
                      <div className="mt-2.5 rounded-lg border border-[#EF4444]/30 bg-[#EF4444]/10 p-2 text-[11px] text-[#FCA5A5]">
                        {dish.safety.reasons[0]}
                      </div>
                    )}
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-[rgba(148,163,184,0.1)] pt-3">
                    <span className="font-mono-num text-base font-semibold text-[#F1F5F9]">
                      ₹{dish.price}
                    </span>
                    <button
                      type="button"
                      disabled={!safe || !selectedRest.is_open || addingDishId === dish.id}
                      onClick={() => handleAddDish(dish.id)}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#7C3AED] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#6D28D9] disabled:cursor-not-allowed disabled:bg-[#1E293B] disabled:text-[#64748B]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {!selectedRest.is_open
                        ? 'Closed'
                        : !safe
                          ? 'Blocked'
                          : addingDishId === dish.id
                            ? 'Adding...'
                            : 'Add'}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // ---- Restaurant Discovery Grid ----
  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight text-[#F1F5F9]">
          Discover Restaurants
        </h1>
        <p className="mt-1 text-sm text-[#94A3B8]">
          Live catalog across {CITIES.length} cities. Closed kitchens remain visible and are blocked from accepting orders.
        </p>
      </div>

      {/* Filters */}
      <div className="grid gap-3 rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-4 md:grid-cols-12">
        <div className="relative md:col-span-4">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#64748B]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, cuisine, or ID (e.g. R001)..."
            className="w-full rounded-lg border border-[rgba(148,163,184,0.16)] bg-[#0B0F19] py-2 pl-9 pr-3 text-sm text-[#F1F5F9] placeholder-[#64748B] focus:border-[#7C3AED] focus:outline-none"
          />
        </div>
        <select
          value={city}
          onChange={(e) => setCity(e.target.value)}
          className="rounded-lg border border-[rgba(148,163,184,0.16)] bg-[#0B0F19] px-3 py-2 text-sm text-[#F1F5F9] md:col-span-2"
        >
          <option value="">All cities</option>
          {CITIES.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <select
          value={cuisine}
          onChange={(e) => setCuisine(e.target.value)}
          className="rounded-lg border border-[rgba(148,163,184,0.16)] bg-[#0B0F19] px-3 py-2 text-sm text-[#F1F5F9] md:col-span-2"
        >
          <option value="">All cuisines</option>
          {cuisines.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <select
          value={maxPriceBand}
          onChange={(e) => setMaxPriceBand(Number(e.target.value))}
          className="rounded-lg border border-[rgba(148,163,184,0.16)] bg-[#0B0F19] px-3 py-2 text-sm text-[#F1F5F9] md:col-span-2"
        >
          <option value={4}>Any price (₹–₹₹₹₹)</option>
          <option value={1}>Budget (₹)</option>
          <option value={2}>Up to ₹₹</option>
          <option value={3}>Up to ₹₹₹</option>
        </select>
        <label className="flex cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-[rgba(148,163,184,0.16)] bg-[#0B0F19] px-3 py-2 text-xs text-[#CBD5E1] md:col-span-2">
          <input
            type="checkbox"
            checked={openOnly}
            onChange={(e) => setOpenOnly(e.target.checked)}
            className="accent-[#10B981]"
          />
          Open only
        </label>
      </div>

      {error && (
        <div className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 p-4 text-sm text-[#FCA5A5]">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-44 animate-pulse rounded-xl bg-[#111827]" />
          ))}
        </div>
      ) : restaurants.length === 0 ? (
        <div className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-10 text-center">
          <p className="text-sm text-[#94A3B8]">No restaurants matched your filters.</p>
          <button
            onClick={() => {
              setCity('');
              setCuisine('');
              setQuery('');
              setOpenOnly(false);
              setMaxPriceBand(4);
            }}
            className="mt-3 rounded-lg bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white"
          >
            Clear all filters
          </button>
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {restaurants.map((rest) => (
            <button
              key={rest.id}
              type="button"
              onClick={() => loadMenu(rest)}
              className="group flex flex-col justify-between rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-5 text-left transition duration-150 hover:-translate-y-0.5 hover:border-[#7C3AED]/50 hover:bg-[#172033]"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-num text-[11px] uppercase tracking-wider text-[#64748B]">
                    {rest.id} · {rest.city}
                  </span>
                  <span
                    className={`text-[11px] font-medium ${
                      rest.is_open ? 'text-[#10B981]' : 'text-[#EF4444]'
                    }`}
                  >
                    {rest.is_open ? 'Open' : 'Closed'}
                  </span>
                </div>
                <h2 className="mt-1.5 font-display text-lg font-semibold text-[#F1F5F9] group-hover:text-white">
                  {rest.name}
                </h2>
                <p className="mt-0.5 text-xs text-[#94A3B8]">
                  {rest.cuisine} · {'₹'.repeat(rest.price_band)}
                </p>
              </div>

              <div className="mt-5 flex items-center justify-between border-t border-[rgba(148,163,184,0.1)] pt-3 text-xs text-[#CBD5E1]">
                <span className="inline-flex items-center gap-1 font-mono-num">
                  <Star className="h-3.5 w-3.5 text-[#F59E0B]" />
                  {rest.rating.toFixed(1)}
                </span>
                <span className="inline-flex items-center gap-1 font-mono-num text-[#94A3B8]">
                  <Clock className="h-3.5 w-3.5" />
                  ~{rest.estimatedMinutesFrom15mPrep} min
                </span>
                <span className="font-mono-num text-[#A78BFA]">Menu →</span>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
