// The outcome a client asks the payment simulator for. Not real payment data.
export const SIMULATED_PAYMENT = Object.freeze({
  SUCCESS: "success",
  FAILURE: "failure",
} as const);
export type SimulatedPayment =
  (typeof SIMULATED_PAYMENT)[keyof typeof SIMULATED_PAYMENT];
