import { useState, type ReactNode } from "react";
import {
  useCreateBooking,
  type SettledAttempt,
} from "../hooks/useCreateBooking";
import { MAX_QUANTITY_PER_TIER } from "../config";
import { useTickets } from "../hooks/useTickets";
import {
  clampToAvailable,
  emptySelection,
  lineItems,
  loweredTiers,
  ticketCount,
  toBookingBody,
  type Selection,
} from "../selection";
import type { Concert, TierId } from "../types";
import { BookingResult, OrderErrorNotice } from "./BookingResult";
import { BookingSummary } from "./BookingSummary";
import { OrderChangedNotice } from "./OrderChangedNotice";
import { PaymentStep } from "./PaymentStep";
import { RetryButton } from "./RetryButton";
import { TierCard } from "./TierCard";

type Step = "order" | "payment";

// Rendered with key `${concertId}:${userId}`: a switch remounts it, which clears the
// selection, the step, the attempt and the idempotency key in one go.
//
// The steps are views of one page, not routes: while a booking is in flight its key lives
// in memory, and a reload or Back must not be able to resend or lose it.
export function BookingPanel(props: {
  concert: Concert;
  userId: string;
  onBookingsChanged(): void;
  onBusyChange(busy: boolean): void;
  // My bookings, shown on the order page only.
  children: ReactNode;
}) {
  const tickets = useTickets(props.concert.id);
  const [selection, setSelection] = useState<Selection>(emptySelection);
  const [step, setStep] = useState<Step>("order");
  const { refetch } = tickets;
  const { onBookingsChanged } = props;

  // Uses only stable functions, so a copy captured before a wait is never stale.
  const onSettled = (outcome: SettledAttempt) => {
    if (outcome.kind === "booked") setSelection(emptySelection());
    // Fewer tickets left or the hold lapsed: the buyer fixes it on the order page, where
    // the refetched counts lower the selection by themselves.
    if (outcome.kind === "rejected") setStep("order");
    // Any answer can change counts or add a row to My bookings (a failed payment too).
    refetch();
    onBookingsChanged();
  };
  const booking = useCreateBooking(props.concert.id, props.userId, {
    onSettled,
    onBusyChange: props.onBusyChange,
  });
  const { attempt } = booking;

  // Before the first load the list is empty, so nothing can be selected or paid for.
  const tiers = tickets.data ?? [];
  // What the buyer sees and submits never exceeds the latest counts.
  const shown = clampToAvailable(selection, tiers);
  const items = lineItems(shown, tiers);
  const changes = loweredTiers(selection, shown);
  const counts = {
    chosenCount: ticketCount(selection),
    remainingCount: ticketCount(shown),
  };

  const goTo = (next: Step) => {
    booking.reset();
    setStep(next);
  };

  const changeQuantity = (tier: TierId, delta: 1 | -1) => {
    booking.reset();
    // From `shown`, so + and − always move the number the buyer sees.
    setSelection((current) => ({
      ...clampToAvailable(current, tiers),
      [tier]: shown[tier] + delta,
    }));
  };

  // The buyer agrees to the lowered order; it becomes their choice, so it cannot creep
  // back up if held tickets are released later.
  const acceptChanges = () => {
    booking.reset();
    setSelection(shown);
  };

  const pay = (simulateFailure: boolean) => {
    // The Pay buttons are disabled while the order differs from the buyer's choice; this
    // keeps the rule even if a click lands on a stale render.
    if (changes.length > 0) return;
    booking.submit(toBookingBody(shown, simulateFailure));
  };

  const staleNotice = tickets.error && tickets.data && (
    <p className="box warning" role="status">
      Couldn't refresh, counts may be out of date.
    </p>
  );

  if (attempt.kind !== "idle" && attempt.kind !== "rejected") {
    return (
      <BookingResult
        attempt={attempt}
        items={items}
        onRetry={booking.retry}
        onTryPaymentAgain={() => goTo("payment")}
        onChangeOrder={() => goTo("order")}
        onViewBookings={() => goTo("order")}
      />
    );
  }

  if (step === "payment") {
    return (
      <>
        {staleNotice}
        <PaymentStep
          items={items}
          changes={changes}
          {...counts}
          onAcceptChanges={acceptChanges}
          onPay={pay}
          onBack={() => goTo("order")}
        />
      </>
    );
  }

  return (
    <div className="order-page">
      <div className="order-main">
        <section aria-labelledby="choose-heading">
          <h2 id="choose-heading">Choose tickets</h2>
          <p className="muted">
            Up to {MAX_QUANTITY_PER_TIER} per tier. All prices in USD.
          </p>
          {staleNotice}
          {tickets.isLoading ? (
            <div className="placeholder" role="status" aria-busy="true">
              Loading available tickets...
            </div>
          ) : !tickets.data ? (
            <div className="box error" role="alert">
              <p>
                <strong>We couldn't load the tickets.</strong>{" "}
                {tickets.error?.message}
              </p>
              <RetryButton resource={tickets} />
            </div>
          ) : (
            <div className="tiers">
              {tiers.map((tier) => (
                <TierCard
                  key={tier.tier}
                  tier={tier}
                  quantity={shown[tier.tier]}
                  chosen={selection[tier.tier]}
                  onChange={(delta) => changeQuantity(tier.tier, delta)}
                />
              ))}
            </div>
          )}
        </section>
      </div>
      <aside className="order-aside">
        {attempt.kind === "rejected" ? (
          // Already says the order was updated; a second notice would repeat it.
          <OrderErrorNotice error={attempt.error} />
        ) : (
          changes.length > 0 && (
            <OrderChangedNotice changes={changes} {...counts} />
          )
        )}
        <BookingSummary items={items} onContinue={() => goTo("payment")} />
      </aside>
      {/* After the order in the DOM, so on narrow screens "Your order" comes first. */}
      <div className="order-bookings">{props.children}</div>
    </div>
  );
}
