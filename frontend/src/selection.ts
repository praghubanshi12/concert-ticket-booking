import {
  SIMULATED_PAYMENT,
  TIERS,
  type CreateBookingBody,
  type TierAvailability,
  type TierId,
} from "./types";

// Pure selection maths, no React. Only the selection itself is state; everything here is
// derived in render, so it cannot drift from the latest availability.

export type Selection = Record<TierId, number>;

export interface LineItem {
  tier: TierId;
  quantity: number;
  subtotalCents: number;
}

export function emptySelection(): Selection {
  return Object.fromEntries(TIERS.map((tier) => [tier, 0])) as Selection;
}

export function lineItems(
  selection: Selection,
  tiers: readonly TierAvailability[],
): LineItem[] {
  return tiers
    .filter((tier) => selection[tier.tier] > 0)
    .map((tier) => ({
      tier: tier.tier,
      quantity: selection[tier.tier],
      subtotalCents: selection[tier.tier] * tier.priceCents,
    }));
}

// A preview only: the confirmation shows the server's totalCents.
export function totalCents(items: readonly LineItem[]): number {
  return items.reduce((sum, item) => sum + item.subtotalCents, 0);
}

// Never ask for more than the latest count shows. After INSUFFICIENT_TICKETS the refetch
// alone lowers what the buyer sees and submits.
export function clampToAvailable(
  selection: Selection,
  tiers: readonly TierAvailability[],
): Selection {
  const clamped = emptySelection();
  for (const tier of TIERS) {
    const available = tiers.find((t) => t.tier === tier)?.available ?? 0;
    clamped[tier] = Math.min(selection[tier], available);
  }
  return clamped;
}

export function ticketCount(selection: Selection): number {
  return TIERS.reduce((sum, tier) => sum + selection[tier], 0);
}

export interface LoweredTier {
  tier: TierId;
  chosen: number;
  available: number;
}

// Tiers where the latest counts cut the buyer's choice. The buyer must see and accept
// these before paying, so nobody pays for a different order than the one they chose.
export function loweredTiers(
  selection: Selection,
  shown: Selection,
): LoweredTier[] {
  return TIERS.filter((tier) => shown[tier] < selection[tier]).map((tier) => ({
    tier,
    chosen: selection[tier],
    available: shown[tier],
  }));
}

// Items in TIERS order with zero quantities left out, so equal selections always
// serialise to the same string (sameBody relies on it).
export function toBookingBody(
  selection: Selection,
  simulateFailure: boolean,
): CreateBookingBody {
  return {
    items: TIERS.filter((tier) => selection[tier] > 0).map((tier) => ({
      tier,
      quantity: selection[tier],
    })),
    simulatePayment: simulateFailure
      ? SIMULATED_PAYMENT.FAILURE
      : SIMULATED_PAYMENT.SUCCESS,
  };
}

export function sameBody(a: CreateBookingBody, b: CreateBookingBody): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
