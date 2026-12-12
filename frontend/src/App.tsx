import { useState } from "react";
import { BookingPanel } from "./components/BookingPanel";
import { ConcertPicker } from "./components/ConcertPicker";
import { MyBookings } from "./components/MyBookings";
import { RetryButton } from "./components/RetryButton";
import { UserSwitcher, type MockUser } from "./components/UserSwitcher";
import { MOCK_USERS } from "./config";
import { formatLocalDateTime, formatVenueDateTime } from "./format";
import { useBookings } from "./hooks/useBookings";
import { useConcerts } from "./hooks/useConcerts";
import "./App.css";

// Owns only which concert and which user. Everything about one booking lives in
// BookingPanel, which a switch remounts.
export function App() {
  const concerts = useConcerts();
  const [chosenConcertId, setChosenConcertId] = useState<number | null>(null);
  const [userId, setUserId] = useState<MockUser>(MOCK_USERS[0]);
  const [bookingBusy, setBookingBusy] = useState(false);
  const bookings = useBookings(userId);

  // The first concert until the buyer picks one; derived, so no effect has to set it.
  const concert =
    concerts.data?.find((c) => c.id === chosenConcertId) ?? concerts.data?.[0];

  return (
    <>
      <header className="header">
        <div className="header-inner">
          <div>
            <h1>{concert ? concert.name : "Concert tickets"}</h1>
            {concert && (
              <>
                <p>
                  {concert.venue}.{" "}
                  {formatVenueDateTime(concert.startsAt, concert.timeZone)}{" "}
                  (venue time)
                </p>
                <p className="muted small">
                  Your local time: {formatLocalDateTime(concert.startsAt)}
                </p>
              </>
            )}
          </div>
          <div className="pickers">
            {concert && concerts.data && (
              <ConcertPicker
                concerts={concerts.data}
                concertId={concert.id}
                disabled={bookingBusy}
                onChange={setChosenConcertId}
              />
            )}
            <UserSwitcher
              userId={userId}
              disabled={bookingBusy}
              onChange={setUserId}
            />
          </div>
          {/* Aborting does not stop the server, so switching mid-booking could buy twice. */}
          {bookingBusy && (
            <p className="busy-note" role="status">
              Finishing your booking...
            </p>
          )}
        </div>
      </header>

      <main className="page">
        {concerts.isLoading ? (
          <div className="placeholder" role="status" aria-busy="true">
            Loading concerts...
          </div>
        ) : !concert ? (
          <div className="box error" role="alert">
            <p>
              {concerts.error
                ? `We couldn't load the concerts. ${concerts.error.message}`
                : "No concerts are on sale."}
            </p>
            <RetryButton resource={concerts} />
          </div>
        ) : (
          <BookingPanel
            key={`${concert.id}:${userId}`}
            concert={concert}
            userId={userId}
            onBookingsChanged={bookings.refetch}
            onBusyChange={setBookingBusy}
          >
            <MyBookings bookings={bookings} />
          </BookingPanel>
        )}
      </main>
    </>
  );
}
