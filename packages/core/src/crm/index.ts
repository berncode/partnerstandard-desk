// The contract suite (contract-suite.ts) imports vitest, so it stays out of here: `@partner-desk/core/crm-contract`.
// The fake CRM is for tests only (final review, A4): `@partner-desk/core/crm-fake`, so no app code can fall back on it.
export * from './contract';
export * from './choice-merge';
export * from './choices';
export * from './matches';
export * from './problems';
export * from './read-plan';
export * from './totals';
