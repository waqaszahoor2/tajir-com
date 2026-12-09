import { DEMO_STORE } from '../data/demo';
import type { SalesRow } from '../services/sessionStore';
import { rs0 } from '../services/sessionStore';

export interface ReceiptSale extends SalesRow {
  /** True only when the sale was saved to the backend (POS session sales). */
  savedToBackend?: boolean;
  /** Cash handed over (Cash sales only) — shown with the change due. */
  cashReceived?: number;
  changeDue?: number;
}

/**
 * Sale receipt modal — the v18 `#receiptModal` / `openSlReceipt` markup
 * (store name, receipt number + time, customer / items, payment / status,
 * grand total, Close button), extended with the line items when the sale
 * was completed through this POS, and a clear note about whether the sale
 * was saved to the backend or only locally for this session.
 *
 * v18's receipt header literally read "Green Mart Store" while the rest of
 * the app calls the shop Al-Noor General Store; the demo store name is
 * used here instead.
 */
export default function SalesReceiptModal({
  sale,
  onClose,
}: {
  sale: ReceiptSale | null;
  onClose: () => void;
}) {
  if (!sale) return null;
  return (
    <div
      className="modal-back show"
      id="receiptModal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="receiptTitle"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card receipt" id="receiptBody">
        <h4 id="receiptTitle">{DEMO_STORE.name}</h4>
        <p className="rsub">
          Receipt #{sale.inv} · {sale.time}
        </p>
        <div className="rline">
          <div>
            Customer<span>{sale.customer}</span>
          </div>
          <b>
            {sale.items} {sale.items === 1 ? 'item' : 'items'}
          </b>
        </div>
        <div className="rline">
          <div>
            Payment<span>{sale.payment}</span>
          </div>
          <b>{sale.status}</b>
        </div>
        {sale.lines?.map((line) => (
          <div className="rline" key={`${line.productKey ?? line.name}`}>
            <div>
              {line.name}
              <span>
                {line.qty} × {line.price === null ? '—' : rs0(line.price)}
              </span>
            </div>
            <b>{line.price === null ? '—' : rs0(line.qty * line.price)}</b>
          </div>
        ))}
        <div className="rtot grand">
          <span>Total</span>
          <span>{rs0(sale.total)}</span>
        </div>
        {sale.cashReceived !== undefined && (
          <div className="rline">
            <div>
              Cash received<span>{rs0(sale.cashReceived)}</span>
            </div>
            <b>{sale.changeDue !== undefined ? rs0(sale.changeDue) : '—'}</b>
          </div>
        )}
        {sale.savedToBackend === true && (
          <p className="hint" style={{ marginTop: 10 }}>
            Saved to the backend.
          </p>
        )}
        {sale.savedToBackend === false && (
          <p className="hint" style={{ marginTop: 10 }}>
            Saved locally for this session (demo) — not sent to the backend.
          </p>
        )}
        <div style={{ marginTop: 14 }}>
          <button
            type="button"
            className="btn btn-primary"
            id="slRcClose"
            style={{ width: '100%' }}
            onClick={onClose}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
