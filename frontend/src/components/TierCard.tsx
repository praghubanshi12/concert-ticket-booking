import { useId } from "react";
import { MAX_QUANTITY_PER_TIER } from "../config";
import { formatUsd } from "../format";
import { TIER_NAMES, type TierAvailability } from "../types";

// Below this, the count reads "N left" to signal scarcity.
const FEW_LEFT = 5;

export function TierCard(props: {
  tier: TierAvailability;
  // What the buyer sees and would submit: never more than is left.
  quantity: number;
  // What the buyer chose; above `quantity` when other buyers took tickets since.
  chosen: number;
  onChange(delta: 1 | -1): void;
}) {
  const { tier, quantity } = props;
  const name = TIER_NAMES[tier.tier];
  const headingId = useId();
  const soldOut = tier.available === 0;
  const lowered = props.chosen > quantity;
  const max = Math.min(tier.available, MAX_QUANTITY_PER_TIER);
  const count = soldOut
    ? "Sold out"
    : tier.available <= FEW_LEFT
      ? `${tier.available} left`
      : `${tier.available} available`;

  return (
    <article
      className={["tier-card", soldOut && "sold-out", lowered && "changed"]
        .filter(Boolean)
        .join(" ")}
      aria-labelledby={headingId}
    >
      <div className="tier-row">
        <div className="tier-name">
          <h3 id={headingId}>{name}</h3>
          <div>{formatUsd(tier.priceCents)} each</div>
        </div>
        <div className="tier-count">{count}</div>
        <div className="stepper">
          <button
            type="button"
            aria-label={`Decrease ${name} quantity`}
            disabled={quantity <= 0}
            onClick={() => props.onChange(-1)}
          >
            −
          </button>
          <output aria-live="polite" aria-label={`${name} quantity`}>
            {quantity}
          </output>
          <button
            type="button"
            aria-label={`Increase ${name} quantity`}
            disabled={quantity >= max}
            onClick={() => props.onChange(1)}
          >
            +
          </button>
        </div>
      </div>
      {lowered && (
        <p className="lowered">
          You chose {props.chosen}. Only {tier.available} left, so we lowered it
          to {quantity}.
        </p>
      )}
      {!soldOut && (
        <details>
          <summary>
            {tier.available === 1
              ? "View the 1 available ticket"
              : `View all ${tier.available} available tickets`}
          </summary>
          <p className="muted small">
            We assign the first available tickets when you book.
          </p>
          <ul className="labels">
            {tier.tickets.map((ticket) => (
              <li key={ticket.label}>{ticket.label}</li>
            ))}
          </ul>
        </details>
      )}
    </article>
  );
}
