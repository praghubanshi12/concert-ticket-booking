import type { ReadState } from "../hooks/useResource";

// The retry for a failed read: disabled while the refetch runs.
export function RetryButton(props: {
  resource: Pick<ReadState<unknown>, "refetch" | "isRefetching">;
}) {
  const { refetch, isRefetching } = props.resource;
  return (
    <button type="button" onClick={refetch} disabled={isRefetching}>
      {isRefetching ? "Retrying..." : "Retry"}
    </button>
  );
}
