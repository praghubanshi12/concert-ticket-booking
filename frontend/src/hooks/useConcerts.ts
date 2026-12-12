import { getConcerts } from "../api";
import type { Concert } from "../types";
import { useResource, type ReadState } from "./useResource";

// The list has no parameter; a constant key lets it share the keyed core.
const CONCERTS_KEY = "concerts";

function fetchConcerts(_key: string, signal: AbortSignal): Promise<Concert[]> {
  return getConcerts(signal);
}

export function useConcerts(): ReadState<Concert[]> {
  return useResource(CONCERTS_KEY, fetchConcerts, { poll: false });
}
