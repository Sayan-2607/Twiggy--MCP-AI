import { AlertTriangle, Clock, ShieldCheck, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { OrderPreviewDTO } from '../shared/types';

interface OrderGuardModalProps {
  preview: OrderPreviewDTO;
  onConfirm: (opts: { confirmationId: string; highValueConfirmed: boolean; paymentMode: 'COD' | 'UPI_DEMO' | 'CARD_DEMO' }) => Promise<void>;
  onClose: () => void;
  submitting: boolean;
}

export function OrderGuardModal({ preview, onConfirm, onClose, submitting }: OrderGuardModalProps) {
  const [highValueAck, setHighValueAck] = useState(false);
  const [paymentMode, setPaymentMode] = useState<'COD' | 'UPI_DEMO' | 'CARD_DEMO'>('COD');
  const [secondsLeft, setSecondsLeft] = useState(() =>
    Math.max(0, Math.floor((new Date(preview.expiresAt).getTime() - Date.now()) / 1000))
  );

  useEffect(() => {
    const id = setInterval(() => {
      const rem = Math.max(0, Math.floor((new Date(preview.expiresAt).getTime() - Date.now()) / 1000));
      setSecondsLeft(rem);
    }, 1000);
    return () => clearInterval(id);
  }, [preview.expiresAt]);

  const expired = secondsLeft <= 0;
  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const secs = String(secondsLeft % 60).padStart(2, '0');
  const canConfirm = !expired && !submitting && (!preview.requiresHighValueConfirm || highValueAck);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-xl border border-[rgba(148,163,184,0.22)] bg-[#111827] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[rgba(148,163,184,0.14)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-[#10B981]" />
            <div>
              <h2 className="font-display text-lg font-semibold text-[#F1F5F9]">OrderGuard Confirmation</h2>
              <p className="text-xs text-[#94A3B8]">
                Single-use locked preview · {preview.restaurantName}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#94A3B8] transition hover:bg-[#172033] hover:text-[#F1F5F9]"
            aria-label="Close preview"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[65vh] space-y-4 overflow-y-auto px-5 py-4">
          <div className="flex items-center justify-between rounded-lg border border-[rgba(148,163,184,0.14)] bg-[#0B0F19] px-3.5 py-2.5 text-xs">
            <div className="flex items-center gap-2 text-[#94A3B8]">
              <Clock className="h-3.5 w-3.5 text-[#A78BFA]" />
              <span>Preview expiry</span>
            </div>
            <span className={`font-mono-num font-semibold ${expired ? 'text-[#EF4444]' : secondsLeft < 60 ? 'text-[#F59E0B]' : 'text-[#10B981]'}`}>
              {expired ? 'EXPIRED' : `${mins}:${secs}`}
            </span>
          </div>

          {preview.safetyWarnings.length > 0 && (
            <div className="space-y-1.5 rounded-lg border border-[#F59E0B]/35 bg-[#F59E0B]/10 p-3 text-xs text-[#FCD34D]">
              {preview.safetyWarnings.map((w, idx) => (
                <div key={idx} className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#F59E0B]" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-2 border-b border-[rgba(148,163,184,0.14)] pb-3">
            <div className="text-xs font-medium uppercase tracking-wider text-[#64748B]">Items ({preview.totals.itemCount})</div>
            {preview.items.map((item) => (
              <div key={item.itemId} className="flex items-center justify-between text-sm">
                <div className="min-w-0 pr-3">
                  <span className="font-medium text-[#F1F5F9]">{item.quantity}× {item.dishName}</span>
                  <span className="ml-2 text-xs text-[#64748B]">{item.addedByName}</span>
                </div>
                <span className="font-mono-num shrink-0 text-[#F1F5F9]">₹{item.lineTotal}</span>
              </div>
            ))}
          </div>

          <div className="space-y-1.5 text-sm">
            <div className="flex justify-between text-[#94A3B8]">
              <span>Subtotal</span>
              <span className="font-mono-num">₹{preview.totals.subtotal}</span>
            </div>
            <div className="flex justify-between text-[#94A3B8]">
              <span>GST (5%)</span>
              <span className="font-mono-num">₹{preview.totals.gstTax}</span>
            </div>
            <div className="flex justify-between text-[#94A3B8]">
              <span>Delivery fee</span>
              <span className="font-mono-num">{preview.totals.deliveryFee === 0 ? 'FREE' : `₹${preview.totals.deliveryFee}`}</span>
            </div>
            <div className="flex justify-between text-[#94A3B8]">
              <span>Packaging</span>
              <span className="font-mono-num">₹{preview.totals.packagingFee}</span>
            </div>
            <div className="flex justify-between border-t border-[rgba(148,163,184,0.14)] pt-2 font-semibold text-[#F1F5F9]">
              <span>Grand Total</span>
              <span className="font-mono-num text-base">₹{preview.totals.grandTotal}</span>
            </div>
          </div>

          <div className="rounded-lg border border-[rgba(148,163,184,0.14)] bg-[#0B0F19] p-3 text-xs text-[#94A3B8]">
            <div className="flex justify-between">
              <span>Verified Delivery Address</span>
              <span className="font-mono-num text-[#F1F5F9]">ETA ~{preview.eta.totalMinutes} min</span>
            </div>
            <p className="mt-1 text-[#F1F5F9]">{preview.deliveryAddress}</p>
            <p className="mt-1.5 text-[11px] text-[#64748B]">{preview.eta.assumptions}</p>
          </div>

          <div className="space-y-2">
            <span className="text-xs font-medium uppercase tracking-wider text-[#64748B]">Payment Method</span>
            <div className="grid grid-cols-3 gap-2">
              {([
                { id: 'COD', label: 'Cash on Delivery' },
                { id: 'UPI_DEMO', label: 'UPI' },
                { id: 'CARD_DEMO', label: 'Card' },
              ] as const).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setPaymentMode(m.id)}
                  className={`rounded-lg border px-2.5 py-2 text-xs font-medium transition ${
                    paymentMode === m.id
                      ? 'border-[#7C3AED] bg-[#7C3AED]/15 text-[#F1F5F9]'
                      : 'border-[rgba(148,163,184,0.14)] bg-[#0B0F19] text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {preview.requiresHighValueConfirm && (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-3 text-xs text-[#FCD34D]">
              <input
                type="checkbox"
                checked={highValueAck}
                onChange={(e) => setHighValueAck(e.target.checked)}
                className="mt-0.5 accent-[#F59E0B]"
              />
              <span>
                I explicitly confirm placing this high-value order totaling <strong className="font-mono-num">₹{preview.totals.grandTotal}</strong> (above ₹2,000 threshold).
              </span>
            </label>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-[rgba(148,163,184,0.14)] px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="whitespace-nowrap rounded-lg border border-[rgba(148,163,184,0.2)] px-4 py-2 text-sm font-medium text-[#94A3B8] transition hover:bg-[#172033] hover:text-[#F1F5F9]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canConfirm}
            onClick={() =>
              onConfirm({
                confirmationId: preview.confirmationId,
                highValueConfirmed: highValueAck || !preview.requiresHighValueConfirm,
                paymentMode,
              })
            }
            className="whitespace-nowrap rounded-lg bg-[#7C3AED] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#6D28D9] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {submitting ? 'Placing Order...' : `Confirm & Place ₹${preview.totals.grandTotal}`}
          </button>
        </div>
      </div>
    </div>
  );
}
