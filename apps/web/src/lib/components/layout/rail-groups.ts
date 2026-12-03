import { NAV_ACTIVITIES, type NavActivity, type NavItem } from "./nav-items";

export interface RailGroup {
  activity: NavActivity;
  label: string;
  items: NavItem[];
}

const LABELS: Record<NavActivity, string> = {
  world: "World",
  prepare: "Prepare",
  play: "Play",
  utility: "Utilities",
};

/**
 * The desktop rail's groups (#5460), in activity order. Every group is returned,
 * even an empty one, because Utilities may hold nothing but Cif. The labels are
 * accessible names only: no bar shows text.
 */
export function railGroups(items: NavItem[]): RailGroup[] {
  return NAV_ACTIVITIES.map((activity) => ({
    activity,
    label: LABELS[activity],
    items: items.filter((item) => item.activity === activity),
  }));
}
