/** Written by Hadi's Claude (L19). The only place the cloud plans table names live. */
/** v2 reads and writes this table (fresh table, L7 default). Change it here only. */
export const PLANS_TABLE = "plans_v2";
/** The 2025 table. v2 never reads it; account deletion still clears it. */
export const LEGACY_PLANS_TABLE = "plans";
/** Every table that can hold a user's plans, for account deletion. */
export const ALL_PLANS_TABLES = [PLANS_TABLE, LEGACY_PLANS_TABLE] as const;
