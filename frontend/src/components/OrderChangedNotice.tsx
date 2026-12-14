import { formatTicketCount as tickets } from "../format";
import type { LoweredTier } from "../selection";
import { TIER_NAMES } from "../types";

function describe(change: LoweredTier): string {
  const name = TIER_NAMES[change.tier];
  const gone = change.chosen - change.available;
  return change.available === 0
    ? `${name}: all ${change.chosen} you selected are sold out.`
    : `${name}: ${gone} of the ${change.chosen} you selected ${gone === 1 ? "is" : "are"} sold out, ${change.available} left.`;
}

// Shown when other buyers took tickets the buyer had chosen. The order is only lowered
// within a tier, never moved to another one; that choice is left to the buyer.
export function OrderChangedNotice(props: {
  changes: readonly LoweredTier[];
  // Tickets the buyer chose across all tiers, and how many of them are still available.
  chosenCount: number;
  remainingCount: number;
  // Payment step only: accept the lowered order or go back and change it.
  actions?: { onAccept(): void; onChangeOrder(): void };
}) {
  const { chosenCount, remainingCount } = props;
  const soldOutCount = chosenCount - remainingCount;
  const allGone = remainingCount === 0;
  const { actions } = props;
  const onPaymentStep = actions !== undefined;

  return (
    <div className="box notice" role="alert">
      <strong>Your order changed</strong>
      <p>
        {allGone
          ? `All ${tickets(chosenCount)} you selected ${chosenCount === 1 ? "is" : "are"} sold out.`
          : `Of the ${tickets(chosenCount)} you selected, ${soldOutCount} ${soldOutCount === 1 ? "is" : "are"} sold out.`}{" "}
        Other buyers booked them first.
      </p>
      <ul>
        {props.changes.map((change) => (
          <li key={change.tier}>{describe(change)}</li>
        ))}
      </ul>
      {allGone ? (
        <p>
          {onPaymentStep
            ? "There is nothing left to pay for. Go back to your order to choose a different tier."
            : "Choose a different tier below."}
        </p>
      ) : (
        <p>
          {onPaymentStep
            ? `You can continue with the remaining ${tickets(remainingCount)}, or go back to your order to change tier.`
            : `We lowered your order to the remaining ${tickets(remainingCount)}. You can also choose a different tier below.`}
        </p>
      )}
      {actions && (
        <div className="notice-actions">
          {!allGone && (
            <button
              type="button"
              className="primary"
              onClick={actions.onAccept}
            >
              Continue with {tickets(remainingCount)}
            </button>
          )}
          <button
            type="button"
            className="link"
            onClick={actions.onChangeOrder}
          >
            {allGone ? "Back to my order" : "Change tier"}
          </button>
        </div>
      )}
    </div>
  );
}
