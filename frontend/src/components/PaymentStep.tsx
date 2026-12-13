import { useId } from "react";
import type { LineItem, LoweredTier } from "../selection";
import { OrderLines } from "./BookingSummary";
import { OrderChangedNotice } from "./OrderChangedNotice";

// Payment is simulated (the assignment asks for success and failure only), so the buyer
// picks the result. Nothing is held yet: the server claims the tickets when Pay is pressed.
export function PaymentStep(props: {
  items: readonly LineItem[];
  // Tiers that availability polls cut below the buyer's choice while on this step.
  changes: readonly LoweredTier[];
  // Tickets the buyer chose, and how many of them are still available.
  chosenCount: number;
  remainingCount: number;
  onAcceptChanges(): void;
  onPay(simulateFailure: boolean): void;
  onBack(): void;
}) {
  const orderId = useId();
  const paymentId = useId();
  const blockedId = useId();
  const nothingLeft = props.items.length === 0;
  // Paying is blocked until the buyer accepts a lowered order: nobody should pay for a
  // different quantity than the one they agreed to.
  const mustConfirm = props.changes.length > 0;

  return (
    <div className="step">
      <h2>Payment</h2>
      {mustConfirm ? (
        <OrderChangedNotice
          changes={props.changes}
          chosenCount={props.chosenCount}
          remainingCount={props.remainingCount}
          actions={{
            onAccept: props.onAcceptChanges,
            onChangeOrder: props.onBack,
          }}
        />
      ) : (
        <p className="box info">
          Your tickets are reserved the moment you pay. If another buyer gets
          them first, we will tell you and you will not be charged.
        </p>
      )}

      <section className="box" aria-labelledby={orderId}>
        <h3 id={orderId}>Your order</h3>
        <OrderLines items={props.items} />
      </section>

      {/* Everything sold out: the notice above says so and links back to the order. */}
      {!nothingLeft && (
        <section className="box pay-options" aria-labelledby={paymentId}>
          <h3 id={paymentId}>Simulated payment</h3>
          <p>
            No real money is charged and no card details are needed. Choose a
            result.
          </p>
          {mustConfirm && (
            <p id={blockedId} className="blocked-reason">
              Confirm the updated order above before you pay.
            </p>
          )}
          <button
            type="button"
            className="primary"
            disabled={mustConfirm}
            aria-describedby={mustConfirm ? blockedId : undefined}
            onClick={() => props.onPay(false)}
          >
            Simulate successful payment
          </button>
          <button
            type="button"
            disabled={mustConfirm}
            aria-describedby={mustConfirm ? blockedId : undefined}
            onClick={() => props.onPay(true)}
          >
            Simulate failed payment
          </button>
        </section>
      )}

      <button type="button" className="link" onClick={props.onBack}>
        Back to my order
      </button>
    </div>
  );
}
