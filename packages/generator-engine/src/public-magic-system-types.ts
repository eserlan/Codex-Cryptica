import type { SuggestedConnection } from "./campaign-generator-types";

export type MagicSystemRigidity = "hard" | "hybrid" | "soft";

export interface MagicSystemGeneratorOptions {
  genre?: string;
  theme?: string;
  designApproach?: string;
  tone?: string;
  source?: string;
  capabilities?: string;
  limitsAndCosts?: string;
  failureBehaviour?: string;
  learningProgression?: string;
  worldImpact?: string;
  campaignContext?: string;
  avoidNames?: string[];
}

export interface MagicSystemInstitution {
  title: string;
  publicRole: string;
  internalTension: string;
  secret: string;
  relationshipLabel: string;
  labels: string[];
}

export interface MagicSystemResource {
  title: string;
  entityType: "item" | "note";
  description: string;
  scarcityOrAccess: string;
  gmSecret: string;
  relationshipLabel: string;
  labels: string[];
}

export interface MagicSystemDocument {
  title: string;
  summary: string;
  genre: string;
  rigidity: MagicSystemRigidity;
  designApproach: string;
  tone: string;
  source: string;
  capabilities: string;
  limitsAndCosts: string;
  hasExplicitCosts: boolean;
  failureBehaviour: string;
  learningProgression: string;
  worldImpact: string;
  content: string;
  lore: string;
  labels: string[];
  institution: MagicSystemInstitution;
  resource: MagicSystemResource;
  connections?: SuggestedConnection[];
}

export interface ResolvedMagicSystem {
  genre: string;
  rigidity: MagicSystemRigidity;
  designApproach: string;
  tone: string;
  source: string;
  capabilities: string;
  limitsAndCosts: string;
  hasExplicitCosts: boolean;
  failureBehaviour: string;
  learningProgression: string;
  worldImpact: string;
  campaignContext?: string;
  avoidNames: string[];
}
