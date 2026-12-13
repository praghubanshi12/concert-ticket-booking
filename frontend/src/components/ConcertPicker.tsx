import { useId } from "react";
import type { Concert } from "../types";

export function ConcertPicker(props: {
  concerts: readonly Concert[];
  concertId: number;
  disabled: boolean;
  onChange(concertId: number): void;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>Concert</label>
      <select
        id={id}
        value={props.concertId}
        disabled={props.disabled}
        onChange={(event) => props.onChange(Number(event.target.value))}
      >
        {props.concerts.map((concert) => (
          <option key={concert.id} value={concert.id}>
            {concert.name}
          </option>
        ))}
      </select>
    </div>
  );
}
