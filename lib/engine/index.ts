// Motorun dışa açık yüzü. Ekranlar yalnız buradan içe aktarır.
export * from "./types";
export { ENGINE_VERSION } from "./thresholds";
export { buildFacts, migrateLegacy, factsOf, resolveAdditiveCode, num } from "./facts";
export { computeProductScore, nutriScoreTo100 } from "./productScore";
export { computeNutriScore } from "./nutriscore";
export { evaluateProfile, evaluateRules, hasProfileInput, STATUS_COLOR } from "./profileRules";
export { buildDecision, legacyFields } from "./decision";
export { fold, hasTerm } from "./text";
