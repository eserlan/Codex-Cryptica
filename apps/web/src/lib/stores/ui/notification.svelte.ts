export interface NotificationAction {
  label: string;
  run: () => void;
}

/** How long a dismissed series must pause before it may show toasts again. */
const SERIES_QUIET_MS = 30_000;

export class NotificationStore {
  notification = $state<{
    message: string;
    type: "success" | "info" | "error";
    persistent: boolean;
    action?: NotificationAction;
    series?: string;
  } | null>(null);

  /** Dismissed series, with the time until which each stays quiet. */
  private quietSeries = new Map<string, number>();

  private notificationTimeoutId: number | null = null;
  globalError = $state<{ message: string; stack?: string } | null>(null);

  confirmationDialog = $state<{
    open: boolean;
    title: string;
    message: string;
    confirmLabel?: string;
    cancelLabel?: string;
    isDangerous?: boolean;
    resolve: ((value: boolean) => void) | null;
  }>({
    open: false,
    title: "",
    message: "",
    resolve: null,
  });

  notify(
    message: string,
    type: "success" | "info" | "error" = "success",
    persistent = false,
    action?: NotificationAction,
  ) {
    if (this.notificationTimeoutId !== null) {
      clearTimeout(this.notificationTimeoutId);
      this.notificationTimeoutId = null;
    }

    this.notification = {
      message,
      type,
      persistent,
      ...(action ? { action } : {}),
    };
    if (!persistent) {
      this.notificationTimeoutId = setTimeout(
        () => {
          this.notification = null;
          this.notificationTimeoutId = null;
        },
        this.getDisplayDuration(type, action),
      ) as unknown as number;
    }
  }

  /**
   * Shows an info toast that is one of a run, such as edits from ChatGPT. Once
   * the user dismisses one, the rest of the run stays quiet.
   */
  notifySeries(series: string, message: string, action?: NotificationAction) {
    const now = Date.now();
    if (now < (this.quietSeries.get(series) ?? 0)) {
      this.quietSeries.set(series, now + SERIES_QUIET_MS);
      return;
    }
    this.quietSeries.delete(series);
    this.notify(message, "info", false, action);
    if (this.notification) this.notification.series = series;
  }

  /** The user closed the toast, as opposed to it running out. */
  dismissNotification() {
    const series = this.notification?.series;
    if (series) this.quietSeries.set(series, Date.now() + SERIES_QUIET_MS);
    this.clearNotification();
  }

  private getDisplayDuration(
    type: "success" | "info" | "error",
    action?: NotificationAction,
  ): number {
    return type === "error" || action ? 12000 : 5000;
  }

  /** Runs the toast's action once and clears the toast. */
  runNotificationAction() {
    const action = this.notification?.action;
    this.clearNotification();
    action?.run();
  }

  clearNotification() {
    if (this.notificationTimeoutId !== null) {
      clearTimeout(this.notificationTimeoutId);
      this.notificationTimeoutId = null;
    }
    this.notification = null;
  }

  setGlobalError(message: string, stack?: string) {
    this.globalError = { message, stack };
  }

  clearGlobalError() {
    this.globalError = null;
  }

  async confirm(options: {
    title: string;
    message: string;
    confirmLabel?: string;
    cancelLabel?: string;
    isDangerous?: boolean;
  }): Promise<boolean> {
    if (this.confirmationDialog.open) {
      return Promise.resolve(false);
    }

    this.confirmationDialog = {
      open: true,
      ...options,
      resolve: null,
    };

    return new Promise((resolve) => {
      this.confirmationDialog.resolve = resolve;
    });
  }

  resolveConfirmation(result: boolean) {
    if (this.confirmationDialog.resolve) {
      this.confirmationDialog.resolve(result);
    }
    this.confirmationDialog = {
      open: false,
      title: "",
      message: "",
      resolve: null,
    };
  }

  disconnect() {
    if (this.confirmationDialog.open && this.confirmationDialog.resolve) {
      this.resolveConfirmation(false);
    }
    this.clearNotification();
  }
}

const KEY = "__codex_notification_store__";
export const notificationStore: NotificationStore =
  (globalThis as any)[KEY] ??
  ((globalThis as any)[KEY] = new NotificationStore());
