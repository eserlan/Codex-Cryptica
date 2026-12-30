import { computeVaultAuditCounts, type VaultAuditCounts } from "schema";
import type { TableColumnFilters } from "#lib/components/explorer/entityListFiltering.js";

export { computeVaultAuditCounts, type VaultAuditCounts };

export interface VaultAuditPreset {
  id: string;
  title: string;
  description: string;
  icon: string;
  typeFilter?: string;
  columnFilters?: TableColumnFilters;
  showIncompleteOnly?: boolean;
}

export const VAULT_AUDIT_PRESETS: readonly VaultAuditPreset[] = [
  {
    id: "characters-missing-portraits",
    title: "Characters missing portraits",
    description: "Characters with no image or only a placeholder",
    icon: "icon-[lucide--user-x]",
    typeFilter: "character",
    columnFilters: { imageMode: "missing_image" },
  },
  {
    id: "unconnected-characters",
    title: "Unconnected characters",
    description: "Characters with zero connections to other entities",
    icon: "icon-[lucide--git-fork]",
    typeFilter: "character",
    columnFilters: { connectionsMode: "zero" },
  },
  {
    id: "sparse-locations",
    title: "Sparse locations",
    description: "Locations lacking a description or chronicle summary",
    icon: "icon-[lucide--map-pin-off]",
    typeFilter: "location",
    columnFilters: { summaryMode: "missing_summary" },
  },
  {
    id: "all-flagged",
    title: "All flagged entities",
    description: "Entities missing descriptions or connections",
    icon: "icon-[lucide--alert-triangle]",
    showIncompleteOnly: true,
  },
];
