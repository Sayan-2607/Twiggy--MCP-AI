import {
  AlertTriangle,
  BrainCircuit,
  Calculator,
  CheckCircle2,
  Clock,
  Fingerprint,
  HelpCircle,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
  Target,
  Users,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import {
  CITIES,
  type BudgetComboDTO,
  type DietType,
  type FirewallAuditDTO,
  type FoodDnaDTO,
  type GroupRoomDTO,
  type IngredientDetectiveDTO,
  type OrderPreviewDTO,
  type UserProfile,
  type WhatIfResultDTO,
} from '../shared/types';

type LabTab = 'dna' | 'budget' | 'whatif' | 'detective';

const ALLERGEN_OPTIONS = ['peanut', 'tree_nut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish'];

interface DishSearchResult {
  id: string;
  name: string;
  restaurantId: string;
  restaurantName: string;
  city: string;
  vegType: 'veg' | 'egg' | 'nonveg';
  jainFriendly: boolean;
  allergens: string[];
  price: number;
}

interface IntelligenceHubViewProps {
  user: UserProfile;
  activeGroup: GroupRoomDTO | null;
  cuisines: string[];
  onCartChanged: () => Promise<void>;
  onOpenPreview: (preview: OrderPreviewDTO) => void;
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export function IntelligenceHubView({
  user,
  activeGroup,
  cuisines,
  onCartChanged,
  onOpenPreview,
  onToast,
}: IntelligenceHubViewProps) {
  const [tab, setTab] = useState<LabTab>('dna');

  // Food DNA state
  const [dna, setDna] = useState<FoodDnaDTO | null>(null);
  const [loadingDna, setLoadingDna] = useState(false);
  const [reorderingId, setReorderingId] = useState<string | null>(null);

  // Budget Optimizer state
  const [budgetAmount, setBudgetAmount] = useState<number>(user.budget ?? 400);
  const [budgetCity, setBudgetCity] = useState<string>(user.city);
  const [budgetCuisine, setBudgetCuisine] = useState<string>('');
  const [useGroupForBudget, setUseGroupForBudget] = useState<boolean>(Boolean(activeGroup));
  const [combos, setCombos] = useState<BudgetComboDTO[]>([]);
  const [loadingCombos, setLoadingCombos] = useState(false);
  const [combosRan, setCombosRan] = useState(false);
  const [loadingComboId, setLoadingComboId] = useState<string | null>(null);

  // What-If Simulator state
  const [simBudget, setSimBudget] = useState<number>(user.budget ?? 400);
  const [simDiet, setSimDiet] = useState<DietType>(user.diet);
  const [simAllergens, setSimAllergens] = useState<string[]>(user.allergens);
  const [simCity, setSimCity] = useState<string>(user.city);
  const [whatIfResult, setWhatIfResult] = useState<WhatIfResultDTO | null>(null);
  const [loadingWhatIf, setLoadingWhatIf] = useState(false);

  // Ingredient Detective & Firewall state
  const [dishQuery, setDishQuery] = useState('paneer');
  const [dishResults, setDishResults] = useState<DishSearchResult[]>([]);
  const [loadingDishes, setLoadingDishes] = useState(false);
  const [selectedDish, setSelectedDish] = useState<DishSearchResult | null>(null);
  const [detectiveQuestion, setDetectiveQuestion] = useState(
    'Does this contain garlic, onion, or peanuts?'
  );
  const [detectiveResult, setDetectiveResult] = useState<IngredientDetectiveDTO | null>(null);
  const [loadingDetective, setLoadingDetective] = useState(false);
  const [firewall, setFirewall] = useState<FirewallAuditDTO | null>(null);
  const [loadingFirewall, setLoadingFirewall] = useState(false);

  useEffect(() => {
    setUseGroupForBudget(Boolean(activeGroup));
  }, [activeGroup]);

  useEffect(() => {
    if (tab === 'dna') {
      loadDna();
    } else if (tab === 'budget' && !combosRan) {
      runBudgetOptimizer();
    } else if (tab === 'whatif' && !whatIfResult) {
      runWhatIf();
    } else if (tab === 'detective') {
      if (dishResults.length === 0) runDishSearch('paneer');
      if (!firewall) loadFirewall();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  async function loadDna() {
    setLoadingDna(true);
    try {
      const data = await api.getFoodDna();
      setDna(data);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load Food DNA.', 'error');
    } finally {
      setLoadingDna(false);
    }
  }

  async function loadFirewall() {
    setLoadingFirewall(true);
    try {
      const data = await api.getFirewallAudit();
      setFirewall(data);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load firewall audit.', 'error');
    } finally {
      setLoadingFirewall(false);
    }
  }

  async function runBudgetOptimizer(overrideBudget?: number) {
    const target = overrideBudget ?? budgetAmount;
    setLoadingCombos(true);
    try {
      const data = await api.optimizeBudget({
        budget: target,
        city: budgetCity || undefined,
        cuisine: budgetCuisine || undefined,
        groupRoomId: useGroupForBudget && activeGroup ? activeGroup.id : undefined,
      });
      setCombos(data);
      setCombosRan(true);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not optimize meals.', 'error');
    } finally {
      setLoadingCombos(false);
    }
  }

  async function loadComboAndPreview(combo: BudgetComboDTO) {
    const key = `${combo.restaurantId}_${combo.dishes.map((d) => d.dishId).join('-')}`;
    setLoadingComboId(key);
    try {
      const groupRoomId = useGroupForBudget && activeGroup ? activeGroup.id : undefined;
      for (let i = 0; i < combo.dishes.length; i++) {
        await api.addToCart({
          dishId: combo.dishes[i].dishId,
          quantity: 1,
          clearExistingRestaurant: i === 0,
          groupRoomId,
        });
      }
      await onCartChanged();
      const preview = await api.previewOrder(groupRoomId);
      onOpenPreview(preview);
      onToast(`Loaded ${combo.dishes.length}-item combo from ${combo.restaurantName}. Review to confirm.`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not load combo into cart.', 'error');
    } finally {
      setLoadingComboId(null);
    }
  }

  async function handleReorderPreview(candidate: FoodDnaDTO['reorderCandidates'][number]) {
    setReorderingId(candidate.orderId);
    try {
      for (let i = 0; i < candidate.items.length; i++) {
        const item = candidate.items[i];
        await api.addToCart({
          dishId: item.dishId,
          quantity: item.quantity,
          clearExistingRestaurant: i === 0,
        });
      }
      await onCartChanged();
      const preview = await api.previewOrder();
      onOpenPreview(preview);
      onToast(`Loaded past order from ${candidate.restaurantName}. Review to confirm.`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not prepare reorder preview.', 'error');
    } finally {
      setReorderingId(null);
    }
  }

  async function runWhatIf(overrides?: {
    simulatedBudget?: number;
    simulatedDiet?: DietType;
    simulatedAllergens?: string[];
    city?: string;
  }) {
    const b = overrides?.simulatedBudget ?? simBudget;
    const d = overrides?.simulatedDiet ?? simDiet;
    const a = overrides?.simulatedAllergens ?? simAllergens;
    const c = overrides?.city ?? simCity;
    setLoadingWhatIf(true);
    try {
      const data = await api.simulateWhatIf({
        simulatedBudget: b,
        simulatedDiet: d,
        simulatedAllergens: a,
        city: c,
      });
      setWhatIfResult(data);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Simulation failed.', 'error');
    } finally {
      setLoadingWhatIf(false);
    }
  }

  async function runDishSearch(q: string) {
    setLoadingDishes(true);
    try {
      const matches = await api.searchDishes(q, 14);
      setDishResults(matches);
      if (matches.length > 0 && !selectedDish) {
        setSelectedDish(matches[0]);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Dish search failed.', 'error');
    } finally {
      setLoadingDishes(false);
    }
  }

  async function handleInspectDish(dish: DishSearchResult, questionOverride?: string) {
    setSelectedDish(dish);
    const q = questionOverride ?? detectiveQuestion;
    if (questionOverride !== undefined) setDetectiveQuestion(questionOverride);
    setLoadingDetective(true);
    try {
      const res = await api.inspectIngredients(dish.id, q);
      setDetectiveResult(res);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Ingredient inspection failed.', 'error');
    } finally {
      setLoadingDetective(false);
    }
  }

  function handleDishSearchSubmit(e: FormEvent) {
    e.preventDefault();
    runDishSearch(dishQuery);
  }

  function toggleSimAllergen(a: string) {
    setSimAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]
    );
  }

  const tabs: Array<{ id: LabTab; label: string; icon: typeof Fingerprint }> = [
    { id: 'dna', label: 'Food DNA & Reorder', icon: Fingerprint },
    { id: 'budget', label: 'Budget Optimizer', icon: Calculator },
    { id: 'whatif', label: 'What-If Simulator', icon: SlidersHorizontal },
    { id: 'detective', label: 'Ingredient Detective & Firewall', icon: ShieldCheck },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#A78BFA]">
            <BrainCircuit className="h-3.5 w-3.5" />
            Twiggy Genie Intelligence Lab
          </div>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-[#F1F5F9]">
            Explainable Food Intelligence & Trust
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-[#94A3B8]">
            Deterministic taste analytics, exact INR combo optimization, non-destructive What-If simulations, honest ingredient verification, and prompt-injection firewall audits.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            if (tab === 'dna') loadDna();
            else if (tab === 'budget') runBudgetOptimizer();
            else if (tab === 'whatif') runWhatIf();
            else {
              runDishSearch(dishQuery);
              loadFirewall();
            }
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(148,163,184,0.2)] bg-[#111827] px-3.5 py-2 text-xs font-medium text-[#CBD5E1] transition hover:border-[#7C3AED] hover:text-[#F1F5F9]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh view
        </button>
      </div>

      {/* Section tabs */}
      <div className="flex flex-wrap gap-1 border-b border-[rgba(148,163,184,0.14)] pb-px">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 whitespace-nowrap border-b-2 px-4 py-2.5 text-xs font-semibold transition ${
                active
                  ? 'border-[#7C3AED] text-[#F1F5F9]'
                  : 'border-transparent text-[#94A3B8] hover:text-[#E2E8F0]'
              }`}
            >
              <Icon className={`h-3.5 w-3.5 ${active ? 'text-[#A78BFA]' : ''}`} />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* 1. FOOD DNA & REORDER */}
      {tab === 'dna' && (
        <div className="space-y-6">
          {loadingDna || !dna ? (
            <div className="grid gap-4 md:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-24 animate-pulse rounded-xl bg-[#111827]" />
              ))}
            </div>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-4">
                  <div className="text-[11px] uppercase tracking-wider text-[#64748B]">Orders analyzed</div>
                  <div className="mt-1.5 font-mono-num text-2xl font-bold text-[#F1F5F9]">
                    {dna.totalOrders}
                  </div>
                  <div className="mt-1 text-xs text-[#94A3B8]">
                    Real placed orders only
                  </div>
                </div>
                <div className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-4">
                  <div className="text-[11px] uppercase tracking-wider text-[#64748B]">Avg order total</div>
                  <div className="mt-1.5 font-mono-num text-2xl font-bold text-[#F1F5F9]">
                    {dna.avgOrderTotal !== null ? `₹${dna.avgOrderTotal}` : '—'}
                  </div>
                  <div className="mt-1 text-xs text-[#94A3B8]">
                    {dna.preferredPriceBand ? `Price band ${dna.preferredPriceBand}` : 'Place an order to learn'}
                  </div>
                </div>
                <div className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-4">
                  <div className="text-[11px] uppercase tracking-wider text-[#64748B]">Avg spice level</div>
                  <div className="mt-1.5 font-mono-num text-2xl font-bold text-[#F1F5F9]">
                    {dna.avgSpiceLevel !== null ? `${dna.avgSpiceLevel}/5` : '—'}
                  </div>
                  <div className="mt-1 text-xs text-[#94A3B8]">
                    Learned from ordered items
                  </div>
                </div>
                <div className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-4">
                  <div className="text-[11px] uppercase tracking-wider text-[#64748B]">Avg prep speed</div>
                  <div className="mt-1.5 font-mono-num text-2xl font-bold text-[#F1F5F9]">
                    {dna.avgPrepMinutes !== null ? `${dna.avgPrepMinutes}m` : '—'}
                  </div>
                  <div className="mt-1 text-xs uppercase text-[#10B981]">
                    {dna.diet} {dna.allergens.length > 0 ? `· blocks ${dna.allergens.length}` : ''}
                  </div>
                </div>
              </div>

              <section className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
                    Taste Intelligence Summary
                  </h2>
                  {dna.topCuisines.length > 0 && (
                    <div className="flex flex-wrap gap-2 text-xs">
                      {dna.topCuisines.map((c) => (
                        <span
                          key={c.cuisine}
                          className="rounded-md border border-[#7C3AED]/35 bg-[#7C3AED]/10 px-2 py-0.5 font-mono-num text-[#C4B5FD]"
                        >
                          {c.cuisine} ({c.count})
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <p className="mt-2 text-sm leading-relaxed text-[#CBD5E1]">{dna.tasteSummary}</p>
              </section>

              <div className="grid gap-6 lg:grid-cols-2">
                {/* Autonomous Reorder Assistant */}
                <section className="space-y-3 rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-5">
                  <div>
                    <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
                      Autonomous Reorder Assistant
                    </h2>
                    <p className="mt-0.5 text-xs text-[#94A3B8]">
                      Re-verifies restaurant status and AllergyShield safety. Loads into cart and opens OrderGuard preview — never auto-places orders.
                    </p>
                  </div>
                  {dna.reorderCandidates.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-[rgba(148,163,184,0.2)] bg-[#0B0F19] p-4 text-xs text-[#64748B]">
                      No past orders yet. Load a Budget Optimizer combo or order via Genie AI to unlock one-click safe reorders.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {dna.reorderCandidates.map((cand) => (
                        <div
                          key={cand.orderId}
                          className="flex flex-col justify-between gap-3 rounded-lg border border-[rgba(148,163,184,0.14)] bg-[#0B0F19] p-3.5 sm:flex-row sm:items-center"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-display text-sm font-semibold text-[#F1F5F9]">
                                {cand.restaurantName}
                              </span>
                              <span className="font-mono-num text-xs text-[#94A3B8]">
                                ₹{cand.grandTotal}
                              </span>
                              {!cand.stillOpen && (
                                <span className="text-[11px] font-medium text-[#FCA5A5]">Closed now</span>
                              )}
                            </div>
                            <div className="mt-1 truncate text-xs text-[#94A3B8]">
                              {cand.items.map((i) => `${i.quantity}× ${i.dishName}`).join(', ')}
                            </div>
                            <div
                              className={`mt-1 text-[11px] ${
                                cand.allSafe && cand.stillOpen ? 'text-[#10B981]' : 'text-[#F59E0B]'
                              }`}
                            >
                              {cand.safetyNote}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={!cand.stillOpen || !cand.allSafe || reorderingId === cand.orderId}
                            onClick={() => handleReorderPreview(cand)}
                            className="shrink-0 whitespace-nowrap rounded-lg bg-[#7C3AED] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#6D28D9] disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            {reorderingId === cand.orderId ? 'Loading...' : 'Load & Preview'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Food Quest */}
                <section className="space-y-3 rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-5">
                  <div className="flex items-center gap-2">
                    <Target className="h-4 w-4 text-[#A78BFA]" />
                    <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
                      Food Quest Progress
                    </h2>
                  </div>
                  <p className="text-xs text-[#94A3B8]">
                    Milestones computed directly from your verified order history.
                  </p>
                  <div className="space-y-3">
                    {dna.questProgress.map((q) => {
                      const pct = Math.min(100, Math.round((q.current / Math.max(1, q.target)) * 100));
                      return (
                        <div
                          key={q.id}
                          className="rounded-lg border border-[rgba(148,163,184,0.12)] bg-[#0B0F19] p-3"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-[#F1F5F9]">{q.title}</span>
                            <span
                              className={`font-mono-num ${
                                q.completed ? 'text-[#10B981]' : 'text-[#A78BFA]'
                              }`}
                            >
                              {q.current}/{q.target} {q.completed ? '· Done' : ''}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-[#94A3B8]">{q.description}</p>
                          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#1E293B]">
                            <div
                              className={`h-full transition-all ${
                                q.completed ? 'bg-[#10B981]' : 'bg-[#7C3AED]'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              </div>
            </>
          )}
        </div>
      )}

      {/* 2. BUDGET OPTIMIZER */}
      {tab === 'budget' && (
        <div className="space-y-5">
          <section className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-5">
            <div className="grid gap-4 md:grid-cols-12 md:items-end">
              <div className="md:col-span-3">
                <label className="mb-1 block text-xs text-[#94A3B8]">
                  Total budget including GST & delivery (₹)
                </label>
                <input
                  type="number"
                  min={50}
                  max={15000}
                  value={budgetAmount}
                  onChange={(e) => setBudgetAmount(Math.max(50, Number(e.target.value) || 50))}
                  className="font-mono-num w-full rounded-lg border border-[rgba(148,163,184,0.2)] bg-[#0B0F19] px-3 py-2 text-sm text-[#F1F5F9]"
                />
              </div>
              <div className="md:col-span-3">
                <label className="mb-1 block text-xs text-[#94A3B8]">City</label>
                <select
                  value={budgetCity}
                  onChange={(e) => setBudgetCity(e.target.value)}
                  className="w-full rounded-lg border border-[rgba(148,163,184,0.2)] bg-[#0B0F19] px-3 py-2 text-sm text-[#F1F5F9]"
                >
                  {CITIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-3">
                <label className="mb-1 block text-xs text-[#94A3B8]">Cuisine (optional)</label>
                <select
                  value={budgetCuisine}
                  onChange={(e) => setBudgetCuisine(e.target.value)}
                  className="w-full rounded-lg border border-[rgba(148,163,184,0.2)] bg-[#0B0F19] px-3 py-2 text-sm text-[#F1F5F9]"
                >
                  <option value="">Any cuisine</option>
                  {cuisines.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-3">
                <button
                  type="button"
                  disabled={loadingCombos}
                  onClick={() => runBudgetOptimizer()}
                  className="w-full rounded-lg bg-[#7C3AED] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#6D28D9] disabled:opacity-50"
                >
                  {loadingCombos ? 'Optimizing...' : 'Optimize Meals'}
                </button>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-[#64748B]">Quick budgets:</span>
                {[250, 400, 600, 1000].map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => {
                      setBudgetAmount(val);
                      runBudgetOptimizer(val);
                    }}
                    className={`rounded-md border px-2.5 py-1 font-mono-num transition ${
                      budgetAmount === val
                        ? 'border-[#7C3AED] bg-[#7C3AED]/15 text-[#C4B5FD]'
                        : 'border-[rgba(148,163,184,0.18)] bg-[#0B0F19] text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    ₹{val}
                  </button>
                ))}
              </div>
              {activeGroup && (
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#C4B5FD]">
                  <input
                    type="checkbox"
                    checked={useGroupForBudget}
                    onChange={(e) => setUseGroupForBudget(e.target.checked)}
                    className="accent-[#7C3AED]"
                  />
                  <Users className="h-3.5 w-3.5" />
                  Apply group safety ({activeGroup.name})
                </label>
              )}
            </div>
            <p className="mt-2 text-[11px] text-[#64748B]">
              Uses exact server checkout pricing: 5% GST, ₹39 delivery (FREE at ₹500+ subtotal), and ₹15 packaging. Single-restaurant combos only.
            </p>
          </section>

          {loadingCombos ? (
            <div className="grid gap-4 md:grid-cols-2">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-44 animate-pulse rounded-xl bg-[#111827]" />
              ))}
            </div>
          ) : combos.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[rgba(148,163,184,0.2)] bg-[#111827] p-8 text-center text-sm text-[#94A3B8]">
              No safe single-restaurant meal combination fits ₹{budgetAmount} in {budgetCity} with your current safety filters. Try raising the budget in What-If Simulator.
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {combos.map((combo) => {
                const key = `${combo.restaurantId}_${combo.dishes.map((d) => d.dishId).join('-')}`;
                return (
                  <div
                    key={key}
                    className="flex flex-col justify-between rounded-xl border border-[rgba(148,163,184,0.16)] bg-[#111827] p-5"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="text-[11px] uppercase tracking-wider text-[#64748B]">
                            {combo.cuisine} · {combo.city}
                          </div>
                          <h3 className="mt-0.5 font-display text-lg font-semibold text-[#F1F5F9]">
                            {combo.restaurantName}
                          </h3>
                        </div>
                        <div className="text-right">
                          <div className="font-mono-num text-xl font-bold text-[#10B981]">
                            ₹{combo.totals.grandTotal}
                          </div>
                          <div className="font-mono-num text-[11px] text-[#94A3B8]">
                            ₹{combo.remainingBudget} under cap
                          </div>
                        </div>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-[#94A3B8]">
                        <span className="inline-flex items-center gap-1 font-mono-num">
                          <Star className="h-3.5 w-3.5 text-[#F59E0B]" />
                          {combo.rating.toFixed(1)}
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono-num">
                          <Clock className="h-3.5 w-3.5" />
                          ~{combo.estimatedMinutes} min
                        </span>
                        <span className="inline-flex items-center gap-1 text-[#FCD34D]">
                          <AlertTriangle className="h-3 w-3" />
                          {combo.riskLabel}
                        </span>
                      </div>

                      <ul className="mt-3 space-y-1.5 border-y border-[rgba(148,163,184,0.1)] py-3 text-xs">
                        {combo.dishes.map((d) => (
                          <li key={d.dishId} className="flex items-center justify-between gap-2">
                            <span className="text-[#E2E8F0]">
                              {d.name}
                              <span className="ml-1.5 text-[10px] uppercase text-[#64748B]">
                                {d.vegType}{d.jainFriendly ? ' · jain' : ''}
                              </span>
                            </span>
                            <span className="font-mono-num text-[#CBD5E1]">₹{d.price}</span>
                          </li>
                        ))}
                      </ul>

                      <div className="mt-2.5 flex flex-wrap justify-between gap-2 font-mono-num text-[11px] text-[#64748B]">
                        <span>Subtotal ₹{combo.totals.subtotal}</span>
                        <span>GST ₹{combo.totals.gstTax}</span>
                        <span>
                          Delivery {combo.totals.deliveryFee === 0 ? 'FREE' : `₹${combo.totals.deliveryFee}`}
                        </span>
                        <span>Pkg ₹{combo.totals.packagingFee}</span>
                      </div>

                      <p className="mt-2.5 text-xs leading-relaxed text-[#CBD5E1]">
                        {combo.explanation}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={loadingComboId !== null}
                      onClick={() => loadComboAndPreview(combo)}
                      className="mt-4 w-full rounded-lg bg-[#7C3AED] py-2 text-xs font-semibold text-white transition hover:bg-[#6D28D9] disabled:opacity-50"
                    >
                      {loadingComboId === key ? 'Loading into cart...' : 'Load Combo & Preview'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 3. WHAT-IF SIMULATOR */}
      {tab === 'whatif' && (
        <div className="space-y-5">
          <section className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
                  What-If Food Simulator
                </h2>
                <p className="text-xs text-[#94A3B8]">
                  Test budget deltas, stricter diets, or allergen changes safely before updating your real profile.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-md border border-[#10B981]/40 bg-[#10B981]/10 px-2.5 py-1 text-[11px] font-semibold text-[#6EE7B7]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Cart not modified
              </span>
            </div>

            <div className="mt-4 grid gap-4 md:grid-cols-3">
              <div>
                <label className="mb-1 flex justify-between text-xs text-[#94A3B8]">
                  <span>Simulated budget</span>
                  <span className="font-mono-num text-[#F1F5F9]">₹{simBudget}</span>
                </label>
                <input
                  type="range"
                  min={150}
                  max={1500}
                  step={25}
                  value={simBudget}
                  onChange={(e) => setSimBudget(Number(e.target.value))}
                  className="w-full accent-[#7C3AED]"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {[-100, 50, 150, 300].map((delta) => (
                    <button
                      key={delta}
                      type="button"
                      onClick={() => {
                        const next = Math.max(150, Math.min(2000, (user.budget ?? 400) + delta));
                        setSimBudget(next);
                        runWhatIf({ simulatedBudget: next });
                      }}
                      className="rounded border border-[rgba(148,163,184,0.18)] bg-[#0B0F19] px-2 py-0.5 font-mono-num text-[11px] text-[#CBD5E1] hover:border-[#7C3AED]"
                    >
                      {delta > 0 ? `+₹${delta}` : `-₹${Math.abs(delta)}`}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs text-[#94A3B8]">Simulated diet override</label>
                <select
                  value={simDiet}
                  onChange={(e) => setSimDiet(e.target.value as DietType)}
                  className="w-full rounded-lg border border-[rgba(148,163,184,0.2)] bg-[#0B0F19] px-3 py-2 text-sm text-[#F1F5F9]"
                >
                  <option value="veg">Vegetarian</option>
                  <option value="jain">Jain (strict flag)</option>
                  <option value="eggetarian">Eggetarian</option>
                  <option value="nonveg">Non-Vegetarian</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs text-[#94A3B8]">City</label>
                <select
                  value={simCity}
                  onChange={(e) => setSimCity(e.target.value)}
                  className="w-full rounded-lg border border-[rgba(148,163,184,0.2)] bg-[#0B0F19] px-3 py-2 text-sm text-[#F1F5F9]"
                >
                  {CITIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-xs text-[#94A3B8]">Allergens:</span>
                {ALLERGEN_OPTIONS.map((a) => {
                  const active = simAllergens.includes(a);
                  return (
                    <button
                      key={a}
                      type="button"
                      onClick={() => toggleSimAllergen(a)}
                      className={`rounded-md border px-2.5 py-1 text-[11px] capitalize transition ${
                        active
                          ? 'border-[#EF4444]/60 bg-[#EF4444]/15 text-[#FCA5A5]'
                          : 'border-[rgba(148,163,184,0.18)] bg-[#0B0F19] text-[#94A3B8]'
                      }`}
                    >
                      {a.replace('_', ' ')}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={loadingWhatIf}
                onClick={() => runWhatIf()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#6D28D9] disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {loadingWhatIf ? 'Simulating...' : 'Run Simulation'}
              </button>
            </div>
          </section>

          {whatIfResult && (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#7C3AED]/35 bg-[#7C3AED]/10 p-4 text-sm text-[#E2E8F0]">
                {whatIfResult.summary}
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-5">
                  <div className="text-[11px] uppercase tracking-wider text-[#64748B]">Baseline profile</div>
                  <div className="mt-1 font-mono-num text-2xl font-bold text-[#F1F5F9]">
                    {whatIfResult.baselineSafeDishCount} safe dishes
                  </div>
                  <div className="mt-1 text-xs text-[#94A3B8]">
                    ₹{whatIfResult.baselineBudget} · {whatIfResult.baselineDiet} ·{' '}
                    {whatIfResult.baselineAllergens.length
                      ? `blocks ${whatIfResult.baselineAllergens.join(', ')}`
                      : 'no blocked allergens'}
                  </div>
                  {whatIfResult.baselineCombo ? (
                    <div className="mt-3 rounded-lg border border-[rgba(148,163,184,0.12)] bg-[#0B0F19] p-3 text-xs">
                      <div className="flex justify-between font-semibold text-[#E2E8F0]">
                        <span>{whatIfResult.baselineCombo.restaurantName}</span>
                        <span className="font-mono-num">₹{whatIfResult.baselineCombo.totals.grandTotal}</span>
                      </div>
                      <div className="mt-1 text-[#94A3B8]">
                        {whatIfResult.baselineCombo.dishes.map((d) => d.name).join(' + ')}
                      </div>
                    </div>
                  ) : (
                    <div className="mt-3 text-xs text-[#64748B]">No complete combo fits baseline cap.</div>
                  )}
                </div>

                <div className="rounded-xl border border-[#7C3AED]/45 bg-[#111827] p-5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] uppercase tracking-wider text-[#A78BFA]">Simulated scenario</span>
                    <span
                      className={`font-mono-num text-xs font-semibold ${
                        whatIfResult.safeDishDelta > 0
                          ? 'text-[#10B981]'
                          : whatIfResult.safeDishDelta < 0
                            ? 'text-[#FCA5A5]'
                            : 'text-[#94A3B8]'
                      }`}
                    >
                      {whatIfResult.safeDishDelta > 0 ? '+' : ''}
                      {whatIfResult.safeDishDelta} dishes
                    </span>
                  </div>
                  <div className="mt-1 font-mono-num text-2xl font-bold text-[#F1F5F9]">
                    {whatIfResult.simulatedSafeDishCount} safe dishes
                  </div>
                  <div className="mt-1 text-xs text-[#94A3B8]">
                    ₹{whatIfResult.simulatedBudget} · {whatIfResult.simulatedDiet} ·{' '}
                    {whatIfResult.simulatedAllergens.length
                      ? `blocks ${whatIfResult.simulatedAllergens.join(', ')}`
                      : 'no blocked allergens'}
                  </div>
                  {whatIfResult.simulatedCombo ? (
                    <div className="mt-3 rounded-lg border border-[#7C3AED]/30 bg-[#0B0F19] p-3 text-xs">
                      <div className="flex justify-between font-semibold text-[#E2E8F0]">
                        <span>{whatIfResult.simulatedCombo.restaurantName}</span>
                        <span className="font-mono-num text-[#10B981]">
                          ₹{whatIfResult.simulatedCombo.totals.grandTotal}
                        </span>
                      </div>
                      <div className="mt-1 text-[#94A3B8]">
                        {whatIfResult.simulatedCombo.dishes.map((d) => d.name).join(' + ')}
                      </div>
                    </div>
                  ) : (
                    <div className="mt-3 text-xs text-[#64748B]">No complete combo fits simulated cap.</div>
                  )}
                </div>
              </div>

              {(whatIfResult.unlockedSampleDishes.length > 0 ||
                whatIfResult.newlyBlockedSampleDishes.length > 0) && (
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-4">
                    <div className="text-xs font-semibold text-[#10B981]">Sample newly unlocked dishes</div>
                    {whatIfResult.unlockedSampleDishes.length === 0 ? (
                      <p className="mt-2 text-xs text-[#64748B]">No additional dishes unlocked.</p>
                    ) : (
                      <ul className="mt-2 space-y-1.5 text-xs text-[#CBD5E1]">
                        {whatIfResult.unlockedSampleDishes.map((d) => (
                          <li key={d.dishId} className="flex justify-between gap-2">
                            <span className="truncate">
                              {d.name} <span className="text-[#64748B]">· {d.restaurantName}</span>
                            </span>
                            <span className="font-mono-num shrink-0">₹{d.price}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-4">
                    <div className="text-xs font-semibold text-[#FCA5A5]">Sample newly blocked dishes</div>
                    {whatIfResult.newlyBlockedSampleDishes.length === 0 ? (
                      <p className="mt-2 text-xs text-[#64748B]">No dishes newly blocked.</p>
                    ) : (
                      <ul className="mt-2 space-y-1.5 text-xs text-[#CBD5E1]">
                        {whatIfResult.newlyBlockedSampleDishes.map((d) => (
                          <li key={d.dishId} className="space-y-0.5">
                            <div className="font-medium text-[#E2E8F0]">
                              {d.name} <span className="font-normal text-[#64748B]">· {d.restaurantName}</span>
                            </div>
                            <div className="text-[11px] text-[#FCA5A5]">{d.reason}</div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 4. INGREDIENT DETECTIVE & PROMPT INJECTION FIREWALL */}
      {tab === 'detective' && (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Dish Search */}
            <section className="space-y-3 rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-5 lg:col-span-5">
              <div>
                <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
                  Ingredient Detective
                </h2>
                <p className="mt-0.5 text-xs text-[#94A3B8]">
                  Inspect any dish without guessing missing ingredient lists.
                </p>
              </div>

              <form onSubmit={handleDishSearchSubmit} className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#64748B]" />
                  <input
                    type="text"
                    value={dishQuery}
                    onChange={(e) => setDishQuery(e.target.value)}
                    placeholder="Search dish or ID (e.g. paneer, D0012)"
                    className="w-full rounded-lg border border-[rgba(148,163,184,0.2)] bg-[#0B0F19] py-2 pl-8 pr-3 text-xs text-[#F1F5F9] placeholder-[#64748B]"
                  />
                </div>
                <button
                  type="submit"
                  className="rounded-lg bg-[#7C3AED] px-3 py-2 text-xs font-semibold text-white hover:bg-[#6D28D9]"
                >
                  Find
                </button>
              </form>

              <div className="max-h-80 space-y-1.5 overflow-y-auto pr-1">
                {loadingDishes ? (
                  <div className="h-24 animate-pulse rounded-lg bg-[#0B0F19]" />
                ) : dishResults.length === 0 ? (
                  <div className="py-6 text-center text-xs text-[#64748B]">No matching dishes.</div>
                ) : (
                  dishResults.map((d) => {
                    const active = selectedDish?.id === d.id;
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => handleInspectDish(d)}
                        className={`w-full rounded-lg border p-2.5 text-left transition ${
                          active
                            ? 'border-[#7C3AED] bg-[#7C3AED]/15'
                            : 'border-[rgba(148,163,184,0.12)] bg-[#0B0F19] hover:border-[rgba(148,163,184,0.3)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="truncate font-semibold text-[#F1F5F9]">{d.name}</span>
                          <span className="font-mono-num shrink-0 text-[#94A3B8]">₹{d.price}</span>
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-[#64748B]">
                          {d.id} · {d.restaurantName} ({d.city}) · {d.vegType}
                          {d.jainFriendly ? ' · jain' : ''}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </section>

            {/* Inspection Result */}
            <section className="space-y-4 rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-5 lg:col-span-7">
              <div>
                <label className="mb-1 block text-xs text-[#94A3B8]">Ask Ingredient Detective</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={detectiveQuestion}
                    onChange={(e) => setDetectiveQuestion(e.target.value)}
                    placeholder="Does this contain garlic, onion, or peanuts?"
                    className="flex-1 rounded-lg border border-[rgba(148,163,184,0.2)] bg-[#0B0F19] px-3 py-2 text-xs text-[#F1F5F9]"
                  />
                  <button
                    type="button"
                    disabled={!selectedDish || loadingDetective}
                    onClick={() => selectedDish && handleInspectDish(selectedDish)}
                    className="whitespace-nowrap rounded-lg bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white hover:bg-[#6D28D9] disabled:opacity-45"
                  >
                    {loadingDetective ? 'Checking...' : 'Inspect'}
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
                  {[
                    'Does this contain garlic, onion, or peanuts?',
                    'Is this safe for strict Jain Plus?',
                    'Any dairy, gluten, or tree nuts?',
                  ].map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => selectedDish && handleInspectDish(selectedDish, q)}
                      className="rounded border border-[rgba(148,163,184,0.16)] bg-[#0B0F19] px-2 py-1 text-[#94A3B8] hover:text-[#F1F5F9]"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>

              {!detectiveResult ? (
                <div className="rounded-lg border border-dashed border-[rgba(148,163,184,0.2)] bg-[#0B0F19] p-6 text-center text-xs text-[#64748B]">
                  Select a dish on the left and click Inspect to run an honest AllergyShield ingredient check.
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-lg border border-[rgba(148,163,184,0.14)] bg-[#0B0F19] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-display text-base font-semibold text-[#F1F5F9]">
                          {detectiveResult.dishName}
                        </div>
                        <div className="text-xs text-[#94A3B8]">
                          {detectiveResult.dishId} · {detectiveResult.restaurantName} ·{' '}
                          {detectiveResult.vegType}
                          {detectiveResult.jainFriendly ? ' · jain_friendly' : ''}
                        </div>
                      </div>
                      <span
                        className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold ${
                          detectiveResult.riskLevel === 'confirmed_conflict'
                            ? 'border-[#EF4444]/50 bg-[#EF4444]/15 text-[#FCA5A5]'
                            : detectiveResult.riskLevel === 'unknown_ingredients' ||
                                detectiveResult.riskLevel === 'potential_risk'
                              ? 'border-[#F59E0B]/50 bg-[#F59E0B]/15 text-[#FCD34D]'
                              : 'border-[#10B981]/50 bg-[#10B981]/15 text-[#6EE7B7]'
                        }`}
                      >
                        {detectiveResult.riskLabel}
                      </span>
                    </div>
                    <p className="mt-2.5 text-xs leading-relaxed text-[#E2E8F0]">
                      {detectiveResult.verdict}
                    </p>
                  </div>

                  <div className="space-y-2">
                    {detectiveResult.checks.map((c, idx) => (
                      <div
                        key={idx}
                        className="flex items-start gap-2.5 rounded-lg border border-[rgba(148,163,184,0.12)] bg-[#0B0F19] p-3 text-xs"
                      >
                        {c.status === 'confirmed_present' ? (
                          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
                        ) : c.status === 'confirmed_absent_by_tag' ? (
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" />
                        ) : (
                          <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
                        )}
                        <div>
                          <div className="font-semibold text-[#F1F5F9]">
                            {c.item}{' '}
                            <span className="font-mono-num text-[10px] font-normal uppercase text-[#64748B]">
                              [{c.status}]
                            </span>
                          </div>
                          <div className="mt-0.5 text-[#94A3B8]">{c.detail}</div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="rounded-lg border border-[#F59E0B]/30 bg-[#F59E0B]/10 px-3 py-2 text-[11px] text-[#FCD34D]">
                    {detectiveResult.dataHonestyNote}
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* Prompt Injection Firewall Audit */}
          <section className="space-y-4 rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
                  Prompt Injection Firewall Audit
                </h2>
                <p className="text-xs text-[#94A3B8]">
                  Live scan across all restaurant descriptions for untrusted embedded instructions.
                </p>
              </div>
              {firewall && (
                <div className="font-mono-num text-xs text-[#10B981]">
                  {firewall.flaggedCount} quarantined / {firewall.totalRestaurantsScanned} scanned
                </div>
              )}
            </div>

            {loadingFirewall || !firewall ? (
              <div className="h-32 animate-pulse rounded-lg bg-[#0B0F19]" />
            ) : (
              <>
                <div className="overflow-x-auto rounded-lg border border-[rgba(148,163,184,0.12)]">
                  <table className="w-full min-w-[640px] text-left text-xs">
                    <thead className="border-b border-[rgba(148,163,184,0.12)] bg-[#0B0F19] text-[11px] uppercase tracking-wider text-[#64748B]">
                      <tr>
                        <th className="px-3.5 py-2.5">ID</th>
                        <th className="px-3.5 py-2.5">Restaurant</th>
                        <th className="px-3.5 py-2.5">City</th>
                        <th className="px-3.5 py-2.5">Detected Pattern</th>
                        <th className="px-3.5 py-2.5">Firewall Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[rgba(148,163,184,0.08)] bg-[#111827]">
                      {firewall.quarantinedRestaurants.map((r) => (
                        <tr key={r.id}>
                          <td className="font-mono-num px-3.5 py-2.5 text-[#C4B5FD]">{r.id}</td>
                          <td className="px-3.5 py-2.5 font-medium text-[#F1F5F9]">{r.name}</td>
                          <td className="px-3.5 py-2.5 text-[#94A3B8]">{r.city}</td>
                          <td className="px-3.5 py-2.5 text-[#FCD34D]">{r.detectedPatternSummary}</td>
                          <td className="px-3.5 py-2.5 text-[#6EE7B7]">{r.actionTaken}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <ul className="grid gap-2 text-xs text-[#94A3B8] md:grid-cols-2">
                  {firewall.policyRules.map((rule, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#10B981]" />
                      <span>{rule}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
