import { useCallback, useEffect, useRef, useState } from "react";
import { toApiError, type ApiError } from "../api";
import { POLL_INTERVAL_MS, POLL_JITTER_MS } from "../config";

export interface ReadState<T> {
  data: T | undefined;
  error: ApiError | null;
  isLoading: boolean;
  isRefetching: boolean;
  refetch(): void;
}

interface Result<K, T> {
  forKey: K;
  data: T | undefined;
  error: ApiError | null;
}

// Each poll waits a slightly different time, so tabs opened together do not poll together.
function nextPollDelay(): number {
  return POLL_INTERVAL_MS + (Math.random() * 2 - 1) * POLL_JITTER_MS;
}

// The shared core of the read hooks. `fetcher` must be stable (a module function).
//
// Every request gets its own AbortController and aborts its predecessor, so a slow
// response for an old key (user A after switching to B) is dropped instead of shown.
// Loading is derived from which key the stored result belongs to, never stored.
export function useResource<K extends string | number, T>(
  key: K,
  fetcher: (key: K, signal: AbortSignal) => Promise<T>,
  options: { poll: boolean },
): ReadState<T> {
  const [result, setResult] = useState<Result<K, T> | null>(null);
  const [isRefetching, setIsRefetching] = useState(false);
  // The current effect's load function, so refetch() can reuse its abort chain and timer.
  const loadRef = useRef<(() => void) | null>(null);
  const { poll } = options;

  useEffect(() => {
    let controller: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const stopTimer = () => {
      clearTimeout(timer);
      timer = undefined;
    };

    // Hidden tabs schedule nothing: 50k idle tabs would otherwise keep polling.
    const scheduleNext = () => {
      stopTimer();
      if (poll && document.visibilityState === "visible") {
        timer = setTimeout(load, nextPollDelay());
      }
    };

    const load = () => {
      stopTimer();
      controller?.abort();
      const current = new AbortController();
      controller = current;
      const settle = (
        update: (previous: Result<K, T> | null) => Result<K, T>,
      ) => {
        if (current.signal.aborted) return;
        setResult(update);
        setIsRefetching(false);
        scheduleNext();
      };
      fetcher(key, current.signal).then(
        (data) => settle(() => ({ forKey: key, data, error: null })),
        (err: unknown) =>
          // A failed poll keeps the last good data; the UI shows a notice beside it.
          settle((previous) => ({
            forKey: key,
            data: previous?.forKey === key ? previous.data : undefined,
            error: toApiError(err),
          })),
      );
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") load();
      else stopTimer();
    };

    loadRef.current = load;
    load();
    if (poll) document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      if (poll) {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
      stopTimer();
      controller?.abort();
      loadRef.current = null;
    };
  }, [key, fetcher, poll]);

  const refetch = useCallback(() => {
    if (!loadRef.current) return;
    setIsRefetching(true);
    loadRef.current();
  }, []);

  const current = result?.forKey === key ? result : null;
  return {
    data: current?.data,
    error: current?.error ?? null,
    isLoading: current === null,
    isRefetching,
    refetch,
  };
}
