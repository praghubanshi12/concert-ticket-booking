export const TIERS = ["VIP", "FRONT_ROW", "GA"] as const;
export type Tier = (typeof TIERS)[number];

// Fixed by the brief, not tunables: integer cents, USD only.
export const TIER_PRICES_CENTS: Readonly<Record<Tier, number>> = Object.freeze({
  VIP: 10000,
  FRONT_ROW: 5000,
  GA: 1000,
});
