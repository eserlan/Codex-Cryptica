/**
 * Represents a specific point in time in a campaign world (legacy structure).
 */
export interface TemporalMetadata {
  year: number;
  month?: number;
  day?: number;
  label?: string;
}

/**
 * Represents a single month within a campaign calendar.
 */
export interface CalendarMonth {
  id: string;
  name: string;
  days: number;
}

/**
 * Represents an intercalary day or anchor point (e.g. Winter Solstice) in a calendar.
 */
export interface IntercalaryAnchor {
  id: string;
  name: string;
  afterMonthId?: string;
  afterDay?: number;
}

/**
 * Represents a calendar era or epoch with custom year numbering.
 */
export interface CalendarEra {
  id: string;
  name: string;
  label?: string;
  startYear: number;
  endYear?: number;
  yearAtStart?: number;
  direction?: "forward" | "backward";
}

/**
 * Resolved era details for an internal year.
 */
export interface ResolvedEra {
  era: CalendarEra;
  eraYear: number;
  formattedYear: string;
}

/**
 * Rules for how time is structured in a campaign vault.
 */
export interface WorldCalendar {
  useGregorian: boolean;
  months: CalendarMonth[];
  daysPerWeek: number;
  epochLabel?: string;
  presentYear?: number;
  revision?: number;
  anchors?: IntercalaryAnchor[];
  /**
   * Which weekday (0-indexed) falls on the calendar's epoch day 0 (year 0, day 1).
   * Used to align the month grid so that day-1 of any month lands in the correct column.
   * Defaults to 0 when absent.
   */
  epochWeekday?: number;
  /**
   * Optional ordered list of calendar eras for epoch-based year numbering.
   */
  eras?: CalendarEra[];
}

export type DatePrecision = "year" | "unit" | "day" | "anchor";

/**
 * Represents a precise date selection made in the picker.
 */
export interface DateSelection {
  precision: DatePrecision;
  year: number;
  unitId?: string;
  day?: number;
  anchorId?: string;
  label?: string;
  calendarRevision: number;
}

/**
 * A snapshot of a calendar configuration at a specific revision.
 */
export interface CalendarSnapshot {
  config: WorldCalendar;
  revision: number;
}

/**
 * Explanation and suggestion when a date is invalid against the current calendar.
 */
export interface RepairState {
  originalSelection: DateSelection;
  suggestedSelection: DateSelection;
  reason: "missing-unit" | "missing-anchor" | "day-overflow" | "stale-revision";
  requiresConfirmation: true;
}

/**
 * Represents a single column wheel state in the picker UI.
 */
export interface WheelColumnState {
  id: "year" | "unit" | "day" | "anchor";
  label: string;
  options: WheelOption[];
  selectedId: string;
  canDirectEnter: boolean;
}

/**
 * Represents an item in a scroll wheel list.
 */
export interface WheelOption {
  id: string;
  label: string;
  value: number | string;
  disabled?: boolean;
}

export interface CalendarExactDate {
  year: number;
  month: number;
  day: number;
}

export interface CalendarEventEntry {
  entityId: string;
  title: string;
  entityType: string;
  dateKind: "exact" | "approximate" | "missing";
  date: TemporalMetadata | DateSelection | null;
  exactDate?: CalendarExactDate;
  displayDateLabel: string;
  sortKey?: number;
  relatedEntityIds: string[];
  labels: string[];
}

export interface CalendarFilterInput {
  entityType?: string | null;
  labelIds?: string[];
  relatedEntityIds?: string[];
}

export interface CalendarDayCell {
  date: CalendarExactDate;
  inCurrentMonth: boolean;
  entries: CalendarEventEntry[];
  overflowCount: number;
  hiddenEntries: CalendarEventEntry[];
}

export interface CalendarMonthWeek {
  days: CalendarDayCell[];
}

export interface CalendarMonthViewModel {
  year: number;
  month: number;
  title: string;
  weeks: CalendarMonthWeek[];
}

export interface AgendaSection {
  id: string;
  label: string;
  entries: CalendarEventEntry[];
}

/**
 * Which tier of the FR-012 priority chain resolved the calendar's current date.
 */
export type CalendarCurrentDateSourceKind =
  | "entity"
  | "vaultSetting"
  | "realWorld";

/**
 * Resolved output of the FR-012 priority chain.
 * Exposed as `calendarCurrentDate` from `calendar.svelte.ts`.
 */
export interface CalendarCurrentDateSource {
  source: CalendarCurrentDateSourceKind;
  /** Resolved year/month; `day` is absent when source is `"vaultSetting"`. */
  date: { year: number; month: number; day?: number };
  /** Entity that provided the date when source is `"entity"`; null otherwise. */
  entityId: string | null;
}

/**
 * Vault-level calendar preferences (persisted subset surfaced to FR-012).
 * A `null` currentYear means the user has not configured one.
 */
export interface VaultCalendarSettings {
  currentYear: number | null;
}

export interface EntityTimelineRow {
  eventId: string;
  title: string;
  dateKind: "exact" | "approximate" | "missing";
  displayDateLabel: string;
  isRange: boolean;
  sortKey: number | undefined;
  eventCategory: string | undefined; // from event.labels, never the entity-type value "event"
  summary: string | undefined; // trimmed snippet from content
  participantTitles: string[]; // related entity titles excluding the subject
}

export interface EntityTimelineGroup {
  kind: "dated" | "undated";
  label: string;
  rows: EntityTimelineRow[];
}

export interface EntityTimeline {
  groups: EntityTimelineGroup[];
  isEmpty: boolean;
}
