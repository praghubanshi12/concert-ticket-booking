import { useId } from "react";
import { formatUsd } from "../format";
import { totalCents, type LineItem } from "../selection";
import { TIER_NAMES } from "../types";

// Line items and total: shown on the order page, the payment step and after a failed payment.
export function OrderLines(props: { items: readonly LineItem[] }) {
  return (
    <>
      {props.items.length === 0 ? (
        <p className="muted">No tickets selected.</p>
      ) : (
        <ul className="line-items">
          {props.items.map((item) => (
            <li key={item.tier}>
              <span>
                {item.quantity} × {TIER_NAMES[item.tier]}
              </span>
              <span className="amount">{formatUsd(item.subtotalCents)}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="total-row">
        <span>Total</span>
        <span className="amount">{formatUsd(totalCents(props.items))}</span>
      </p>
    </>
  );
}

export function BookingSummary(props: {
  items: readonly LineItem[];
  onContinue(): void;
}) {
  const headingId = useId();
  const reasonId = useId();
  const nothingSelected = props.items.length === 0;

  return (
    <section className="box summary" aria-labelledby={headingId}>
      <h2 id={headingId}>Your order</h2>
      <OrderLines items={props.items} />
      <button
        type="button"
        className="primary"
        disabled={nothingSelected}
        aria-describedby={nothingSelected ? reasonId : undefined}
        onClick={props.onContinue}
      >
        Continue to payment
      </button>
      {nothingSelected && (
        <p id={reasonId} className="muted small">
          Choose at least one ticket to continue.
        </p>
      )}
    </section>
  );
}
