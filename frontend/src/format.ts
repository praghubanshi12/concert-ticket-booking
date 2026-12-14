// Always USD, whatever the viewer's locale; the page says "All the prices in USD" because a
// bare "$" is ambiguous outside the US.
const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

export function formatUsd(cents: number): string {
  return usd.format(cents / 100);
}

export function formatTicketCount(count: number): string {
  return count === 1 ? "1 ticket" : `${count} tickets`;
}

export function formatTicketLabels(
  tickets: readonly { label: string }[],
): string {
  return tickets.map((ticket) => ticket.label).join(", ");
}

// dateStyle/timeStyle cannot be combined with timeZoneName, so the parts are listed.
const DATE_TIME_PARTS: Intl.DateTimeFormatOptions = {
  weekday: "short",
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
};

// Built once, like `usd`: every render of a date would otherwise build a formatter.
const localDateTime = new Intl.DateTimeFormat(undefined, DATE_TIME_PARTS);
const venueDateTimes = new Map<string, Intl.DateTimeFormat>();

// In the viewer's locale and time zone.
export function formatLocalDateTime(iso: string): string {
  return localDateTime.format(new Date(iso));
}

// In the viewer's locale, at the venue's wall-clock time, with the zone named.
export function formatVenueDateTime(iso: string, timeZone: string): string {
  let formatter = venueDateTimes.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(undefined, {
      ...DATE_TIME_PARTS,
      timeZone,
    });
    venueDateTimes.set(timeZone, formatter);
  }
  return formatter.format(new Date(iso));
}
