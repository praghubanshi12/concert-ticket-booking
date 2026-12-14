import { setTimeout as sleep } from "node:timers/promises";
import { config } from "../config.js";
import {
  SIMULATED_PAYMENT,
  type SimulatedPayment,
} from "../constants/simulated-payment.js";

// Stands in for a payment provider. Tests keep the latency at 0, since a delay can hide
// a missing lock.
export async function chargeSimulated(
  totalCents: number,
  outcome: SimulatedPayment,
): Promise<{ ok: boolean }> {
  if (config.paymentSimulatedLatencyMs > 0) {
    await sleep(config.paymentSimulatedLatencyMs);
  }
  return { ok: outcome === SIMULATED_PAYMENT.SUCCESS };
}
