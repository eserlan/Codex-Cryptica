/**
 * An objective that needs money needs somebody who has it (#6414): "secure
 * independent funding" cannot be played when nobody in the cast can pay.
 */

import { sameName, trimmedText as text } from "../adventure-name";
import { asArray, asRecord } from "../llm-response-utils";

type Json = Record<string, unknown>;

const NEEDS_MONEY =
  /\b(?:fund(?:s|ed|ing)?|financ(?:e|es|ed|ing)|ransom|pay(?:s|ing)?\s+(?:for|off)|rais(?:e|es|ing)\s+(?:the\s+|enough\s+)?(?:money|gold|coin|cash|credits))\b/i;

/** Someone able and, at a price, willing to pay. */
const CAN_PAY =
  /\b(?:can|could|will|would|offers?\s+to|able\s+to|agrees?\s+to)\b[^.!?;]*\b(?:fund|financ|pay|bankroll|underwrit|cover|lend|put\s+up|spend|donat|contribut)\w*/i;

const needsMoney = (situation: Json): boolean =>
  NEEDS_MONEY.test(text(situation.primaryObjective));

/** Stage 2 line: who can pay; empty when the objective needs no money. */
export const fundingLine = (situation: Json): string =>
  needsMoney(situation)
    ? `\n- The objective needs money, so one npcs entry other than the villain can provide it. Their "leverage" says what they can pay for ("She can pay for ...") and what they want in return. Someone who wants to be paid is not a source of money.\n`
    : "";

/** Soft problem: the objective needs money and nobody but the villain can pay. */
export function fundingProblems(situation: Json, cast: Json): string[] {
  if (!needsMoney(situation)) return [];
  const villain = text(situation.villain);
  const payer = asArray(cast.npcs)
    .map(asRecord)
    .some(
      (n) =>
        !(villain && sameName(text(n.name), villain)) &&
        CAN_PAY.test(text(n.leverage)),
    );
  return payer
    ? []
    : [
        'the objective needs money, but nobody except the villain can provide it; have one npcs entry\'s "leverage" say what they can pay for and what they want in return',
      ];
}
