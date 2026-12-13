// What the reviewer asks the payment simulator to do. Named as a simulation so it can
// never be mistaken for real payment data.
export const SIMULATED_PAYMENT = Object.freeze({
  SUCCESS: "success",
  FAILURE: "failure",
} as const);
export type SimulatedPayment =
  (typeof SIMULATED_PAYMENT)[keyof typeof SIMULATED_PAYMENT];
