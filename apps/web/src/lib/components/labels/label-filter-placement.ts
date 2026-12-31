export const MAX_LABEL_FILTER_HEIGHT = 320;
export const VIEWPORT_EDGE_MARGIN = 8;

export interface ViewportMetrics {
  innerWidth: number;
  innerHeight: number;
  visualViewport?: {
    width: number;
    height: number;
    offsetTop: number;
    offsetLeft: number;
  } | null;
  activityBarTop?: number | null;
}

export interface LabelFilterPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/**
 * Computes Floating UI viewport padding so the portaled LabelFilter stays
 * inside the visible viewport (accounting for visualViewport / soft keyboard)
 * and above any visible PhoneActivityBar.
 */
export function computeLabelFilterPadding(
  metrics: ViewportMetrics,
  edgeMargin: number = VIEWPORT_EDGE_MARGIN,
): LabelFilterPadding {
  const layoutWidth = Math.max(0, metrics.innerWidth);
  const layoutHeight = Math.max(0, metrics.innerHeight);

  const vv = metrics.visualViewport;
  const vvTop = vv ? Math.max(0, vv.offsetTop) : 0;
  const vvLeft = vv ? Math.max(0, vv.offsetLeft) : 0;
  const vvWidth = vv && vv.width > 0 ? vv.width : layoutWidth;
  const vvHeight = vv && vv.height > 0 ? vv.height : layoutHeight;

  const vvBottom = Math.min(layoutHeight, vvTop + vvHeight);
  const vvRight = Math.min(layoutWidth, vvLeft + vvWidth);

  const hasVisibleActivityBar =
    typeof metrics.activityBarTop === "number" &&
    Number.isFinite(metrics.activityBarTop) &&
    metrics.activityBarTop > 0 &&
    metrics.activityBarTop < layoutHeight;

  const effectiveBottom = hasVisibleActivityBar
    ? Math.min(vvBottom, metrics.activityBarTop!)
    : vvBottom;

  return {
    top: Math.max(edgeMargin, Math.round(vvTop + edgeMargin)),
    left: Math.max(edgeMargin, Math.round(vvLeft + edgeMargin)),
    right: Math.max(edgeMargin, Math.round(layoutWidth - vvRight + edgeMargin)),
    bottom: Math.max(
      edgeMargin,
      Math.round(layoutHeight - effectiveBottom + edgeMargin),
    ),
  };
}

/**
 * Clamps Floating UI's availableHeight to a non-negative integer capped at
 * MAX_LABEL_FILTER_HEIGHT so short/landscape viewports never get negative CSS.
 */
export function clampLabelFilterMaxHeight(availableHeight: number): number {
  if (!Number.isFinite(availableHeight) || availableHeight <= 0) return 0;
  return Math.min(MAX_LABEL_FILTER_HEIGHT, Math.floor(availableHeight));
}

/**
 * Reads current viewport metrics and any visible PhoneActivityBar top offset.
 */
export function readLabelFilterViewportMetrics(
  win: Window = window,
): ViewportMetrics {
  const bar = win.document.querySelector<HTMLElement>(
    '[data-testid="phone-activity-bar"]',
  );
  let activityBarTop: number | null = null;
  if (bar) {
    const rect = bar.getBoundingClientRect();
    if (rect.height > 0 && rect.top > 0 && rect.top < win.innerHeight) {
      activityBarTop = rect.top;
    }
  }

  return {
    innerWidth: win.innerWidth,
    innerHeight: win.innerHeight,
    visualViewport: win.visualViewport
      ? {
          width: win.visualViewport.width,
          height: win.visualViewport.height,
          offsetTop: win.visualViewport.offsetTop,
          offsetLeft: win.visualViewport.offsetLeft,
        }
      : null,
    activityBarTop,
  };
}
