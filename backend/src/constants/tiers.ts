// The only place tier ids are spelled in TypeScript. The CHECK constraint in
// db/schema.sql must list the same values.
export const TIER = Object.freeze({
  VIP: "VIP",
  FRONT_ROW: "FRONT_ROW",
  GA: "GA",
} as const);
export type Tier = (typeof TIER)[keyof typeof TIER];
export const TIERS: readonly Tier[] = Object.freeze(Object.values(TIER));

// Fixed by the brief, not tunables: integer cents, USD only.
export const TIER_PRICES_CENTS: Readonly<Record<Tier, number>> = Object.freeze({
  [TIER.VIP]: 10000,
  [TIER.FRONT_ROW]: 5000,
  [TIER.GA]: 1000,
});

// How a tier reads in a message to a buyer.
export const TIER_NAMES: Readonly<Record<Tier, string>> = Object.freeze({
  [TIER.VIP]: "VIP",
  [TIER.FRONT_ROW]: "Front Row",
  [TIER.GA]: "General Admission",
});
