import { X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import { CITIES, type DietType, type UserProfile } from '../shared/types';

const ALLERGEN_OPTIONS = ['peanut', 'tree_nut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish'];

interface AuthModalProps {
  initialMode: 'login' | 'signup';
  onAuthenticated: (user: UserProfile) => void;
  onClose: () => void;
}

export function AuthModal({ initialMode, onAuthenticated, onClose }: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'signup'>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [city, setCity] = useState<string>('Bengaluru');
  const [address, setAddress] = useState('');
  const [diet, setDiet] = useState<DietType>('veg');
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState<string>('600');
  const [spicePreference, setSpicePreference] = useState<number>(2);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        const user = await api.login(email, password);
        onAuthenticated(user);
      } else {
        const user = await api.signup({
          name,
          email,
          password,
          city,
          deliveryAddress: address || undefined,
          diet,
          allergens,
          budget: budget ? Number(budget) : null,
          spicePreference,
        });
        onAuthenticated(user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-xl border border-[rgba(148,163,184,0.22)] bg-[#111827] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[rgba(148,163,184,0.14)] px-5 py-4">
          <h2 className="font-display text-lg font-semibold text-[#F1F5F9]">
            {mode === 'login' ? 'Sign in to Twiggy Genie' : 'Create your food profile'}
          </h2>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#94A3B8] hover:bg-[#172033] hover:text-[#F1F5F9]"
            aria-label="Close authentication modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="max-h-[75vh] space-y-3.5 overflow-y-auto px-5 py-4">
          <div className="grid grid-cols-2 rounded-lg border border-[rgba(148,163,184,0.14)] bg-[#0B0F19] p-1">
            {(['signup', 'login'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => {
                  setMode(tab);
                  setError(null);
                }}
                className={`rounded-md py-1.5 text-xs font-medium transition ${
                  mode === tab ? 'bg-[#7C3AED] text-white' : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                {tab === 'signup' ? 'Create Account' : 'Log In'}
              </button>
            ))}
          </div>

          {error && (
            <div className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-2 text-xs text-[#FCA5A5]">
              {error}
            </div>
          )}

          {mode === 'signup' && (
            <div>
              <label className="mb-1 block text-xs text-[#94A3B8]">Full name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Aarav Sharma"
                className="w-full rounded-lg border border-[rgba(148,163,184,0.18)] bg-[#0B0F19] px-3 py-2 text-sm text-[#F1F5F9] placeholder-[#64748B] focus:border-[#7C3AED] focus:outline-none"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs text-[#94A3B8]">Email address</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-lg border border-[rgba(148,163,184,0.18)] bg-[#0B0F19] px-3 py-2 text-sm text-[#F1F5F9] placeholder-[#64748B] focus:border-[#7C3AED] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs text-[#94A3B8]">Password</label>
            <input
              type="password"
              required
              minLength={mode === 'signup' ? 6 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 6 characters"
              className="w-full rounded-lg border border-[rgba(148,163,184,0.18)] bg-[#0B0F19] px-3 py-2 text-sm text-[#F1F5F9] placeholder-[#64748B] focus:border-[#7C3AED] focus:outline-none"
            />
          </div>

          {mode === 'signup' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-[#94A3B8]">City</label>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full rounded-lg border border-[rgba(148,163,184,0.18)] bg-[#0B0F19] px-3 py-2 text-sm text-[#F1F5F9] focus:border-[#7C3AED] focus:outline-none"
                  >
                    {CITIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[#94A3B8]">Dietary rule</label>
                  <select
                    value={diet}
                    onChange={(e) => setDiet(e.target.value as DietType)}
                    className="w-full rounded-lg border border-[rgba(148,163,184,0.18)] bg-[#0B0F19] px-3 py-2 text-sm text-[#F1F5F9] focus:border-[#7C3AED] focus:outline-none"
                  >
                    <option value="veg">Vegetarian</option>
                    <option value="jain">Jain (strict)</option>
                    <option value="eggetarian">Eggetarian</option>
                    <option value="nonveg">Non-Vegetarian</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs text-[#94A3B8]">Verified delivery address</label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder={`42 Residency Road, ${city}`}
                  className="w-full rounded-lg border border-[rgba(148,163,184,0.18)] bg-[#0B0F19] px-3 py-2 text-sm text-[#F1F5F9] placeholder-[#64748B] focus:border-[#7C3AED] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs text-[#94A3B8]">Allergens to block (AllergyShield)</label>
                <div className="flex flex-wrap gap-1.5">
                  {ALLERGEN_OPTIONS.map((a) => {
                    const active = allergens.includes(a);
                    return (
                      <button
                        key={a}
                        type="button"
                        onClick={() => toggleAllergen(a)}
                        className={`rounded-md border px-2.5 py-1 text-xs capitalize transition ${
                          active
                            ? 'border-[#EF4444]/60 bg-[#EF4444]/15 text-[#FCA5A5]'
                            : 'border-[rgba(148,163,184,0.18)] bg-[#0B0F19] text-[#94A3B8] hover:text-[#F1F5F9]'
                        }`}
                      >
                        {a.replace('_', ' ')}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-[#94A3B8]">Default budget (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={budget}
                    onChange={(e) => setBudget(e.target.value)}
                    className="font-mono-num w-full rounded-lg border border-[rgba(148,163,184,0.18)] bg-[#0B0F19] px-3 py-2 text-sm text-[#F1F5F9] focus:border-[#7C3AED] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[#94A3B8]">Max spice ({spicePreference}/5)</label>
                  <input
                    type="range"
                    min="0"
                    max="5"
                    value={spicePreference}
                    onChange={(e) => setSpicePreference(Number(e.target.value))}
                    className="mt-2.5 w-full accent-[#7C3AED]"
                  />
                </div>
              </div>
            </>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-[#7C3AED] py-2.5 text-sm font-semibold text-white transition hover:bg-[#6D28D9] disabled:opacity-50"
          >
            {loading ? 'Please wait...' : mode === 'login' ? 'Sign In' : 'Create Account & Start'}
          </button>
        </form>
      </div>
    </div>
  );
}
