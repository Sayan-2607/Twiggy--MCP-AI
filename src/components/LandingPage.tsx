import { ArrowRight, Lock, ShieldCheck, Sparkles, Terminal, Users } from 'lucide-react';
import type { DatasetStatsDTO } from '../shared/types';
import { BrandMark } from './BrandMark';

interface LandingPageProps {
  stats: DatasetStatsDTO | null;
  onStartGuest: () => Promise<void>;
  onOpenAuth: (mode: 'login' | 'signup') => void;
  onBrowsePublic: () => void;
  startingGuest: boolean;
}

export function LandingPage({
  stats,
  onStartGuest,
  onOpenAuth,
  onBrowsePublic,
  startingGuest,
}: LandingPageProps) {
  return (
    <div className="min-h-screen bg-[#0B0F19] text-[#F1F5F9]">
      {/* Slim Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-[rgba(148,163,184,0.12)] bg-[#0B0F19]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <div className="flex items-center gap-2.5">
            <BrandMark size={28} />
            <span className="font-display text-lg font-bold tracking-tight text-[#F1F5F9]">
              Twiggy Genie
            </span>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={() => onOpenAuth('login')}
              className="whitespace-nowrap shrink-0 rounded-lg px-3.5 py-2 text-sm font-medium text-[#94A3B8] transition hover:text-[#F1F5F9]"
            >
              Sign in
            </button>
            <button
              onClick={() => onOpenAuth('signup')}
              className="whitespace-nowrap shrink-0 rounded-lg bg-[#7C3AED] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#6D28D9]"
            >
              Create account
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 pb-24 pt-16 md:pt-24">
        {/* Hero */}
        <section className="grid items-end gap-10 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <p className="mb-4 font-mono-num text-xs uppercase tracking-[0.18em] text-[#A78BFA]">
              Your AI. Your Food. Your Rules.
            </p>
            <h1 className="font-display text-[clamp(2.4rem,5vw,4rem)] font-bold leading-[1.06] tracking-tight text-[#F1F5F9]">
              Natural-language food ordering with hard safety guarantees.
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-relaxed text-[#94A3B8] md:text-lg">
              Twiggy Genie pairs a streaming Gemini ordering agent with a remote Streamable HTTP MCP server and deterministic backend guards. Allergens, Jain strictness, closed kitchens, budgets, and ₹2,000+ confirmations are enforced in code—never left to the model.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button
                onClick={onStartGuest}
                disabled={startingGuest}
                className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#7C3AED] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#6D28D9] disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4" />
                {startingGuest ? 'Creating session...' : 'Start Ordering with Genie'}
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                onClick={onBrowsePublic}
                className="whitespace-nowrap rounded-lg border border-[rgba(148,163,184,0.22)] bg-[#111827] px-5 py-3 text-sm font-medium text-[#F1F5F9] transition hover:border-[rgba(148,163,184,0.38)] hover:bg-[#172033]"
              >
                Browse Restaurants
              </button>
            </div>
          </div>

          <div className="lg:col-span-4">
            <div className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-5">
              <div className="mb-3 text-xs font-medium uppercase tracking-wider text-[#64748B]">
                Live Catalog Summary
              </div>
              <div className="grid grid-cols-2 gap-y-4 gap-x-6">
                <div>
                  <div className="font-mono-num text-2xl font-semibold text-[#F1F5F9]">
                    {stats ? stats.restaurantCount : '—'}
                  </div>
                  <div className="text-xs text-[#94A3B8]">
                    Restaurants ({stats ? stats.openRestaurantCount : '—'} open)
                  </div>
                </div>
                <div>
                  <div className="font-mono-num text-2xl font-semibold text-[#F1F5F9]">
                    {stats ? stats.dishCount.toLocaleString() : '—'}
                  </div>
                  <div className="text-xs text-[#94A3B8]">Verified menu dishes</div>
                </div>
                <div>
                  <div className="font-mono-num text-2xl font-semibold text-[#F1F5F9]">
                    {stats ? stats.cities.length : '—'}
                  </div>
                  <div className="text-xs text-[#94A3B8]">Indian metro cities</div>
                </div>
                <div>
                  <div className="font-mono-num text-2xl font-semibold text-[#F1F5F9]">
                    {stats ? stats.intentCount : '—'}
                  </div>
                  <div className="text-xs text-[#94A3B8]">Evaluation intents</div>
                </div>
              </div>
              {stats && (
                <div className="mt-4 border-t border-[rgba(148,163,184,0.12)] pt-3 text-xs text-[#64748B]">
                  {stats.cities.join(' · ')}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Mechanism-to-Outcome Bento */}
        <section className="mt-20 grid gap-5 md:grid-cols-12">
          <div className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-6 md:col-span-7">
            <div className="mb-3 flex items-center gap-2 text-[#10B981]">
              <ShieldCheck className="h-5 w-5" />
              <span className="font-mono-num text-xs uppercase tracking-wider">01. AllergyShield</span>
            </div>
            <h2 className="font-display text-2xl font-semibold text-[#F1F5F9]">
              Deterministic dietary and allergen enforcement on every item.
            </h2>
            <p className="mt-2.5 text-sm leading-relaxed text-[#94A3B8]">
              Whether you order through Genie chat, the manual menu, a shared group cart, or an external MCP client, the backend checks exact diet rules (veg, strict Jain, eggetarian, non-veg) and normalized allergens before allowing a dish into your cart. Missing ingredient lists are never guessed.
            </p>
          </div>

          <div className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-6 md:col-span-5">
            <div className="mb-3 flex items-center gap-2 text-[#A78BFA]">
              <Lock className="h-5 w-5" />
              <span className="font-mono-num text-xs uppercase tracking-wider">02. OrderGuard</span>
            </div>
            <h2 className="font-display text-2xl font-semibold text-[#F1F5F9]">
              Single-use confirmation before any order executes.
            </h2>
            <p className="mt-2.5 text-sm leading-relaxed text-[#94A3B8]">
              Previewing a cart locks an immutable pricing snapshot and issues an expiring confirmation ID hashed on the server. Editing the cart invalidates it. Totals over ₹2,000 require explicit secondary acknowledgement.
            </p>
          </div>

          <div className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-6 md:col-span-5">
            <div className="mb-3 flex items-center gap-2 text-[#818CF8]">
              <Terminal className="h-5 w-5" />
              <span className="font-mono-num text-xs uppercase tracking-wider">03. Shared MCP Server</span>
            </div>
            <h2 className="font-display text-2xl font-semibold text-[#F1F5F9]">
              One tool surface at <span className="font-mono-num text-[#C7D2FE]">/mcp</span>.
            </h2>
            <p className="mt-2.5 text-sm leading-relaxed text-[#94A3B8]">
              Remote Streamable HTTP endpoint secured with per-user Bearer authentication. Both Genie AI and external MCP clients call the exact same 8 tools with identical safety and ownership logic.
            </p>
          </div>

          <div className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-6 md:col-span-7">
            <div className="mb-3 flex items-center gap-2 text-[#F59E0B]">
              <Users className="h-5 w-5" />
              <span className="font-mono-num text-xs uppercase tracking-wider">04. Group Carts & Live SSE</span>
            </div>
            <h2 className="font-display text-2xl font-semibold text-[#F1F5F9]">
              Coordinate group meals with combined rules and real-time tracking.
            </h2>
            <p className="mt-2.5 text-sm leading-relaxed text-[#94A3B8]">
              Create a shared room code, add diners with distinct diets and allergies, and let AllergyShield intersect every member&apos;s restrictions automatically. Track placed orders over live SSE from acceptance through delivery.
            </p>
          </div>
        </section>
      </main>

      <footer className="border-t border-[rgba(148,163,184,0.12)] py-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 text-xs text-[#64748B]">
          <span>Twiggy Genie — Deterministic AI Food Commerce & MCP Platform</span>
          <span className="font-mono-num">Streamable HTTP MCP · /mcp · SSE Live Tracking</span>
        </div>
      </footer>
    </div>
  );
}
