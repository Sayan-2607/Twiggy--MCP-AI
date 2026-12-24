import { Check, Copy, ShieldCheck, Trash2, UserPlus, Users } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import type { DietType, GroupRoomDTO } from '../shared/types';

const ALLERGEN_OPTIONS = ['peanut', 'tree_nut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish'];

interface GroupCartViewProps {
  groups: GroupRoomDTO[];
  activeGroupId: string | null;
  onSelectGroup: (room: GroupRoomDTO | null) => void;
  onRefreshGroups: () => Promise<void>;
  onPreviewGroup: (roomId: string) => Promise<void>;
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export function GroupCartView({
  groups,
  activeGroupId,
  onSelectGroup,
  onRefreshGroups,
  onPreviewGroup,
  onToast,
}: GroupCartViewProps) {
  const [newRoomName, setNewRoomName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [memberName, setMemberName] = useState('');
  const [memberDiet, setMemberDiet] = useState<DietType>('jain');
  const [memberAllergens, setMemberAllergens] = useState<string[]>([]);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const selectedRoom = groups.find((g) => g.id === activeGroupId) ?? groups[0] ?? null;

  async function handleCreateRoom(e: FormEvent) {
    e.preventDefault();
    if (!newRoomName.trim()) return;
    setBusy(true);
    try {
      const room = await api.createGroup(newRoomName.trim());
      setNewRoomName('');
      await onRefreshGroups();
      onSelectGroup(room);
      onToast(`Created group room "${room.name}" (${room.code}).`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create group room.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleJoinRoom(e: FormEvent) {
    e.preventDefault();
    if (!joinCode.trim()) return;
    setBusy(true);
    try {
      const room = await api.joinGroup(joinCode.trim());
      setJoinCode('');
      await onRefreshGroups();
      onSelectGroup(room);
      onToast(`Joined "${room.name}".`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Room code not found.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddMember(e: FormEvent) {
    e.preventDefault();
    if (!selectedRoom || !memberName.trim()) return;
    setBusy(true);
    try {
      const updated = await api.addGroupMember(selectedRoom.id, {
        name: memberName.trim(),
        diet: memberDiet,
        allergens: memberAllergens,
      });
      setMemberName('');
      setMemberAllergens([]);
      await onRefreshGroups();
      onSelectGroup(updated);
      onToast(`Added ${memberName.trim()} to combined AllergyShield checks.`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to add member.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveMember(memberId: string) {
    if (!selectedRoom) return;
    try {
      const updated = await api.removeGroupMember(selectedRoom.id, memberId);
      await onRefreshGroups();
      onSelectGroup(updated);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not remove member.', 'error');
    }
  }

  function copyCode(code: string) {
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 1500);
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#F1F5F9]">
            Shared Group Cart Rooms
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Combine everyone&apos;s dietary rules and allergens. AllergyShield automatically enforces the strictest intersection across the entire table.
          </p>
        </div>
        {activeGroupId && (
          <button
            onClick={() => onSelectGroup(null)}
            className="rounded-lg border border-[rgba(148,163,184,0.2)] px-3.5 py-2 text-xs font-medium text-[#CBD5E1] hover:bg-[#172033]"
          >
            Switch back to personal cart
          </button>
        )}
      </div>

      {/* Create / Join Row */}
      <div className="grid gap-4 md:grid-cols-2">
        <form
          onSubmit={handleCreateRoom}
          className="flex gap-2 rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-4"
        >
          <input
            type="text"
            value={newRoomName}
            onChange={(e) => setNewRoomName(e.target.value)}
            placeholder="New room name (e.g. Friday Team Lunch)"
            className="flex-1 rounded-lg border border-[rgba(148,163,184,0.16)] bg-[#0B0F19] px-3 py-2 text-sm text-[#F1F5F9] placeholder-[#64748B] focus:border-[#7C3AED] focus:outline-none"
          />
          <button
            type="submit"
            disabled={busy || !newRoomName.trim()}
            className="whitespace-nowrap rounded-lg bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white hover:bg-[#6D28D9] disabled:opacity-45"
          >
            Create Room
          </button>
        </form>

        <form
          onSubmit={handleJoinRoom}
          className="flex gap-2 rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-4"
        >
          <input
            type="text"
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
            placeholder="Enter 6-char room code"
            className="font-mono-num flex-1 rounded-lg border border-[rgba(148,163,184,0.16)] bg-[#0B0F19] px-3 py-2 text-sm text-[#F1F5F9] placeholder-[#64748B] focus:border-[#7C3AED] focus:outline-none"
          />
          <button
            type="submit"
            disabled={busy || !joinCode.trim()}
            className="whitespace-nowrap rounded-lg border border-[rgba(148,163,184,0.22)] bg-[#172033] px-4 py-2 text-xs font-semibold text-[#F1F5F9] hover:border-[#7C3AED] disabled:opacity-45"
          >
            Join by Code
          </button>
        </form>
      </div>

      {groups.length === 0 ? (
        <div className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-12 text-center">
          <Users className="mx-auto h-8 w-8 text-[#64748B]" />
          <p className="mt-3 text-sm font-medium text-[#E2E8F0]">No group rooms yet</p>
          <p className="mt-1 text-xs text-[#94A3B8]">
            Create a room above to coordinate dishes safely across vegetarian, Jain, and allergy-sensitive diners.
          </p>
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Room List */}
          <div className="space-y-2.5 lg:col-span-4">
            {groups.map((room) => {
              const active = selectedRoom?.id === room.id;
              return (
                <button
                  key={room.id}
                  onClick={() => onSelectGroup(room)}
                  className={`w-full rounded-xl border p-4 text-left transition ${
                    active
                      ? 'border-[#7C3AED] bg-[#7C3AED]/10'
                      : 'border-[rgba(148,163,184,0.14)] bg-[#111827] hover:bg-[#172033]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-display text-base font-semibold text-[#F1F5F9]">
                      {room.name}
                    </span>
                    <span className="font-mono-num text-xs text-[#A78BFA]">{room.code}</span>
                  </div>
                  <div className="mt-1.5 text-xs text-[#94A3B8]">
                    {room.members.length} members · {room.cart.totals.itemCount} items ·{' '}
                    <span className="font-mono-num">₹{room.cart.totals.grandTotal}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Room Detail */}
          {selectedRoom && (
            <div className="space-y-5 lg:col-span-8">
              <section className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[rgba(148,163,184,0.12)] pb-4">
                  <div>
                    <h2 className="font-display text-xl font-semibold text-[#F1F5F9]">
                      {selectedRoom.name}
                    </h2>
                    <div className="mt-1 flex items-center gap-2 text-xs text-[#94A3B8]">
                      <ShieldCheck className="h-3.5 w-3.5 text-[#10B981]" />
                      <span>
                        Combined rule: <strong className="uppercase text-[#F1F5F9]">{selectedRoom.combinedDiet}</strong>
                        {selectedRoom.combinedAllergens.length > 0
                          ? ` · blocking ${selectedRoom.combinedAllergens.join(', ')}`
                          : ' · no shared allergens'}
                      </span>
                    </div>
                  </div>
                  <button
                    onClick={() => copyCode(selectedRoom.code)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(148,163,184,0.2)] bg-[#0B0F19] px-3 py-1.5 font-mono-num text-xs text-[#E2E8F0] hover:border-[#7C3AED]"
                  >
                    {copiedCode === selectedRoom.code ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#10B981]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5 text-[#94A3B8]" />
                        Code: {selectedRoom.code}
                      </>
                    )}
                  </button>
                </div>

                {/* Members */}
                <div className="mt-4 space-y-2">
                  {selectedRoom.members.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between rounded-lg border border-[rgba(148,163,184,0.1)] bg-[#0B0F19] px-3.5 py-2.5 text-xs"
                    >
                      <div>
                        <span className="font-medium text-[#F1F5F9]">{m.name}</span>
                        {m.isHost && <span className="ml-2 text-[#A78BFA]">Host</span>}
                        <span className="ml-3 uppercase text-[#94A3B8]">{m.diet}</span>
                        {m.allergens.length > 0 && (
                          <span className="ml-2 text-[#FCA5A5]">· {m.allergens.join(', ')}</span>
                        )}
                      </div>
                      {!m.isHost && (
                        <button
                          onClick={() => handleRemoveMember(m.id)}
                          className="text-[#64748B] hover:text-[#EF4444]"
                          aria-label={`Remove ${m.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                {/* Add companion form */}
                <form onSubmit={handleAddMember} className="mt-4 space-y-3 border-t border-[rgba(148,163,184,0.12)] pt-4">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-[#94A3B8]">
                    <UserPlus className="h-3.5 w-3.5" />
                    Add companion dietary profile
                  </div>
                  <div className="grid gap-2.5 sm:grid-cols-3">
                    <input
                      type="text"
                      value={memberName}
                      onChange={(e) => setMemberName(e.target.value)}
                      placeholder="Name (e.g. Meera)"
                      className="rounded-lg border border-[rgba(148,163,184,0.16)] bg-[#0B0F19] px-3 py-2 text-xs text-[#F1F5F9]"
                    />
                    <select
                      value={memberDiet}
                      onChange={(e) => setMemberDiet(e.target.value as DietType)}
                      className="rounded-lg border border-[rgba(148,163,184,0.16)] bg-[#0B0F19] px-3 py-2 text-xs text-[#F1F5F9]"
                    >
                      <option value="veg">Vegetarian</option>
                      <option value="jain">Jain (strict)</option>
                      <option value="eggetarian">Eggetarian</option>
                      <option value="nonveg">Non-Vegetarian</option>
                    </select>
                    <button
                      type="submit"
                      disabled={busy || !memberName.trim()}
                      className="rounded-lg bg-[#7C3AED] px-3 py-2 text-xs font-semibold text-white hover:bg-[#6D28D9] disabled:opacity-45"
                    >
                      Add Member
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {ALLERGEN_OPTIONS.map((a) => {
                      const on = memberAllergens.includes(a);
                      return (
                        <button
                          key={a}
                          type="button"
                          onClick={() =>
                            setMemberAllergens((prev) =>
                              prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]
                            )
                          }
                          className={`rounded-md border px-2 py-1 text-[11px] capitalize ${
                            on
                              ? 'border-[#EF4444]/60 bg-[#EF4444]/15 text-[#FCA5A5]'
                              : 'border-[rgba(148,163,184,0.14)] bg-[#0B0F19] text-[#94A3B8]'
                          }`}
                        >
                          {a.replace('_', ' ')}
                        </button>
                      );
                    })}
                  </div>
                </form>
              </section>

              {/* Group Cart Contents */}
              <section className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-5">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-base font-semibold text-[#F1F5F9]">
                    Group Cart ({selectedRoom.cart.totals.itemCount} items)
                  </h3>
                  <span className="font-mono-num text-base font-semibold text-[#F1F5F9]">
                    ₹{selectedRoom.cart.totals.grandTotal}
                  </span>
                </div>
                {selectedRoom.cart.items.length === 0 ? (
                  <p className="mt-2.5 text-xs text-[#94A3B8]">
                    This room is active—add dishes from Discovery or ask Genie and combined group AllergyShield checks will run automatically.
                  </p>
                ) : (
                  <div className="mt-3 space-y-2">
                    {selectedRoom.cart.items.map((item) => (
                      <div
                        key={item.itemId}
                        className="flex items-center justify-between border-b border-[rgba(148,163,184,0.08)] py-2 text-xs last:border-b-0"
                      >
                        <div>
                          <span className="font-medium text-[#F1F5F9]">
                            {item.quantity}× {item.dishName}
                          </span>
                          <span className="ml-2 text-[#64748B]">by {item.addedByName}</span>
                        </div>
                        <span className="font-mono-num text-[#CBD5E1]">₹{item.lineTotal}</span>
                      </div>
                    ))}
                    <div className="pt-3 text-right">
                      <button
                        onClick={() => onPreviewGroup(selectedRoom.id)}
                        className="rounded-lg bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white hover:bg-[#6D28D9]"
                      >
                        Preview Unified Group Order
                      </button>
                    </div>
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
