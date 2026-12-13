import { useId } from "react";
import { MOCK_USERS } from "../config";

export type MockUser = (typeof MOCK_USERS)[number];

// Users are mocked (no auth, per the assignment): the chosen id is sent as X-User-Id.
export function UserSwitcher(props: {
  userId: MockUser;
  disabled: boolean;
  onChange(userId: MockUser): void;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>Booking as (mock user)</label>
      <select
        id={id}
        value={props.userId}
        disabled={props.disabled}
        onChange={(event) => {
          const user = MOCK_USERS.find((u) => u === event.target.value);
          if (user) props.onChange(user);
        }}
      >
        {MOCK_USERS.map((user) => (
          <option key={user} value={user}>
            {user}
          </option>
        ))}
      </select>
    </div>
  );
}
