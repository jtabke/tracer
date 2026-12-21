import type { EditingContext } from "./editing-context.ts";
import type { ChangesetResult } from "../../src/application/commands.ts";

type Options = Pick<EditingContext, "dialog" | "app" | "notify" | "render"> & {
  state: { saving: boolean; readBlocked: boolean };
  blocked(): boolean;
  unknown(): boolean;
  schemaVersion(): number;
  busy(locked: boolean, saving?: boolean): void;
  save: typeof import("./native-client.ts").save;
  refresh(ids: string[]): Promise<void>;
  inspect(button: HTMLButtonElement, error: HTMLElement): void;
};
type Control = HTMLButtonElement | HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
const writeControls =
  'button[type="submit"], [data-apply-field], [data-action="apply-edit"], [data-action="preview-edit"], [data-cell-preview]';
function lockControls(dialog: HTMLDialogElement) {
  const controls = [
    ...dialog.querySelectorAll<Control>(
      '#connection-form :is(input,textarea,select,button[type="button"]), #proposal-preview button[type="button"], #range-review :is(button[type="button"],select), [aria-label="Close dialog"]',
    ),
    ...document.querySelectorAll<Control>(writeControls),
  ];
  const prior = new Map(controls.map((control) => [control, control.disabled]));
  for (const control of controls) control.disabled = true;
  return () => {
    for (const [control, disabled] of prior) if (control.isConnected) control.disabled = disabled;
  };
}
function report(options: Options, error: HTMLElement | null, message: string) {
  if (!error) {
    options.notify(message);
    options.render();
    error = options.app.querySelector<HTMLElement>(".workspace-notice");
  }
  if (!error) return;
  error.textContent = message;
  if (!options.unknown()) return;
  error.classList.add("save-recovery");
  const inspect = document.createElement("button");
  inspect.type = "button";
  inspect.textContent = "Inspect saved result";
  inspect.dataset.inspectOutcome = "";
  error.append(inspect);
  inspect.onclick = () => options.inspect(inspect, error);
}
// An acknowledged write with a failed refresh is not a rejected write or an unknown outcome.
export function createWorkspaceCommit(options: Options): EditingContext["commit"] {
  const { state } = options;
  return async (
    operations,
    error = null,
    schemaVersion = options.schemaVersion(),
    basis,
    focusAfter,
  ) => {
    if (options.blocked()) return null;
    state.saving = true;
    const unlock = lockControls(options.dialog);
    options.busy(true, true);
    let saved: ChangesetResult | undefined;
    try {
      saved = await options.save(schemaVersion, operations, basis);
      const ids = saved.results.map((row) => row.id);
      if (focusAfter) ids.unshift(focusAfter);
      await options.refresh(ids);
      return saved;
    } catch (reason) {
      if (saved) state.readBlocked = true;
      const message = saved
        ? "Saved, but the refreshed project could not be loaded. Reload before editing again."
        : reason instanceof Error
          ? reason.message
          : String(reason);
      report(options, error, message);
      return null;
    } finally {
      state.saving = false;
      unlock();
      const blocked = state.readBlocked || options.unknown();
      // Releasing the in-flight lock must not release an uncertain-outcome or failed-read lock.
      if (blocked)
        document
          .querySelectorAll<Control>(writeControls)
          .forEach((control) => (control.disabled = true));
      options.busy(blocked);
    }
  };
}
