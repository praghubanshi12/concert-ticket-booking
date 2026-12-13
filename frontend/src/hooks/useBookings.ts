import { getMyBookings } from "../api";
import type { UserBookingView } from "../types";
import { useResource, type ReadState } from "./useResource";

// Not polled: it changes only when this user books, and the booking flow refetches it.
export function useBookings(userId: string): ReadState<UserBookingView[]> {
  return useResource(userId, getMyBookings, { poll: false });
}
