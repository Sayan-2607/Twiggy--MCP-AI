import { CheckCircle2, Clock, FastForward, Package, Radio, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { OrderDTO, OrderStatus } from '../shared/types';

const STAGES: OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

const STAGE_LABELS: Record<OrderStatus, string> = {
  PLACED: 'Placed',
  ACCEPTED: 'Accepted',
  PREPARING: 'Preparing',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};

interface OrdersViewProps {
  orders: OrderDTO[];
  selectedOrderId: string | null;
  onSelectOrder: (id: string) => void;
  onOrdersUpdated: (order: OrderDTO) => void;
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export function OrdersView({
  orders,
  selectedOrderId,
  onSelectOrder,
  onOrdersUpdated,
  onToast,
}: OrdersViewProps) {
  const [sseConnected, setSseConnected] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const activeOrder = orders.find((o) => o.id === selectedOrderId) ?? orders[0] ?? null;

  useEffect(() => {
    if (!activeOrder) return;
    setSseConnected(false);
    const unsub = api.subscribeOrderStream(
      activeOrder.id,
      (snapshot) => onOrdersUpdated(snapshot),
      (_event, updated) => onOrdersUpdated(updated),
      (connected) => setSseConnected(connected)
    );
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeOrder?.id]);

  async function handleAdvance(orderId: string) {
    setBusyId(orderId);
    try {
      const updated = await api.advanceOrder(orderId);
      onOrdersUpdated(updated);
      onToast(`Simulated stage transition → ${updated.status}.`, 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not advance order.', 'error');
    } finally {
      setBusyId(null);
    }
  }

  async function handleCancel(orderId: string) {
    setBusyId(orderId);
    try {
      const updated = await api.cancelOrder(orderId, 'Cancelled via order tracker');
      onOrdersUpdated(updated);
      onToast(`Order ${orderId} cancelled.`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Cancellation not permitted.', 'error');
    } finally {
      setBusyId(null);
    }
  }

  if (orders.length === 0) {
    return (
      <div className="mx-auto max-w-5xl p-6">
        <h1 className="font-display text-3xl font-bold text-[#F1F5F9]">Orders & Live Tracking</h1>
        <div className="mt-6 rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-12 text-center">
          <Package className="mx-auto h-8 w-8 text-[#64748B]" />
          <p className="mt-3 text-sm font-medium text-[#E2E8F0]">No orders placed yet</p>
          <p className="mt-1 text-xs text-[#94A3B8]">
            Once you confirm an OrderGuard preview, its live SSE timeline and lifecycle simulator appear here.
          </p>
        </div>
      </div>
    );
  }

  const activeStageIdx = activeOrder ? STAGES.indexOf(activeOrder.status) : -1;

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight text-[#F1F5F9]">
          Orders & Live Tracking
        </h1>
        <p className="mt-1 text-sm text-[#94A3B8]">
          Real-time Server-Sent Events timeline with order lifecycle simulator and cancellation rules.
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Order History List */}
        <div className="space-y-2.5 lg:col-span-4">
          {orders.map((order) => {
            const active = activeOrder?.id === order.id;
            return (
              <button
                key={order.id}
                onClick={() => onSelectOrder(order.id)}
                className={`w-full rounded-xl border p-4 text-left transition ${
                  active
                    ? 'border-[#7C3AED] bg-[#7C3AED]/10'
                    : 'border-[rgba(148,163,184,0.14)] bg-[#111827] hover:bg-[#172033]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-num text-[11px] text-[#94A3B8]">{order.id}</span>
                  <span
                    className={`font-mono-num text-[11px] font-medium ${
                      order.status === 'DELIVERED'
                        ? 'text-[#10B981]'
                        : order.status === 'CANCELLED'
                          ? 'text-[#EF4444]'
                          : 'text-[#A78BFA]'
                    }`}
                  >
                    {STAGE_LABELS[order.status]}
                  </span>
                </div>
                <div className="mt-1 font-display text-base font-semibold text-[#F1F5F9]">
                  {order.restaurantName}
                </div>
                <div className="mt-1 flex items-center justify-between text-xs text-[#94A3B8]">
                  <span>{order.totals.itemCount} items</span>
                  <span className="font-mono-num font-medium text-[#E2E8F0]">₹{order.totals.grandTotal}</span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Live Tracking Panel */}
        {activeOrder && (
          <div className="space-y-5 lg:col-span-8">
            <section className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[rgba(148,163,184,0.12)] pb-4">
                <div>
                  <div className="flex items-center gap-2.5">
                    <h2 className="font-display text-xl font-semibold text-[#F1F5F9]">
                      {activeOrder.restaurantName}
                    </h2>
                    <span className="inline-flex items-center gap-1 rounded-md border border-[rgba(148,163,184,0.16)] bg-[#0B0F19] px-2 py-0.5 font-mono-num text-[11px] text-[#94A3B8]">
                      <Radio className={`h-3 w-3 ${sseConnected ? 'text-[#10B981]' : 'text-[#64748B]'}`} />
                      {sseConnected ? 'Live SSE' : 'Reconnecting'}
                    </span>
                  </div>
                  <p className="mt-1 font-mono-num text-xs text-[#94A3B8]">
                    {activeOrder.id} · {activeOrder.deliveryAddress}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {activeOrder.status !== 'DELIVERED' && activeOrder.status !== 'CANCELLED' && (
                    <button
                      onClick={() => handleAdvance(activeOrder.id)}
                      disabled={busyId === activeOrder.id}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#7C3AED] px-3 py-2 text-xs font-semibold text-white hover:bg-[#6D28D9] disabled:opacity-50"
                    >
                      <FastForward className="h-3.5 w-3.5" />
                      Simulate Next Stage
                    </button>
                  )}
                  <button
                    onClick={() => handleCancel(activeOrder.id)}
                    disabled={!activeOrder.cancellable || busyId === activeOrder.id}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-2 text-xs font-medium text-[#FCA5A5] transition hover:bg-[#EF4444]/20 disabled:cursor-not-allowed disabled:opacity-40"
                    title={activeOrder.cancellable ? 'Cancel before preparation starts' : 'Cancellation locked after preparation begins'}
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    Cancel Order
                  </button>
                </div>
              </div>

              {/* Lifecycle Stepper */}
              {activeOrder.status === 'CANCELLED' ? (
                <div className="mt-5 rounded-lg border border-[#EF4444]/35 bg-[#EF4444]/10 p-3.5 text-xs text-[#FCA5A5]">
                  This order was cancelled. {activeOrder.cancelReason ? `Reason: ${activeOrder.cancelReason}` : ''}
                </div>
              ) : (
                <div className="mt-6 grid grid-cols-5 gap-2">
                  {STAGES.map((stage, idx) => {
                    const done = idx <= activeStageIdx;
                    return (
                      <div key={stage} className="space-y-2">
                        <div className={`h-1.5 rounded-full ${done ? 'bg-[#10B981]' : 'bg-[#1E293B]'}`} />
                        <div className={`flex items-center gap-1 text-[11px] font-medium ${done ? 'text-[#F1F5F9]' : 'text-[#64748B]'}`}>
                          {done ? <CheckCircle2 className="h-3 w-3 shrink-0 text-[#10B981]" /> : null}
                          <span className="truncate">{STAGE_LABELS[stage]}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* ETA & Items */}
              <div className="mt-6 grid gap-4 border-t border-[rgba(148,163,184,0.12)] pt-4 md:grid-cols-2">
                <div>
                  <div className="mb-2 text-xs font-medium uppercase tracking-wider text-[#64748B]">
                    Order Summary
                  </div>
                  <div className="space-y-1.5 text-xs">
                    {activeOrder.items.map((item) => (
                      <div key={item.itemId} className="flex justify-between text-[#CBD5E1]">
                        <span>{item.quantity}× {item.dishName}</span>
                        <span className="font-mono-num">₹{item.lineTotal}</span>
                      </div>
                    ))}
                    <div className="flex justify-between border-t border-[rgba(148,163,184,0.12)] pt-2 font-semibold text-[#F1F5F9]">
                      <span>Total ({activeOrder.paymentMode})</span>
                      <span className="font-mono-num">₹{activeOrder.totals.grandTotal}</span>
                    </div>
                  </div>
                </div>
                <div className="rounded-lg border border-[rgba(148,163,184,0.12)] bg-[#0B0F19] p-3 text-xs">
                  <div className="flex items-center justify-between text-[#94A3B8]">
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-[#A78BFA]" />
                      ETA Breakdown
                    </span>
                    <span className="font-mono-num font-semibold text-[#F1F5F9]">
                      ~{activeOrder.eta.totalMinutes} min
                    </span>
                  </div>
                  <p className="mt-2 leading-relaxed text-[#64748B]">
                    {activeOrder.eta.assumptions}
                  </p>
                </div>
              </div>
            </section>

            {/* Event Audit Log */}
            <section className="rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#111827] p-5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
                Order Event Audit Log
              </h3>
              <div className="mt-3 space-y-2">
                {activeOrder.events.slice().reverse().map((ev) => (
                  <div
                    key={ev.id}
                    className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(148,163,184,0.08)] py-2 text-xs last:border-b-0"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-mono-num font-medium text-[#A78BFA]">{ev.status}</span>
                      <span className="text-[#E2E8F0]">{ev.message}</span>
                    </div>
                    <span className="font-mono-num text-[11px] text-[#64748B]">
                      {new Date(ev.timestamp).toLocaleTimeString()} · {ev.actor}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
