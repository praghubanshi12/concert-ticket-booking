import { formatLocalDateTime, formatTicketLabels, formatUsd } from "../format";
import type { ReadState } from "../hooks/useResource";
import { RetryButton } from "./RetryButton";
import {
  BOOKING_STATUS,
  type BookingStatus,
  type UserBookingView,
} from "../types";

// The label carries the meaning; the tone (badge colour) only reinforces it.
const STATUS_BADGES: Readonly<
  Record<BookingStatus, { label: string; tone: string }>
> = {
  [BOOKING_STATUS.PENDING]: { label: "Processing", tone: "info" },
  [BOOKING_STATUS.CONFIRMED]: { label: "Confirmed", tone: "success" },
  [BOOKING_STATUS.PAYMENT_FAILED]: { label: "Payment failed", tone: "danger" },
  [BOOKING_STATUS.EXPIRED]: { label: "Expired", tone: "neutral" },
};

export function MyBookings(props: { bookings: ReadState<UserBookingView[]> }) {
  const { bookings } = props;
  return (
    <section className="my-bookings" aria-labelledby="my-bookings-heading">
      <h2 id="my-bookings-heading">My bookings</h2>
      {bookings.isLoading ? (
        <p className="muted" role="status">
          Loading your bookings...
        </p>
      ) : !bookings.data ? (
        <div className="box error" role="alert">
          <p>Could not load your bookings. {bookings.error?.message}</p>
          <RetryButton resource={bookings} />
        </div>
      ) : bookings.data.length === 0 ? (
        <p className="muted">
          No bookings yet. Tickets you book will appear here.
        </p>
      ) : (
        <ul className="booking-list">
          {bookings.data.map((booking) => {
            const badge = STATUS_BADGES[booking.status];
            return (
              <li key={booking.id}>
                <div>
                  <div className="booking-title">
                    <strong>
                      {booking.tickets.length > 0
                        ? formatTicketLabels(booking.tickets)
                        : "No tickets"}
                    </strong>
                    <span className={`badge badge-${badge.tone}`}>
                      {badge.label}
                    </span>
                  </div>
                  <div className="muted small">
                    {booking.concertName}.{" "}
                    {formatLocalDateTime(booking.createdAt)}
                  </div>
                </div>
                <div className="amount">{formatUsd(booking.totalCents)}</div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
