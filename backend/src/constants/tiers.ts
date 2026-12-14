// Must match the tier CHECK constraint in db/schema.sql.
export const TIER = Object.freeze({
  VIP: "VIP",
  FRONT_ROW: "FRONT_ROW",
  GA: "GA",
} as const);
export type Tier = (typeof TIER)[keyof typeof TIER];
export const TIERS: readonly Tier[] = Object.freeze(Object.values(TIER));

// Integer cents, USD.
export const TIER_PRICES_CENTS: Readonly<Record<Tier, number>> = Object.freeze({
  [TIER.VIP]: 10000,
  [TIER.FRONT_ROW]: 5000,
  [TIER.GA]: 1000,
});

// Display names used in messages to the buyer.
export const TIER_NAMES: Readonly<Record<Tier, string>> = Object.freeze({
  [TIER.VIP]: "VIP",
  [TIER.FRONT_ROW]: "Front Row",
  [TIER.GA]: "General Admission",
});
