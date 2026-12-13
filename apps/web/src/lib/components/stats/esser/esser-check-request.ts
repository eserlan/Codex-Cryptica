import type {
  EsserCheckOpponent,
  EsserCheckRequest,
} from "#lib/services/esser/esser-check-service.js";

/** What the check panel's inputs hold: text, exactly as typed. */
export interface EsserCheckForm {
  mode: "standard" | "opposed";
  label: string;
  bonus: number;
  typedRoll: string;
  opponentKind: "roll" | "total";
  opponentBonus: string;
  opponentTyped: string;
  opponentTotal: string;
}

/** Blank means "not given"; anything else is passed on to be validated. */
export function parseEsserEntry(text: string): number | null {
  return text.trim() === "" ? null : Number(text.trim());
}

function opponentFrom(form: EsserCheckForm): EsserCheckOpponent {
  if (form.opponentKind === "total") {
    // A blank total is invalid, not zero: the service rejects NaN.
    return { total: parseEsserEntry(form.opponentTotal) ?? Number.NaN };
  }
  return {
    bonus: parseEsserEntry(form.opponentBonus) ?? 0,
    typedRoll: parseEsserEntry(form.opponentTyped),
  };
}

/** Turns the panel's inputs into a request for the check service (#5839). */
export function buildEsserCheckRequest(
  form: EsserCheckForm,
): EsserCheckRequest {
  const actor = {
    bonus: form.bonus,
    typedRoll: parseEsserEntry(form.typedRoll),
  };
  return form.mode === "standard"
    ? { mode: "standard", label: form.label, actor }
    : {
        mode: "opposed",
        label: form.label,
        actor,
        opponent: opponentFrom(form),
      };
}
