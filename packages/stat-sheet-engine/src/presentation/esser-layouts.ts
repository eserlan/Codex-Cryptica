import type { PresentationTemplate } from "schema";
import {
  ESSER_CHARACTER_TEMPLATE_ID,
  ESSER_NPC_TEMPLATE_ID,
} from "../rules-sources/esser-templates";

/**
 * Built-in layouts for ESSER v2.0 sheets (#5848). The generic layouts
 * reference hp/ac and D&D or Mythras fields an ESSER sheet doesn't have, so
 * ESSER templates get only these. The app renders the Strikes control and
 * the check panel through its field-control lookup, so a layout only has to
 * place the fields.
 */

const CREATED_AT = "2026-12-11T00:00:00.000Z";

const CHARACTER_SHEET_SOURCE = `:::row
:::card
### Identity
{{stat.concept label="Concept"}}
{{stat.drive label="Drive"}}
{{stat.edge label="Edge"}}
{{stat.flaw label="Flaw"}}
:::stat-group columns=2
{{stat.level display="prominent" label="Level"}}
{{stat.build label="Build"}}
:::
:::
:::card
### Strikes
{{stat.strikes hide-label="true"}}
:::
:::

:::card
### Attributes
:::stat-group columns=4
{{stat.might display="prominent" label="Might"}}
{{stat.agility display="prominent" label="Agility"}}
{{stat.mind display="prominent" label="Mind"}}
{{stat.charm display="prominent" label="Charm"}}
:::
:::

:::card
### Skills
{{stat.skills hide-label="true"}}
{{stat.interface_flavour label="Interface"}}
:::

:::card
### Signature Gear
{{stat.gear hide-label="true"}}
:::
`;

const QUICK_REFERENCE_SOURCE = `:::stat-group columns=4
{{stat.might display="prominent" label="Might"}}
{{stat.agility display="prominent" label="Agility"}}
{{stat.mind display="prominent" label="Mind"}}
{{stat.charm display="prominent" label="Charm"}}
:::
{{stat.strikes label="Strikes"}}
{{stat.skills hide-label="true"}}
`;

const ADVERSARY_CARD_SOURCE = `:::card
{{stat.concept display="prominent" hide-label="true"}}
:::stat-group columns=2
{{stat.tier display="prominent" label="Tier"}}
{{stat.bonus display="prominent" label="Bonus"}}
:::
{{stat.strikes label="Strikes"}}
{{stat.trait label="Trait"}}
:::
`;

function layout(
  schemaTemplateId: string,
  suffix: string,
  name: string,
  description: string,
  source: string,
): PresentationTemplate {
  return {
    id: `builtin-presentation-${suffix}-${schemaTemplateId}`,
    vaultId: null,
    schemaTemplateId,
    name,
    description,
    source,
    formatVersion: 1,
    isBuiltIn: true,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  };
}

/** The ESSER layouts for an ESSER schema template; empty for any other. */
export function getEsserPresentationTemplates(
  schemaTemplateId: string,
): PresentationTemplate[] {
  if (schemaTemplateId === ESSER_CHARACTER_TEMPLATE_ID) {
    return [
      layout(
        schemaTemplateId,
        "esser-character-sheet",
        "ESSER Character Sheet",
        "Identity, Strikes, the four attributes, skills with roll shortcuts, and signature gear.",
        CHARACTER_SHEET_SOURCE,
      ),
      layout(
        schemaTemplateId,
        "esser-quick-reference",
        "ESSER Quick Reference",
        "Attributes, Strikes and skills in one column, for play at the table.",
        QUICK_REFERENCE_SOURCE,
      ),
    ];
  }
  if (schemaTemplateId === ESSER_NPC_TEMPLATE_ID) {
    return [
      layout(
        schemaTemplateId,
        "esser-adversary-card",
        "ESSER Adversary Card",
        "A compact card with tier, the single bonus, Strikes and the trait.",
        ADVERSARY_CARD_SOURCE,
      ),
    ];
  }
  return [];
}
