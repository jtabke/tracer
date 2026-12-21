type Header = {
  state: {
    selected: string;
    perspective: string;
    matrixMode: string;
    edge: string | null;
    event: number;
    revision: number;
    readBlocked: boolean;
    saving: boolean;
    settingsOpen: boolean;
    evidenceOpen: boolean;
    evidenceDirty: boolean;
    artifactFull: boolean;
    pathLinkIds: Set<string> | null;
    investigation: { event: number } | null;
  };
  native: boolean;
  head: number;
  count: number;
  page: "assessments" | "verification" | "schema" | false;
  engineering: boolean;
  pendingTable: boolean;
  pendingMatrix: boolean;
  resume?: import("./property-edits.ts").Owner;
  databasePicker(): string;
  assessmentSubject(): unknown;
  mono(key: string): string;
  icon(view: string): string;
};
function tabs({ native, state, pendingTable, pendingMatrix, icon }: Header) {
  const views = native ? ["graph", "table", "matrix", "history"] : ["graph", "matrix", "history"];
  const buttons = views.map((view) => {
    const label = view[0].toUpperCase() + view.slice(1);
    const pending =
      view !== state.perspective &&
      ((view === "table" && pendingTable) || (view === "matrix" && pendingMatrix));
    return `<button data-view="${view}" ${pending ? `data-resume title="Return to pending ${label} edits" aria-description="Return to pending edits"` : ""} aria-pressed="${state.perspective === view}">${icon(view)}${label}</button>`;
  });
  return `<nav class="view-switch workspace-perspectives" aria-label="Workspace perspective">${buttons.join("")}</nav>`;
}
export function workspaceHeader(options: Header) {
  const { state, native, head, count, page, engineering, databasePicker, assessmentSubject, mono } =
    options;
  const workspaceTabs = tabs(options);
  function renderCreateRecordAction() {
    return native
      ? `<button data-action="create-record" ${state.revision !== head || state.readBlocked || state.saving ? "disabled" : ""}>Create record</button>`
      : "";
  }
  function renderSelectionActions() {
    return state.artifactFull
      ? `<button data-action="back-workspace">← Back to ${state.perspective}</button>`
      : state.perspective === "history"
        ? `<button data-action="inspect-revision">Explore potential impact ↗</button>`
        : state.pathLinkIds && state.investigation
          ? `<button data-action="return-change">← Change r${state.investigation.event}</button><button data-action="details">Inspect</button>`
          : `<button data-action="details">${mono(state.selected)} · Inspect</button>`;
  }

  function renderAssessmentAction() {
    return native &&
      !state.evidenceOpen &&
      !(state.revision === head && (state.investigation || state.evidenceDirty))
      ? `<button data-action="assess-evidence" ${state.revision !== head || !assessmentSubject() ? "disabled" : ""}>${state.evidenceDirty ? "Resume evidence review" : "Review changed evidence"}</button>`
      : "";
  }

  function renderWorkspaceHeading() {
    if (page)
      return { assessments: "Change assessments", verification: "Verification", schema: "Model" }[
        page
      ];
    if (state.settingsOpen) return "Project settings";
    if (state.evidenceOpen) return "Evidence review";
    if (state.artifactFull) return "Artifact";
    if (state.perspective === "table") return "Records";
    if (state.perspective === "history") return `History · r${state.event}`;
    if (state.perspective === "matrix")
      return state.matrixMode === "traceability" ? "Traceability" : "Relationships";
    return engineering ? "Requirement trace" : "Connections";
  }

  function resumeAction() {
    const { resume } = options;
    if (
      !resume ||
      state.revision !== head ||
      state.evidenceOpen ||
      resume.toLowerCase() === state.perspective
    )
      return "";
    return `<button class="resume-edit" data-action="resume-${resume.toLowerCase()}">Resume ${resume} edit</button>`;
  }
  function renderContextActions() {
    if (page) return "";
    return state.settingsOpen
      ? '<button data-action="workspace">Back to workspace</button>'
      : (resumeAction() || renderCreateRecordAction()) +
          renderAssessmentAction() +
          renderSelectionActions();
  }
  return {
    header: `<header class="topbar"><button class="navigation-toggle" data-action="open-navigation" aria-label="Open navigation" aria-haspopup="dialog">☰</button><div class="crumb">${databasePicker()}<span>/</span><button data-action="reset">${engineering ? "Requirement trace" : "Connections"}</button></div>${workspaceTabs}<button class="search-button" data-action="search">Search <kbd>⌘ K</kbd></button></header>`,
    context: `<section class="context details-visible"><div><h1>${renderWorkspaceHeading()}</h1><p>${mono(state.selected)}${state.edge ? " · Relationship selected" : ""}${state.perspective === "matrix" || state.perspective === "table" ? "" : ` &nbsp; / &nbsp; ${count} artifacts`}${state.revision !== head ? ` &nbsp; / &nbsp; r${state.revision} · read-only` : ""}</p></div><div class="context-actions">${renderContextActions()}</div></section>`,
  };
}
