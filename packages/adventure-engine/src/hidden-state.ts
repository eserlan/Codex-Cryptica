/** Compatibility entry point for hidden-state secrecy guards. */
export {
  type HiddenLeakageFinding,
  classifyHiddenLeakageFinding,
} from "./hidden-leakage-fields";
export {
  SCENARIO_TRUTH_SECRET_ID,
  SCENARIO_IF_INVESTIGATED_SECRET_ID,
  scenarioEventSecretId,
  ensureScenarioSecrets,
} from "./scenario-secret-sources";
export {
  historicalAnchorSecretSources,
  historicalAnchorSecretIds,
} from "./historical-secret-sources";
export { constrainHiddenSecretVisibility } from "./proposed-hidden-sources";
export {
  detectPackageLeakage,
  detectPackageTextLeakage,
} from "./package-leakage";
export {
  type PreviewLeakageContext,
  createHiddenTextMatcher,
  detectHiddenLeakage,
  detectHiddenTextLeakage,
  revealedSecretIds,
} from "./hidden-leakage";
export {
  authorisedRevealedSecretIds,
  collectRevealedSecretTexts,
} from "./package-secret-authorization";
export { createSubstringMatcher } from "./adventure-json/term-matcher";
