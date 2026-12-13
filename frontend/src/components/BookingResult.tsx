import type { ApiError } from "../api";
import { formatTicketCount, formatTicketLabels, formatUsd } from "../format";
import type { BookingAttempt } from "../hooks/useCreateBooking";
import { totalCents, type LineItem } from "../selection";
import { ERROR_CODE } from "../types";
import { OrderLines } from "./BookingSummary";

function Processing(props: { items: readonly LineItem[]; note: string }) {
  return (
    <div className="step processing" role="status">
      <h2>Processing your payment...</h2>
      <p>
        {formatUsd(totalCents(props.items))} for{" "}
        {formatTicketCount(
          props.items.reduce((sum, item) => sum + item.quantity, 0),
        )}
      </p>
      <p className="muted">{props.note}</p>
    </div>
  );
}

// One case per attempt kind; a new kind is a compile error until it is rendered here.
// A rejected attempt is shown on the order page (OrderErrorNotice), never here.
export function BookingResult(props: {
  attempt: Exclude<BookingAttempt, { kind: "rejected" }>;
  items: readonly LineItem[];
  onRetry(): void;
  onTryPaymentAgain(): void;
  onChangeOrder(): void;
  onViewBookings(): void;
}) {
  const { attempt } = props;
  switch (attempt.kind) {
    case "idle":
      return null;
    case "submitting":
      return (
        <Processing
          items={props.items}
          note="Please don't close this page. We'll show the result automatically."
        />
      );
    case "waiting":
      return (
        <Processing
          items={props.items}
          note={`Your booking is still being processed. Checking again in ${attempt.retryAfterSeconds} s...`}
        />
      );
    case "booked":
      return (
        <div className="step">
          <div className="box success" role="status">
            <h2>✓ Payment successful</h2>
            <p>Your booking is confirmed.</p>
          </div>
          <dl className="box details">
            <dt>Booking number</dt>
            <dd>{attempt.booking.id}</dd>
            <dt>Your tickets</dt>
            <dd>{formatTicketLabels(attempt.booking.tickets)}</dd>
            <dt>Total paid (simulated)</dt>
            <dd>{formatUsd(attempt.booking.totalCents)}</dd>
          </dl>
          <button
            type="button"
            className="primary"
            onClick={props.onViewBookings}
          >
            View my bookings
          </button>
        </div>
      );
    case "outcomeUnknown":
      return (
        <div className="step">
          <div className="box error" role="alert">
            <h2>Connection lost</h2>
            <p>
              We don't know yet if your payment went through. Try again to
              check. Retrying is safe: you will not be booked or charged twice.
            </p>
          </div>
          <button type="button" className="primary" onClick={props.onRetry}>
            Try again
          </button>
        </div>
      );
    case "paymentFailed":
      return (
        <div className="step">
          <div className="box error" role="alert">
            <h2>Payment failed</h2>
            <p>
              You were not charged and your tickets were released. Your
              selection is saved, so you can try again.
            </p>
          </div>
          <section className="box">
            <h3>Your saved selection</h3>
            <OrderLines items={props.items} />
          </section>
          <button
            type="button"
            className="primary"
            onClick={props.onTryPaymentAgain}
          >
            Try payment again
          </button>
          <button type="button" onClick={props.onChangeOrder}>
            Change my order
          </button>
        </div>
      );
    default: {
      const unhandled: never = attempt;
      return unhandled;
    }
  }
}

function orderPageMessage(error: ApiError): { title: string; body: string } {
  switch (error.code) {
    case ERROR_CODE.INSUFFICIENT_TICKETS:
      return {
        title: "Not enough tickets left",
        body: `${error.message} Another buyer booked first. You were not charged, and we updated your order.`,
      };
    case ERROR_CODE.HOLD_EXPIRED:
      return {
        title: "Your ticket hold expired",
        body: "Payment took too long and your tickets were released. Any charge will be refunded. Please try again.",
      };
    // Unreachable while useCreateBooking binds the key to its body; seeing it is a client bug.
    case ERROR_CODE.IDEMPOTENCY_KEY_REUSED:
      return {
        title: "Something went wrong",
        body: "Please try again.",
      };
    default:
      return {
        title: "We couldn't complete your booking",
        body: error.message,
      };
  }
}

export function OrderErrorNotice(props: { error: ApiError }) {
  const { title, body } = orderPageMessage(props.error);
  return (
    <div className="box error" role="alert">
      <strong>{title}</strong>
      <p>{body}</p>
    </div>
  );
}
