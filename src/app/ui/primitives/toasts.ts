import { createToaster } from "@ui-sdk/solid/toast";

/**
 * The app's toasts: one facade (`toasts.info(...)` and the rest) over ui-sdk's
 * toast queue, which `<Toaster />` shows. ui-sdk owns the queue, the timers
 * (paused while the pointer or focus is in the stack, or the window is away),
 * the announcements and the top layer; this file keeps the calls the app
 * already makes and what each one has always meant.
 */

export type ToastTone = "info" | "success" | "error";

export interface ToastAction {
  readonly label: string;
  readonly onPress: () => void;
}

export interface ToastOptions {
  readonly id?: string;
  readonly title: string;
  readonly message?: string;
  readonly tone?: ToastTone;
  readonly autoClose?: number | false;
  readonly dismissible?: boolean;
  readonly action?: ToastAction;
}

/** Ours, not ui-sdk's shared queue, so nothing else in the page can post into it. */
export const queue = createToaster();

/**
 * The top layer stacks by showing order, so a dialog opened after the first
 * toast sits above the whole stack and dims it. Showing the region again puts
 * it back on top: after each new toast, and when a dialog opens (`Dialog`).
 * Toasts have always shown above dialogs here.
 */
export const raiseToasts = (): void => {
  const region = document.querySelector<HTMLElement>('[data-slot="toast-region"]');
  if (region === null || !region.matches(":popover-open")) return;
  region.hidePopover();
  region.showPopover();
};

/** A toast's tone survives its loading phase: `progress` then `update` keeps it unless told otherwise. */
const tones = new Map<string, ToastTone>();

let counter = 0;
const nextId = (): string => {
  counter += 1;
  return `toast-${counter}`;
};

/** `false` stays until dismissed; a number is milliseconds; nothing is five seconds. */
const durationOf = (autoClose: number | false | undefined): number =>
  autoClose === false ? Infinity : (autoClose ?? 5000);

const show = (options: ToastOptions, loading = false): string => {
  const id = options.id ?? nextId();
  const tone = options.tone ?? "info";
  tones.set(id, tone);
  queue({
    id,
    type: loading ? "loading" : tone,
    title: options.title,
    description: options.message,
    duration: loading ? Infinity : durationOf(options.autoClose),
    dismissible: options.dismissible ?? true,
    onDismiss: () => tones.delete(id),
    ...(options.action === undefined
      ? {}
      : { action: { label: options.action.label, onAction: options.action.onPress } }),
  });
  requestAnimationFrame(raiseToasts);
  return id;
};

const present = (id: string): boolean => queue.toasts().some((each) => each.id === id);

export const info = (options: ToastOptions): string => show({ ...options, tone: "info" });
export const success = (options: ToastOptions): string => show({ ...options, tone: "success" });
export const error = (options: ToastOptions): string =>
  show({ ...options, tone: "error", autoClose: options.autoClose ?? false });

/** A loading toast: a spinner, no timer, until `update` says how it ended. */
export const progress = (options: ToastOptions): string => show(options, true);

/**
 * How a toast (usually a `progress`) ended: its new words and tone, no spinner,
 * and a fresh timer. An error that finds its toast gone is shown anyway; any
 * other update to a dismissed toast is dropped.
 */
export const update = (id: string, options: Omit<ToastOptions, "id">): void => {
  if (!present(id)) {
    if (options.tone === "error") error({ ...options, id });
    return;
  }
  const tone = options.tone ?? tones.get(id) ?? "info";
  tones.set(id, tone);
  queue.update(id, {
    type: tone,
    title: options.title,
    description: options.message,
    dismissible: options.dismissible ?? true,
    duration: durationOf(tone === "error" ? (options.autoClose ?? false) : options.autoClose),
  });
};

/** New words for a toast still loading; it stays a spinner. */
export const advance = (id: string, options: Pick<ToastOptions, "title" | "message">): void => {
  if (!present(id)) return;
  queue.update(id, { title: options.title, description: options.message });
};

export const dismiss = (id: string): void => {
  queue.dismiss(id);
};
