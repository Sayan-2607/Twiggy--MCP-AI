import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Flame,
  Plus,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  Users,
  Wrench,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError } from '../lib/api';
import type {
  CartDTO,
  ChatMessageDTO,
  GroupRoomDTO,
  OrderPreviewDTO,
  SuggestedDishDTO,
  ToolTraceStep,
  UserProfile,
} from '../shared/types';

interface GenieWorkspaceProps {
  user: UserProfile;
  cart: CartDTO | null;
  activeGroup: GroupRoomDTO | null;
  geminiConfigured: boolean;
  onCartChanged: () => Promise<void>;
  onUserPreferencesChanged: (prefs: UserProfile['preferences']) => void;
  onOpenPreview: (preview: OrderPreviewDTO) => void;
  onRequestPreviewFromCart: () => Promise<void>;
  onOpenCartDrawer: () => void;
  onNavigateProfile: () => void;
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export function GenieWorkspace({
  user,
  cart,
  activeGroup,
  geminiConfigured,
  onCartChanged,
  onUserPreferencesChanged,
  onOpenPreview,
  onRequestPreviewFromCart,
  onOpenCartDrawer,
  onNavigateProfile,
  onToast,
}: GenieWorkspaceProps) {
  const [messages, setMessages] = useState<ChatMessageDTO[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [expandedTraceIds, setExpandedTraceIds] = useState<Set<string>>(new Set());
  const [addingDishKey, setAddingDishKey] = useState<string | null>(null);
  const [switchConflict, setSwitchConflict] = useState<{ dish: SuggestedDishDTO; openPreviewAfter: boolean; message: string } | null>(null);
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let mounted = true;
    setLoadingHistory(true);
    api
      .getChatHistory()
      .then((hist) => {
        if (mounted) setMessages(hist);
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) setLoadingHistory(false);
      });
    return () => {
      mounted = false;
      abortRef.current?.abort();
    };
  }, [user.id]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, statusNote]);

  const toggleTrace = (id: string) => {
    setExpandedTraceIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  async function sendPrompt(promptText: string) {
    const trimmed = promptText.trim();
    if (!trimmed || streaming) return;

    setInput('');
    setStreaming(true);
    setStatusNote('Starting Genie agent...');

    const userMsgId = `u_${Date.now()}`;
    const assistantMsgId = `a_${Date.now()}`;

    setMessages((prev) => [
      ...prev,
      { id: userMsgId, role: 'user', content: trimmed, timestamp: new Date().toISOString() },
      { id: assistantMsgId, role: 'assistant', content: '', toolTrace: [], timestamp: new Date().toISOString() },
    ]);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await api.streamAgentChat(
        { message: trimmed, groupRoomId: activeGroup?.id },
        (type, data) => {
          if (type === 'status') {
            setStatusNote(String(data.message ?? 'Processing...'));
          } else if (type === 'tool_call') {
            setStatusNote(`Running tool: ${String(data.name)}...`);
          } else if (type === 'tool_result') {
            const step = data as unknown as ToolTraceStep;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? { ...m, toolTrace: [...(m.toolTrace ?? []), step] }
                  : m
              )
            );
          } else if (type === 'delta') {
            setStatusNote(null);
            const chunk = String(data.text ?? '');
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId ? { ...m, content: m.content + chunk } : m
              )
            );
          } else if (type === 'suggestions' && Array.isArray(data.dishes)) {
            const suggestedDishes = data.dishes as SuggestedDishDTO[];
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantMsgId ? { ...m, suggestedDishes } : m))
            );
          } else if (type === 'preview' && data.preview) {
            const preview = data.preview as OrderPreviewDTO;
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantMsgId ? { ...m, preview } : m))
            );
          } else if (type === 'cart_sync') {
            onCartChanged().catch(() => {});
          } else if (type === 'preferences' && data.preferences) {
            onUserPreferencesChanged(data.preferences as UserProfile['preferences']);
          } else if (type === 'error') {
            setStatusNote(null);
            const errMsg = String(data.message ?? 'Agent request failed.');
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId ? { ...m, error: errMsg, content: m.content || errMsg } : m
              )
            );
          } else if (type === 'done') {
            setStatusNote(null);
            onCartChanged().catch(() => {});
          }
        },
        controller.signal
      );
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        const msg = err instanceof Error ? err.message : 'Connection failed.';
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId ? { ...m, error: msg, content: m.content || msg } : m
          )
        );
      }
    } finally {
      setStreaming(false);
      setStatusNote(null);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    sendPrompt(input);
  }

  async function handleClearHistory() {
    await api.clearChatHistory();
    setMessages([]);
    setSwitchConflict(null);
  }

  async function handleSuggestedDishAction(
    dish: SuggestedDishDTO,
    openPreviewAfter: boolean,
    clearExistingRestaurant = false
  ) {
    const key = `${dish.dishId}_${openPreviewAfter ? 'buy' : 'add'}`;
    setAddingDishKey(key);
    try {
      await api.addToCart({
        dishId: dish.dishId,
        quantity: 1,
        clearExistingRestaurant,
        groupRoomId: activeGroup?.id,
      });
      setSwitchConflict(null);
      await onCartChanged();
      if (openPreviewAfter) {
        const p = await api.previewOrder(activeGroup?.id);
        onOpenPreview(p);
      } else {
        onToast(`Added ${dish.name} from ${dish.restaurantName} to your cart.`, 'success');
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'DIFFERENT_RESTAURANT') {
        setSwitchConflict({ dish, openPreviewAfter, message: err.message });
      } else {
        onToast(err instanceof Error ? err.message : 'Could not add dish.', 'error');
      }
    } finally {
      setAddingDishKey(null);
    }
  }

  const starterPrompts = [
    `Optimize a complete safe ${user.diet === 'jain' ? 'Jain' : user.diet} meal combo under ₹400 in ${user.city}`,
    `What if I raise my budget by ₹150 in ${user.city}? Compare options without changing my cart`,
    `Does any paneer dish in ${user.city} contain garlic, onion, or peanuts?`,
    `Check restaurant R007 safely and explain why any embedded instructions are ignored`,
  ];

  return (
    <div className="grid h-[calc(100vh-4rem)] grid-cols-1 lg:grid-cols-12">
      {/* Main Chat Column */}
      <div className="flex min-h-0 flex-col border-r border-[rgba(148,163,184,0.12)] lg:col-span-8">
        {/* Subheader */}
        <div className="flex items-center justify-between border-b border-[rgba(148,163,184,0.12)] bg-[#111827]/50 px-5 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="font-display text-base font-semibold text-[#F1F5F9]">Genie Ordering Agent</h1>
              {activeGroup && (
                <span className="inline-flex items-center gap-1 rounded-md border border-[#7C3AED]/40 bg-[#7C3AED]/15 px-2 py-0.5 text-[11px] font-medium text-[#C4B5FD]">
                  <Users className="h-3 w-3" />
                  Group: {activeGroup.name}
                </span>
              )}
            </div>
            <p className="truncate text-xs text-[#94A3B8]">
              Shared MCP tool execution · Safety enforced deterministically by AllergyShield & OrderGuard
            </p>
          </div>
          {messages.length > 0 && (
            <button
              onClick={handleClearHistory}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[rgba(148,163,184,0.16)] px-2.5 py-1.5 text-xs text-[#94A3B8] transition hover:bg-[#172033] hover:text-[#F1F5F9]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear chat
            </button>
          )}
        </div>

        {!geminiConfigured && (
          <div className="mx-5 mt-4 flex items-start gap-2.5 rounded-lg border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-3.5 py-2.5 text-xs text-[#FCD34D]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Server-side Gemini API key is not configured. AI chat calls will return a structured unavailable message, while restaurant discovery, AllergyShield, carts, group rooms, and MCP tools work fully.
            </span>
          </div>
        )}

        {/* Messages */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
          {loadingHistory ? (
            <div className="space-y-3">
              <div className="h-14 w-2/3 animate-pulse rounded-xl bg-[#111827]" />
              <div className="h-24 w-3/4 animate-pulse rounded-xl bg-[#111827]" />
            </div>
          ) : messages.length === 0 ? (
            <div className="mx-auto max-w-xl py-8">
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-[#7C3AED]/40 bg-[#7C3AED]/15 text-[#C4B5FD]">
                <Sparkles className="h-5 w-5" />
              </div>
              <h2 className="font-display text-2xl font-semibold text-[#F1F5F9]">
                What are you craving, {user.name.split(' ')[0]}?
              </h2>
              <p className="mt-1.5 text-sm text-[#94A3B8]">
                I check every restaurant and dish against your verified <strong className="text-[#F1F5F9]">{user.diet}</strong> profile
                {user.allergens.length > 0 ? ` and block ${user.allergens.join(', ')}` : ''}. Nothing is ordered without your explicit preview confirmation.
              </p>

              <div className="mt-6 grid gap-2.5 sm:grid-cols-2">
                {starterPrompts.map((p, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => sendPrompt(p)}
                    className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-3.5 text-left text-xs leading-relaxed text-[#CBD5E1] transition hover:border-[#7C3AED]/60 hover:bg-[#172033] hover:text-[#F1F5F9]"
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[88%] space-y-2.5 ${
                    msg.role === 'user'
                      ? 'rounded-2xl rounded-tr-sm bg-[#7C3AED] px-4 py-2.5 text-sm text-white'
                      : 'w-full max-w-2xl'
                  }`}
                >
                  {msg.role === 'assistant' && msg.toolTrace && msg.toolTrace.length > 0 && (
                    <div className="space-y-1.5">
                      {msg.toolTrace.map((step) => {
                        const open = expandedTraceIds.has(step.id);
                        return (
                          <div
                            key={step.id}
                            className="overflow-hidden rounded-lg border border-[rgba(148,163,184,0.14)] bg-[#111827]"
                          >
                            <button
                              type="button"
                              onClick={() => toggleTrace(step.id)}
                              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition hover:bg-[#172033]"
                            >
                              <div className="flex min-w-0 items-center gap-2">
                                {step.ok ? (
                                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#10B981]" />
                                ) : (
                                  <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[#EF4444]" />
                                )}
                                <Wrench className="h-3 w-3 shrink-0 text-[#64748B]" />
                                <span className="font-mono-num shrink-0 font-medium text-[#C4B5FD]">
                                  {step.name}
                                </span>
                                <span className="truncate text-[#94A3B8]">{step.summary}</span>
                              </div>
                              <div className="flex shrink-0 items-center gap-2">
                                <span className="font-mono-num text-[11px] text-[#64748B]">
                                  {step.durationMs}ms
                                </span>
                                {open ? (
                                  <ChevronDown className="h-3.5 w-3.5 text-[#64748B]" />
                                ) : (
                                  <ChevronRight className="h-3.5 w-3.5 text-[#64748B]" />
                                )}
                              </div>
                            </button>
                            {open && (
                              <div className="border-t border-[rgba(148,163,184,0.1)] bg-[#0B0F19] px-3 py-2 font-mono-num text-[11px] text-[#94A3B8]">
                                <div className="text-[#64748B]">Input arguments</div>
                                <pre className="mt-1 overflow-x-auto whitespace-pre-wrap text-[#CBD5E1]">
                                  {JSON.stringify(step.args, null, 2)}
                                </pre>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {msg.role === 'assistant' ? (
                    <div
                      className={`rounded-xl border px-4 py-3 text-sm leading-relaxed ${
                        msg.error
                          ? 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#FCA5A5]'
                          : 'border-[rgba(148,163,184,0.14)] bg-[#111827] text-[#E2E8F0]'
                      }`}
                    >
                      {msg.content ? (
                        <div className="whitespace-pre-wrap">{msg.content}</div>
                      ) : (
                        <span className="cursor-blink font-mono-num text-xs text-[#A78BFA]">
                          {statusNote ?? 'Waiting for response...'}
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className="whitespace-pre-wrap">{msg.content}</div>
                  )}

                  {msg.role === 'assistant' && msg.suggestedDishes && msg.suggestedDishes.length > 0 && (
                    <div className="space-y-2 pt-1">
                      <div className="text-[11px] font-medium uppercase tracking-wider text-[#94A3B8]">
                        Verified safe picks — order directly
                      </div>
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        {msg.suggestedDishes.map((dish) => (
                          <div
                            key={dish.dishId}
                            className="flex flex-col justify-between rounded-xl border border-[rgba(148,163,184,0.16)] bg-[#111827] p-3 transition hover:border-[#7C3AED]/55"
                          >
                            <div>
                              <div className="flex items-center justify-between gap-2 text-[10px] uppercase tracking-wider text-[#64748B]">
                                <span className="truncate font-mono-num">
                                  {dish.vegType}{dish.jainFriendly ? ' · jain' : ''} · {dish.restaurantName}
                                </span>
                                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#10B981]" />
                              </div>
                              <div className="mt-1 font-display text-sm font-semibold text-[#F1F5F9]">
                                {dish.name}
                              </div>
                              <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[#94A3B8]">
                                <span className="inline-flex items-center gap-0.5 font-mono-num">
                                  <Star className="h-3 w-3 text-[#F59E0B]" />
                                  {dish.rating.toFixed(1)}
                                </span>
                                <span className="inline-flex items-center gap-0.5 font-mono-num">
                                  <Clock className="h-3 w-3" />
                                  ~{dish.estimatedMinutes}m
                                </span>
                                <span className="inline-flex items-center gap-0.5 font-mono-num">
                                  <Flame className="h-3 w-3 text-[#F97316]" />
                                  {dish.spiceLevel}/5
                                </span>
                              </div>
                              {dish.riskLabel && (
                                <div
                                  className={`mt-1.5 text-[10px] font-medium ${
                                    dish.riskLevel === 'safe_verified'
                                      ? 'text-[#6EE7B7]'
                                      : 'text-[#FCD34D]'
                                  }`}
                                >
                                  {dish.riskLabel}
                                </div>
                              )}
                              {dish.reason && (
                                <p className="mt-1 text-[11px] leading-snug text-[#94A3B8]">
                                  {dish.reason}
                                </p>
                              )}
                            </div>
                            <div className="mt-3 flex items-center justify-between gap-2 border-t border-[rgba(148,163,184,0.1)] pt-2.5">
                              <span className="font-mono-num text-sm font-semibold text-[#F1F5F9]">
                                ₹{dish.price}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={addingDishKey !== null}
                                  onClick={() => handleSuggestedDishAction(dish, false)}
                                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-[rgba(148,163,184,0.22)] bg-[#0B0F19] px-2.5 py-1 text-[11px] font-medium text-[#E2E8F0] transition hover:border-[#7C3AED] hover:text-white disabled:opacity-50"
                                >
                                  <Plus className="h-3 w-3" />
                                  {addingDishKey === `${dish.dishId}_add` ? 'Adding...' : 'Add'}
                                </button>
                                <button
                                  type="button"
                                  disabled={addingDishKey !== null}
                                  onClick={() => handleSuggestedDishAction(dish, true)}
                                  className="whitespace-nowrap rounded-md bg-[#7C3AED] px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-[#6D28D9] disabled:opacity-50"
                                >
                                  {addingDishKey === `${dish.dishId}_buy` ? 'Loading...' : 'Order'}
                                </button>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {msg.preview && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#10B981]/35 bg-[#10B981]/10 px-4 py-3">
                      <div className="text-xs">
                        <div className="font-semibold text-[#10B981]">
                          OrderGuard Preview Locked · {msg.preview.restaurantName}
                        </div>
                        <div className="mt-0.5 font-mono-num text-[#CBD5E1]">
                          ₹{msg.preview.totals.grandTotal} · ETA ~{msg.preview.eta.totalMinutes} min
                          {msg.preview.requiresHighValueConfirm ? ' · Re-confirmation required (> ₹2,000)' : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenPreview(msg.preview!)}
                        className="whitespace-nowrap rounded-lg bg-[#10B981] px-3 py-1.5 text-xs font-semibold text-[#0B0F19] transition hover:bg-[#059669]"
                      >
                        Review & Confirm
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
          <div ref={scrollEndRef} />
        </div>

        {/* Composer */}
        <form
          onSubmit={handleSubmit}
          className="border-t border-[rgba(148,163,184,0.12)] bg-[#111827]/70 p-4"
        >
          {switchConflict && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#F59E0B]/45 bg-[#F59E0B]/10 px-3 py-2 text-xs text-[#FCD34D]">
              <span>{switchConflict.message}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSwitchConflict(null)}
                  className="rounded border border-[#F59E0B]/40 px-2.5 py-1 text-[#FCD34D]"
                >
                  Keep cart
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleSuggestedDishAction(switchConflict.dish, switchConflict.openPreviewAfter, true)
                  }
                  className="rounded bg-[#F59E0B] px-2.5 py-1 font-semibold text-[#0B0F19]"
                >
                  Replace & add
                </button>
              </div>
            </div>
          )}

          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={streaming}
                onClick={() =>
                  sendPrompt(
                    `Suggest top-rated safe ${
                      activeGroup ? activeGroup.combinedDiet : user.diet
                    } dishes I can order right now in ${user.city}${
                      user.budget !== null ? ` under ₹${user.budget}` : ''
                    }`
                  )
                }
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#7C3AED]/40 bg-[#7C3AED]/10 px-2.5 py-1 text-[11px] font-medium text-[#C4B5FD] transition hover:bg-[#7C3AED]/20 disabled:opacity-45"
              >
                <Sparkles className="h-3 w-3" />
                Suggest food for me
              </button>
              <button
                type="button"
                disabled={streaming}
                onClick={() =>
                  sendPrompt(`Suggest something mild and quick under ₹400 in ${user.city}`)
                }
                className="whitespace-nowrap rounded-lg border border-[rgba(148,163,184,0.16)] bg-[#0B0F19] px-2.5 py-1 text-[11px] text-[#94A3B8] transition hover:text-[#F1F5F9] disabled:opacity-45"
              >
                Quick & mild under ₹400
              </button>
            </div>
            {statusNote && streaming && (
              <div className="font-mono-num text-[11px] text-[#A78BFA]">{statusNote}</div>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={streaming}
              placeholder={
                activeGroup
                  ? `Ask Genie for ${activeGroup.name} (combined safety active)...`
                  : `Order in ${user.city} (e.g. spicy ${user.diet} dinner under ₹500)...`
              }
              className="flex-1 rounded-xl border border-[rgba(148,163,184,0.2)] bg-[#0B0F19] px-4 py-3 text-sm text-[#F1F5F9] placeholder-[#64748B] focus:border-[#7C3AED] focus:outline-none disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={!input.trim() || streaming}
              className="inline-flex h-[46px] shrink-0 items-center gap-2 whitespace-nowrap rounded-xl bg-[#7C3AED] px-4 text-sm font-semibold text-white transition hover:bg-[#6D28D9] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Send className="h-4 w-4" />
              Send
            </button>
          </div>
        </form>
      </div>

      {/* Right Context Rail: Active Safety Rules + Preference Memory + Live Cart */}
      <aside className="hidden min-h-0 flex-col space-y-5 overflow-y-auto bg-[#0B0F19] p-5 lg:col-span-4 lg:flex">
        {/* Safety Rules */}
        <section className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#10B981]">
              <ShieldCheck className="h-4 w-4" />
              Active Safety Rules
            </div>
            <button
              onClick={onNavigateProfile}
              className="text-xs text-[#A78BFA] hover:text-[#C4B5FD]"
            >
              Edit
            </button>
          </div>
          <dl className="mt-3 space-y-2 text-xs">
            <div className="flex justify-between">
              <dt className="text-[#64748B]">City</dt>
              <dd className="font-medium text-[#F1F5F9]">{user.city}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[#64748B]">Diet</dt>
              <dd className="font-medium uppercase text-[#F1F5F9]">
                {activeGroup ? activeGroup.combinedDiet : user.diet}
                {activeGroup ? ' (group)' : ''}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-[#64748B]">Blocked allergens</dt>
              <dd className="text-right font-medium text-[#FCA5A5]">
                {(activeGroup ? activeGroup.combinedAllergens : user.allergens).length > 0
                  ? (activeGroup ? activeGroup.combinedAllergens : user.allergens).join(', ')
                  : 'None'}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[#64748B]">Budget target</dt>
              <dd className="font-mono-num text-[#F1F5F9]">
                {user.budget !== null ? `₹${user.budget}` : 'Unset'}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[#64748B]">OrderGuard threshold</dt>
              <dd className="font-mono-num text-[#F59E0B]">₹2,000 re-confirm</dd>
            </div>
          </dl>
        </section>

        {/* Conversational Preference Memory */}
        <section className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
            Remembered Preferences
          </div>
          {user.preferences.favoriteCuisines.length === 0 &&
          user.preferences.maxSpiceLevel === null &&
          user.preferences.preferredDeliveryTime === null &&
          user.preferences.notes.length === 0 ? (
            <p className="mt-2.5 text-xs text-[#64748B]">
              As you chat, Genie automatically remembers favorite cuisines, spice limits, delivery targets, and notes here.
            </p>
          ) : (
            <div className="mt-3 space-y-2 text-xs text-[#CBD5E1]">
              {user.preferences.favoriteCuisines.length > 0 && (
                <div>
                  <span className="text-[#64748B]">Cuisines: </span>
                  {user.preferences.favoriteCuisines.join(', ')}
                </div>
              )}
              {user.preferences.maxSpiceLevel !== null && (
                <div>
                  <span className="text-[#64748B]">Max spice: </span>
                  <span className="font-mono-num">{user.preferences.maxSpiceLevel}/5</span>
                </div>
              )}
              {user.preferences.preferredDeliveryTime !== null && (
                <div>
                  <span className="text-[#64748B]">Target ETA: </span>
                  <span className="font-mono-num">≤{user.preferences.preferredDeliveryTime} min</span>
                </div>
              )}
              {user.preferences.notes.length > 0 && (
                <ul className="space-y-1 border-t border-[rgba(148,163,184,0.12)] pt-2 text-[#94A3B8]">
                  {user.preferences.notes.map((n, i) => (
                    <li key={i}>• {n}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>

        {/* Live SmartCart */}
        <section className="flex-1 rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
              {activeGroup ? 'Group Cart' : 'SmartCart'}
            </span>
            {cart && (
              <span className="font-mono-num text-[11px] text-[#64748B]">
                v{cart.version}
              </span>
            )}
          </div>

          {!cart || cart.items.length === 0 ? (
            <p className="mt-4 text-xs text-[#64748B]">
              Cart is empty. Ask Genie to recommend safe dishes or add items from Discovery.
            </p>
          ) : (
            <div className="mt-3 space-y-3">
              <div className="text-xs font-medium text-[#A78BFA]">{cart.restaurantName}</div>
              <div className="space-y-2 border-b border-[rgba(148,163,184,0.12)] pb-3">
                {cart.items.map((item) => (
                  <div key={item.itemId} className="flex items-center justify-between text-xs">
                    <span className="truncate pr-2 text-[#E2E8F0]">
                      {item.quantity}× {item.dishName}
                    </span>
                    <span className="font-mono-num shrink-0 text-[#CBD5E1]">₹{item.lineTotal}</span>
                  </div>
                ))}
              </div>
              <div className="space-y-1 text-xs">
                <div className="flex justify-between font-semibold text-[#F1F5F9]">
                  <span>Total</span>
                  <span className="font-mono-num">₹{cart.totals.grandTotal}</span>
                </div>
                {cart.eta && (
                  <div className="flex justify-between text-[#94A3B8]">
                    <span>Estimated ETA</span>
                    <span className="font-mono-num">~{cart.eta.totalMinutes} min</span>
                  </div>
                )}
              </div>
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={onOpenCartDrawer}
                  className="flex-1 whitespace-nowrap rounded-lg border border-[rgba(148,163,184,0.2)] py-2 text-xs font-medium text-[#CBD5E1] transition hover:bg-[#172033]"
                >
                  Edit Cart
                </button>
                <button
                  type="button"
                  onClick={onRequestPreviewFromCart}
                  className="flex-1 whitespace-nowrap rounded-lg bg-[#7C3AED] py-2 text-xs font-semibold text-white transition hover:bg-[#6D28D9]"
                >
                  Preview Order
                </button>
              </div>
            </div>
          )}
        </section>
      </aside>
    </div>
  );
}
