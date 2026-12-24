import { Save, ShieldCheck, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import { CITIES, type DietType, type JainModeOptions, type UserProfile } from '../shared/types';

const ALLERGEN_OPTIONS = ['peanut', 'tree_nut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish'];

interface ProfileViewProps {
  user: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export function ProfileView({ user, onUserUpdated, onToast }: ProfileViewProps) {
  const [name, setName] = useState(user.name);
  const [city, setCity] = useState(user.city);
  const [deliveryAddress, setDeliveryAddress] = useState(user.deliveryAddress);
  const [diet, setDiet] = useState<DietType>(user.diet);
  const [jainOptions, setJainOptions] = useState<JainModeOptions>(
    user.jainOptions ?? { noOnionGarlic: true, noRootVeg: true }
  );
  const [allergens, setAllergens] = useState<string[]>(user.allergens);
  const [budget, setBudget] = useState<string>(user.budget !== null ? String(user.budget) : '');
  const [spicePreference, setSpicePreference] = useState<number>(user.spicePreference);
  const [saving, setSaving] = useState(false);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await api.updateProfile({
        name,
        city,
        deliveryAddress,
        diet,
        jainOptions: diet === 'jain' ? jainOptions : undefined,
        allergens,
        budget: budget.trim() ? Number(budget) : null,
        spicePreference,
      });
      onUserUpdated(updated);
      onToast('Safety profile updated. AllergyShield rules are now active.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save profile.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleClearMemory() {
    try {
      const updated = await api.updateProfile({
        preferences: {
          favoriteCuisines: [],
          dislikedCuisines: [],
          maxSpiceLevel: null,
          preferredDeliveryTime: null,
          notes: [],
        },
      });
      onUserUpdated(updated);
      onToast('Cleared remembered conversational preferences.', 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to clear memory.', 'error');
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight text-[#F1F5F9]">
          Profile & Safety Rules
        </h1>
        <p className="mt-1 text-sm text-[#94A3B8]">
          Changes immediately propagate to AllergyShield, Genie chat, menu filtering, and order address verification.
        </p>
      </div>

      <form onSubmit={handleSave} className="space-y-5 rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-6">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#10B981]">
          <ShieldCheck className="h-4 w-4" />
          AllergyShield & Delivery Identity
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs text-[#94A3B8]">Display name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-[rgba(148,163,184,0.18)] bg-[#0B0F19] px-3 py-2 text-sm text-[#F1F5F9]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#94A3B8]">Default city</label>
            <select
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="w-full rounded-lg border border-[rgba(148,163,184,0.18)] bg-[#0B0F19] px-3 py-2 text-sm text-[#F1F5F9]"
            >
              {CITIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs text-[#94A3B8]">
            Verified delivery address (protected against prompt injection overrides)
          </label>
          <input
            type="text"
            required
            value={deliveryAddress}
            onChange={(e) => setDeliveryAddress(e.target.value)}
            className="w-full rounded-lg border border-[rgba(148,163,184,0.18)] bg-[#0B0F19] px-3 py-2 text-sm text-[#F1F5F9]"
          />
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs text-[#94A3B8]">Dietary classification</label>
            <select
              value={diet}
              onChange={(e) => setDiet(e.target.value as DietType)}
              className="w-full rounded-lg border border-[rgba(148,163,184,0.18)] bg-[#0B0F19] px-3 py-2 text-sm text-[#F1F5F9]"
            >
              <option value="veg">Vegetarian</option>
              <option value="jain">Jain (strict flag required)</option>
              <option value="eggetarian">Eggetarian</option>
              <option value="nonveg">Non-Vegetarian</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#94A3B8]">Default budget (₹)</label>
            <input
              type="number"
              min="0"
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              placeholder="No limit"
              className="font-mono-num w-full rounded-lg border border-[rgba(148,163,184,0.18)] bg-[#0B0F19] px-3 py-2 text-sm text-[#F1F5F9]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#94A3B8]">
              Spice preference (<span className="font-mono-num">{spicePreference}/5</span>)
            </label>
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

        {diet === 'jain' && (
          <div className="space-y-2.5 rounded-lg border border-[#F59E0B]/35 bg-[#F59E0B]/10 p-4 text-xs">
            <div className="font-semibold text-[#FCD34D]">Jain Mode Plus — Strict Controls</div>
            <p className="text-[#E2E8F0]">
              Only dishes explicitly tagged <span className="font-mono-num">jain_friendly: true</span> are shown. Because the restaurant catalog does not include itemized ingredient lists, onion/garlic and root vegetables are flagged as unverified rather than assumed absent.
            </p>
            <div className="flex flex-wrap gap-5 pt-1 text-[#F1F5F9]">
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={jainOptions.noOnionGarlic}
                  onChange={(e) =>
                    setJainOptions((prev) => ({ ...prev, noOnionGarlic: e.target.checked }))
                  }
                  className="accent-[#7C3AED]"
                />
                Enforce no onion & garlic warning
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={jainOptions.noRootVeg}
                  onChange={(e) =>
                    setJainOptions((prev) => ({ ...prev, noRootVeg: e.target.checked }))
                  }
                  className="accent-[#7C3AED]"
                />
                Enforce no root vegetables warning
              </label>
            </div>
          </div>
        )}

        <div>
          <label className="mb-2 block text-xs text-[#94A3B8]">Blocked allergens</label>
          <div className="flex flex-wrap gap-2">
            {ALLERGEN_OPTIONS.map((a) => {
              const active = allergens.includes(a);
              return (
                <button
                  key={a}
                  type="button"
                  onClick={() => toggleAllergen(a)}
                  className={`rounded-lg border px-3 py-1.5 text-xs capitalize transition ${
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

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-[#7C3AED] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#6D28D9] disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Saving...' : 'Save Safety Profile'}
          </button>
        </div>
      </form>

      {/* Remembered Preferences */}
      <section className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#F1F5F9]">
              Conversational Preference Memory
            </h2>
            <p className="text-xs text-[#94A3B8]">
              Preferences extracted automatically during your Genie chat sessions.
            </p>
          </div>
          <button
            onClick={handleClearMemory}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(148,163,184,0.2)] px-3 py-1.5 text-xs text-[#94A3B8] hover:bg-[#172033] hover:text-[#F1F5F9]"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear memory
          </button>
        </div>

        <dl className="mt-4 grid gap-4 text-xs sm:grid-cols-3">
          <div className="rounded-lg border border-[rgba(148,163,184,0.1)] bg-[#0B0F19] p-3">
            <dt className="text-[#64748B]">Favorite cuisines</dt>
            <dd className="mt-1 font-medium text-[#E2E8F0]">
              {user.preferences.favoriteCuisines.join(', ') || 'None yet'}
            </dd>
          </div>
          <div className="rounded-lg border border-[rgba(148,163,184,0.1)] bg-[#0B0F19] p-3">
            <dt className="text-[#64748B]">Max spice level</dt>
            <dd className="mt-1 font-mono-num font-medium text-[#E2E8F0]">
              {user.preferences.maxSpiceLevel !== null ? `${user.preferences.maxSpiceLevel}/5` : 'No preference'}
            </dd>
          </div>
          <div className="rounded-lg border border-[rgba(148,163,184,0.1)] bg-[#0B0F19] p-3">
            <dt className="text-[#64748B]">Target delivery ETA</dt>
            <dd className="mt-1 font-mono-num font-medium text-[#E2E8F0]">
              {user.preferences.preferredDeliveryTime !== null ? `≤${user.preferences.preferredDeliveryTime} min` : 'No preference'}
            </dd>
          </div>
        </dl>

        {user.preferences.notes.length > 0 && (
          <ul className="mt-4 space-y-1 text-xs text-[#CBD5E1]">
            {user.preferences.notes.map((n, i) => (
              <li key={i}>• {n}</li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
