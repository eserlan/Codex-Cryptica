/**
 * Deterministic backstop for route claims in staged Adventure prose (#6301):
 * catches midpoint turns, escalation beats, or discoveries that send the party
 * along a route missing from the map, exceeding the clock, or slower than an
 * already open unopposed way to the climax.
 */

import { escapeRegExp } from "../alien-race-prose-checks";
import { trimmedText as text } from "../adventure-name";
import { asArray, asRecord } from "../llm-response-utils";
import type { Skeleton } from "./adventure-skeleton";
import {
  type RouteClaimCheck,
  type RouteClaimIssue,
  evaluateRouteClaim,
} from "./adventure-skeleton-graph";
import type { SlotNames } from "./adventure-structure-slots";

type Json = Record<string, unknown>;

export type RouteClaimField =
  | "midpointTurn"
  | `escalationBeats[${number}].trigger`
  | `escalationBeats[${number}].consequence`
  | `discoveries[${number}].text`;

export interface RouteClaim {
  field: RouteClaimField;
  fromId: string;
  toId: string;
  fromName: string;
  toName: string;
  direct: boolean;
  worthTaking: boolean;
  sentence: string;
}

export interface RouteClaimMismatch {
  field: RouteClaimField;
  fromId: string;
  toId: string;
  fromName: string;
  toName: string;
  issues: RouteClaimIssue[];
  message: string;
}

const NEGATED_ROUTE_RE =
  /\b(?:no\s+(?:route|way|path|passage|road|shortcut|link)|never\s+(?:leads?|connects?|reaches?|opens?)|cannot\s+(?:reach|pass|cross|enter|take|use)|can['’]?t\s+(?:reach|pass|cross|enter|take|use)|(?:does|doesn['’]?t|is|isn['’]?t)\s+(?:not\s+)?(?:lead|connect|reach|open|linked|connected|passable)|not\s+(?:linked|connected|open|passable)|blocked|sealed|barred|collapsed|impassable|cuts?\s+off|cut\s+off|until)\b/i;

const REVEAL_ROUTE_RE =
  /\b(?:reveals?|opens?|unlocks?|uncovers?|exposes?|clears?|forges?|cuts?\s+open)\b[^.!?]*\b(?:route|path|way|passage|tunnel|road|bridge|gate|door|stair(?:way)?|corridor|trail|shortcut|detour|bypass|link|connection|access)\b|\b(?:hidden\s+route|secret\s+(?:route|passage|path|way|tunnel|door)|shortcut|way\s+(?:through|into|to)|back\s+way|side\s+route)\b/i;

const DIRECTIONAL_BETWEEN_RE =
  /\b(?:leads?\s+(?:directly\s+|straight\s+|on\s+)?(?:to|into|through)|connects?\s+(?:directly\s+)?(?:to|with|and)|links?\s+(?:directly\s+)?(?:to|with|and)|runs?\s+(?:between|from|to|through)|(?:route|path|way|passage|tunnel|road|bridge|trail|shortcut|detour|bypass)\s+(?:to|into|through|toward|towards)|(?:go(?:es)?|travel(?:s|led|ing)?|march(?:es|ed|ing)?|ride(?:s)?|sail(?:s|ed|ing)?|walk(?:s|ed|ing)?|hike(?:s|d|ing)?|climb(?:s|ed|ing)?|slip(?:s|ped|ping)?|head(?:s|ed|ing)?|press(?:es|ed|ing)?|push(?:es|ed|ing)?|pass(?:es|ed|ing)?|cross(?:es|ed|ing)?|move(?:s|d|ing)?|rush(?:es|ed|ing)?)\s+(?:straight\s+|directly\s+)?(?:to|into|through|toward|towards))\b/i;

const FROM_PRE_RE = /\bfrom\s+(?:the\s+)?$/i;
const ROUTE_FROM_PRE_RE =
  /\b(?:route|path|way|passage|tunnel|road|bridge|trail|shortcut|detour|bypass|go(?:es)?|travel(?:s|led|ing)?|march(?:es|ed|ing)?|ride(?:s)?|sail(?:s|ed|ing)?|walk(?:s|ed|ing)?|lead(?:s)?|run(?:s)?|move(?:s|d|ing)?|slip(?:s|ped|ping)?|head(?:s|ed|ing)?)\b[^.!?]*\bfrom\s+(?:the\s+)?$/i;
const TO_BETWEEN_RE =
  /^\s*,?\s*(?:straight\s+|directly\s+)?(?:to|into|through|toward|towards)\s+(?:the\s+)?$/i;

const REVERSED_PRE_RE =
  /\b(?:reach(?:es|ing)?|enter(?:s|ing)?|access(?:es|ing)?|opens?|unlocks?|(?:route|path|way|shortcut|passage)\s+(?:to|into))\s+(?:the\s+)?$/i;
const REVERSED_BETWEEN_RE =
  /^\s*,?\s*(?:directly\s+|straight\s+)?from\s+(?:the\s+)?$/i;

interface PlaceHit {
  id: string;
  name: string;
  start: number;
  end: number;
}

function matchPlacesLongestFirst(
  clause: string,
  places: readonly { id: string; name: string }[],
): PlaceHit[] {
  let work = clause;
  const hits: PlaceHit[] = [];
  for (const place of places) {
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{N}])${escapeRegExp(place.name)}(?![\\p{L}\\p{N}])`,
      "giu",
    );
    for (const match of work.matchAll(pattern)) {
      const start = match.index ?? 0;
      const end = start + match[0].length;
      hits.push({ id: place.id, name: place.name, start, end });
      work =
        work.slice(0, start) + " ".repeat(match[0].length) + work.slice(end);
    }
  }
  return hits.sort((a, b) => a.start - b.start);
}

function claimableFields(parts: {
  situation?: Json;
  consequences?: Json;
}): { field: RouteClaimField; value: string; isMidpoint: boolean }[] {
  const fields: {
    field: RouteClaimField;
    value: string;
    isMidpoint: boolean;
  }[] = [];
  const midpoint = text(parts.situation?.midpointTurn);
  if (midpoint)
    fields.push({ field: "midpointTurn", value: midpoint, isMidpoint: true });
  asArray(parts.consequences?.escalationBeats).forEach((raw, i) => {
    const beat = asRecord(raw);
    const trigger = text(beat.trigger);
    const consequence = text(beat.consequence);
    if (trigger)
      fields.push({
        field: `escalationBeats[${i}].trigger`,
        value: trigger,
        isMidpoint: false,
      });
    if (consequence)
      fields.push({
        field: `escalationBeats[${i}].consequence`,
        value: consequence,
        isMidpoint: false,
      });
  });
  asArray(parts.consequences?.discoveries).forEach((raw, i) => {
    const entry = text(asRecord(raw).text);
    if (entry)
      fields.push({
        field: `discoveries[${i}].text`,
        value: entry,
        isMidpoint: false,
      });
  });
  return fields;
}

function parseClaimDirection(
  prefix: string,
  between: string,
): { reversed: boolean; isReveal: boolean } | null {
  if (REVERSED_PRE_RE.test(prefix) && REVERSED_BETWEEN_RE.test(between)) {
    return {
      reversed: true,
      isReveal: REVEAL_ROUTE_RE.test(`${prefix} ${between}`),
    };
  }
  const isReveal =
    REVEAL_ROUTE_RE.test(between) ||
    (FROM_PRE_RE.test(prefix) &&
      TO_BETWEEN_RE.test(between) &&
      REVEAL_ROUTE_RE.test(`${prefix} ${between}`));
  const isDirectional =
    DIRECTIONAL_BETWEEN_RE.test(between) ||
    (ROUTE_FROM_PRE_RE.test(prefix) && TO_BETWEEN_RE.test(between));
  return isReveal || isDirectional ? { reversed: false, isReveal } : null;
}

function addClauseClaims(
  clause: string,
  sentence: string,
  places: readonly { id: string; name: string }[],
  meta: { field: RouteClaimField; isMidpoint: boolean },
  claims: Map<string, RouteClaim>,
): void {
  if (NEGATED_ROUTE_RE.test(clause)) return;
  const hits = matchPlacesLongestFirst(clause, places);
  for (let i = 0; i + 1 < hits.length; i++) {
    const a = hits[i]!;
    const b = hits[i + 1]!;
    if (a.id === b.id) continue;
    const parsed = parseClaimDirection(
      clause.slice(0, a.start),
      clause.slice(a.end, b.start),
    );
    if (!parsed) continue;
    const from = parsed.reversed ? b : a;
    const to = parsed.reversed ? a : b;
    const key = `${meta.field}|${from.id}|${to.id}`;
    const direct = meta.isMidpoint && parsed.isReveal;
    const prev = claims.get(key);
    claims.set(key, {
      field: meta.field,
      fromId: from.id,
      toId: to.id,
      fromName: from.name,
      toName: to.name,
      direct: prev ? prev.direct || direct : direct,
      worthTaking: meta.isMidpoint,
      sentence,
    });
  }
}

/** Extract explicit sentence-scoped directional/route-opening claims between cast places. */
export function extractRouteClaims(
  parts: { situation?: Json; consequences?: Json },
  names: SlotNames,
): RouteClaim[] {
  const places = [...names.entries()]
    .map(([id, name]) => ({ id, name: name.trim() }))
    .filter((p) => p.name.length > 0)
    .sort((a, b) => b.name.length - a.name.length);
  if (places.length < 2) return [];

  const claims = new Map<string, RouteClaim>();
  for (const { field, value, isMidpoint } of claimableFields(parts)) {
    for (const sentence of value.split(/(?<=[.!?])\s+/)) {
      const trimmed = sentence.trim();
      for (const clause of sentence.split(/[;]+|,?\s+\b(?:but|yet|so)\b\s+/i)) {
        addClauseClaims(clause, trimmed, places, { field, isMidpoint }, claims);
      }
    }
  }
  return [...claims.values()];
}

function formatIssueReason(
  issue: RouteClaimIssue,
  claim: RouteClaim,
  check: RouteClaimCheck,
  s: Skeleton,
): string {
  switch (issue) {
    case "missing-route":
      return claim.direct
        ? `no direct link connects "${claim.fromName}" to "${claim.toName}" on the map`
        : `no route connects "${claim.fromName}" to "${claim.toName}" on the map without crossing the climax`;
    case "unreachable-goal":
      return `the path via "${claim.fromName}" and "${claim.toName}" does not connect the entry to the climax`;
    case "over-clock":
      return `taking "${claim.fromName}" to "${claim.toName}" to the climax costs ${check.totalCost} ${s.clock.unit}, leaving no room before the ${s.clock.length} ${s.clock.unit} clock runs out`;
    case "slower-than-unopposed":
      return `an already open unopposed route from "${claim.fromName}" to the climax takes ${check.unopposedCost} ${s.clock.unit}, which is faster than going via "${claim.toName}" (${(check.claimCost ?? 0) + (check.onwardCost ?? 0)} ${s.clock.unit})`;
  }
}

/** Evaluate all route claims in `parts` against the skeleton and report mismatches. */
export function findRouteClaimMismatches(
  parts: { situation?: Json; consequences?: Json },
  skeleton: Skeleton,
  names: SlotNames,
): RouteClaimMismatch[] {
  const out: RouteClaimMismatch[] = [];
  for (const claim of extractRouteClaims(parts, names)) {
    const check = evaluateRouteClaim(skeleton, claim.fromId, claim.toId, {
      direct: claim.direct,
      worthTaking: claim.worthTaking,
    });
    if (check.ok) continue;
    const reasons = check.issues.map((issue) =>
      formatIssueReason(issue, claim, check, skeleton),
    );
    out.push({
      field: claim.field,
      fromId: claim.fromId,
      toId: claim.toId,
      fromName: claim.fromName,
      toName: claim.toName,
      issues: check.issues,
      message: `${claim.field} claims a route from "${claim.fromName}" to "${claim.toName}", but ${reasons.join("; ")}`,
    });
  }
  return out;
}

/** Stage 3 soft-retry problems for `escalationBeats` and `discoveries` only. */
export function stage3RouteClaimProblems(
  consequences: Json,
  skeleton: Skeleton,
  names: SlotNames,
): string[] {
  return findRouteClaimMismatches({ consequences }, skeleton, names).map(
    (m) => `${m.message}; rewrite it to match the fixed routes and clock`,
  );
}

/** Stage 4 continuity hint naming detected route/clock clashes, or empty string. */
export function routeClaimHint(
  parts: { situation?: Json; consequences?: Json },
  skeleton: Skeleton,
  names: SlotNames,
): string {
  const mismatches = findRouteClaimMismatches(parts, skeleton, names);
  if (mismatches.length === 0) return "";
  return ` These route claims clash with the fixed map or clock: ${mismatches.map((m) => m.message).join(" | ")}. Treat them as continuity failures (and timeline failures if they exceed the clock) and rewrite only the prose in those fields to match the locked routes and clock without altering any graph links.`;
}

/** Format the locked Routes and Clock lines for Stage 3's structure block. */
export function routeAndClockBlock(routes: string, clock: string): string {
  const lines = [
    routes ? `- Routes: ${routes}` : "",
    clock ? `- Clock: ${clock}` : "",
  ].filter(Boolean);
  return lines.length > 0 ? `${lines.join("\n")}\n` : "";
}
