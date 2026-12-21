import type { TableDraft } from "./table-model.ts";

// Bind the position to the exact in-memory draft, never a reusable key or column number.
export function tableCaret() {
  const positions = new WeakMap<
    TableDraft,
    { name: string; start: number | null; end: number | null }
  >();
  function remember(form: HTMLFormElement, draft: TableDraft, signal: AbortSignal) {
    const capture = (event: Event) => {
      const control = event.target;
      if (!(
        control instanceof HTMLInputElement ||
        control instanceof HTMLTextAreaElement ||
        control instanceof HTMLSelectElement
      ))
        return;
      if (!control.name) return;
      const text = control instanceof HTMLSelectElement ? null : control;
      positions.set(draft, {
        name: control.name,
        start: text?.selectionStart ?? null,
        end: text?.selectionEnd ?? null,
      });
    };
    for (const event of ["focusout", "select", "input", "keyup", "pointerup"])
      form.addEventListener(event, capture, { signal });
  }
  function resume(form: HTMLFormElement, draft?: TableDraft) {
    const saved = draft && positions.get(draft);
    if (!saved) return;
    const control = form.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
      `[name="${CSS.escape(saved.name)}"]`,
    );
    if (control && !(control instanceof HTMLSelectElement) && saved.start !== null)
      control.setSelectionRange(saved.start, saved.end);
    return control;
  }
  return { remember, resume };
}
