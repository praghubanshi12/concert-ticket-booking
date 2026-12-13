import { getTickets } from "../api";
import type { TierAvailability } from "../types";
import { useResource, type ReadState } from "./useResource";

// Polls while the tab is visible. The counts are a hint: the claim on the server decides.
export function useTickets(concertId: number): ReadState<TierAvailability[]> {
  return useResource(concertId, getTickets, { poll: true });
}
