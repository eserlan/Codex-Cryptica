import { businessToOutput } from "generator-engine/business-state";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
import type { ValidSlug } from "./generator-slugs";

export const businessDrafts = {
  business: businessToOutput({
    version: 1,
    options: {
      genre: "Classic Fantasy",
      businessType: "Blacksmith",
      scale: "small",
      legitimacy: "legitimate",
      wealth: "modest",
      clientele: "Ferry crews and carters",
      location: "Grey Quay",
      tone: "grounded",
      campaignContext: "The north ferry is out of service",
      playersOwn: false,
    },
    identity: {
      name: "The Crooked Compass",
      type: "Blacksmith",
      description:
        "Blacksmith on Grey Quay, specialising in ferry and wagon fittings.",
      reputationLine: "Repairs last longer than the maker's promises.",
      distinctive:
        "A sheltered yard large enough to fit a damaged ferry winch.",
    },
    operations: {
      provides:
        "Repairs iron fittings, chains and winches for the river crossing.",
      payers: "Ferry crews, carters and the harbour authority.",
      whyHere: "The north ferry berth has no workshop of its own.",
      mainIncome: "Repair contracts and replacement fittings.",
      model: "Takes a deposit for materials, then charges for completed work.",
      size: "One forge, two apprentices and a sheltered fitting yard.",
      position:
        "The ferry repair contract will cover wages if it is completed before the next spring tide.",
    },
    leadership: {
      id: "lead",
      name: "Nessa Voss",
      role: "owner",
      goal: "Repair the north ferry before the spring tide.",
      style: "Insists on inspecting every finished fitting.",
      trait: "Keeps a spare hammer on the counter for nervous customers.",
      pressure:
        "Cannot pay for another charcoal delivery without the ferry deposit.",
    },
    staff: [
      {
        id: "staff-1",
        name: "Halle Vance",
        role: "Journeyman smith",
        goal: "Reopen the north ferry without sacrificing the quality of the repair.",
        trait: "Tests every link by sound.",
      },
      {
        id: "staff-2",
        name: "Mara Marrow",
        role: "Apprentice and delivery runner",
        goal: "Recover a missing shipment before the owner dismisses her.",
        trait: "Knows which warehouses are unlocked after dark.",
      },
    ],
    clientele: {
      typical: "Ferry crews and carters",
      valuable: "The harbour authority's maintenance officer",
      undesirable: "Customers demanding a rushed repair without a deposit",
    },
    dependencies: [
      {
        id: "dep-1",
        input: "Charcoal from the east bank",
        kind: "materials",
        ifItFails: "The forge goes cold before the winch is repaired.",
      },
      {
        id: "dep-2",
        input: "A river crossing permit for the delivery cart",
        kind: "licence",
        ifItFails: "Deliveries must travel through the rival's toll gate.",
      },
    ],
    relationships: [
      {
        id: "rel-1",
        name: "The Red Quay Foundry",
        kind: "competitor",
        label: "competes with",
        reason: "Wants the harbour authority's repair contract.",
        partyKind: "organisation",
      },
      {
        id: "rel-2",
        name: "East Bank Charcoal Co-operative",
        kind: "supplier",
        label: "supplied by",
        reason: "Has one cart left after the north ferry closed.",
        partyKind: "organisation",
      },
    ],
    reputation: {
      perception: "Reliable work, slow service.",
      consequence:
        "The harbour authority will wait one more day before looking elsewhere.",
    },
    pressure:
      "The charcoal cart has not arrived and there is one day's fuel left.",
    asset: "A spare winch axle made for the old ferry.",
    secret:
      "The harbour officer secretly diverted the charcoal to the rival foundry.",
    opportunity:
      "Recover the cart or negotiate a temporary supply from the competitor.",
    complication:
      "The rival offers to deliver charcoal in exchange for half the repair contract.",
    hooks: [
      "Mara asks the party to trace the cart before the tide turns.",
      "The harbour authority demands proof that the repaired winch will be ready in time.",
    ],
    fallbackSections: [],
  }) as GeneratorOutput,
} satisfies Partial<Record<ValidSlug, GeneratorOutput>>;
