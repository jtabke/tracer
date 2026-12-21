# Workspace reference

Start with [Explore an example](getting-started.md#explore-an-example) or [Start your own project](getting-started.md#start-your-own-project). This reference covers additional editing, evidence, configurations and the retained Development map.

## Primitives: what to create and when

Tracer uses one model for engineering information and its supporting context. **Model what you need to manage independently. Reference supporting material. Capture exactly what a conclusion used.** Your project chooses its vocabulary; requirements, components, risks and test plans are examples, not mandatory built-in types.

The concepts below are not all independent primitives. Entities, directed relationships and their identified native states form the structural foundation, governed by the schema and history. A **resource** is an entity capability; a **reference** specializes a relationship. Observations, evaluation receipts and reviews are specialized immutable capture operations. In particular, a **review is an assessment of a captured result's applicability**, not another basic engineering object you must add to your project model. Its dedicated operation preserves the comparison and enforces the review rules. See the [reducibility audit](../development/archive.md#engineering-history) for the design reasoning and alternatives.

| Concept                  | What it means                                                                                                                                             | Use it for                                                                                                                                                                                  |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Model / schema**       | The project's record types, fields and allowed relationship types/directions.                                                                             | Define what a requirement contains and which types it may connect to. Permissions describe allowed data; they do not prove completeness or success.                                         |
| **Engineering record**   | A managed item with stable identity, typed fields and native history. The API calls it an entity; screens also call it an item or artifact.               | A requirement, component, decision, test plan or assessment you need to find, revise and connect independently. Renaming it does not create a new identity.                                 |
| **Resource**             | A reusable information identity with a label and optional stable external source identity. It need not have a project engineering type.                   | A specification, interview, repository file or test report referenced by several records. A resource capability can also belong to a managed record; these are not competing copies.        |
| **Relationship**         | A typed, directed connection with its own identity, fields and history.                                                                                   | “Requirement allocated to component” or “requirement checked by plan.” Your schema defines the vocabulary and allowed endpoints. A link does not prove satisfaction.                        |
| **Contextual reference** | A relationship qualified with the material's role, an optional selector/explanation and current or pinned state.                                          | “This requirement uses section 4.2 of this specification as its definition source.” Two passages may have separate reference identities pointing to the same resource.                      |
| **Captured state**       | The exact native version or external observation selected for a use. An observation records availability, location, time and hash/commit where available. | Explain which requirement revision or report content was used. A hash identifies observed bytes; it does not store those bytes or establish their meaning.                                  |
| **Evaluation receipt**   | An immutable recorded outcome with captured output, explicitly declared inputs, schema and provenance.                                                    | Record a test, analysis or engineering conclusion against identified criteria, article, procedure and supporting material. A test plan or cited report alone is not an executed evaluation. |
| **Review decision**      | A reasoned judgment tied to a particular comparison of a receipt's inputs.                                                                                | Record Accepted, Acknowledged or Needs reevaluation without rewriting the original result or clearing detected changes.                                                                     |

Records/resources and relationships/references share native identity and history; observations, receipts and reviews have identified append-only capture history. A reference is a qualified relationship, not a second citation database. A resource can later become a managed record under the same identity if the project's fields and link permissions allow it. There is no need to create a universal “Evidence” type or one managed record per excerpt.

### Decide where information belongs

- **Put text in a field** when it is part of the record's own definition: a requirement statement, rationale or acceptance criterion. Use the project's declared fields; there are no mandatory universal field names.
- **Create a separate record** when the thing needs its own identity, edits, ownership context or relationships: a component, decision, reusable test plan or independently tracked document.
- **Add a resource and reference** when material explains or defines something but does not need a separate engineering lifecycle. Reuse the existing resource for another passage or another record; explain why each use matters.
- **Record an evaluation** when you have an actual outcome to preserve. Declare what was used; citing material, linking a plan or reaching a record through the graph does not automatically make it an evaluation input.
- **Record a review** when deciding whether a captured result still applies. Keep that judgment separate from both the original outcome and the detected changes.

For example, copy the engineering requirement you intend to manage into its statement field, then reference the authoritative source section. An interview passage can support a user need without becoming another requirement. If the specification itself needs controlled ownership and links, manage it as a record with resource capability rather than creating a duplicate document identity.

### Example: a power requirement and its verification

This is a modeling example with simulated results, not product verification. Type and relationship names are illustrative and must be defined in your project model.

| Information                                                                       | Representation                                                                                                | Why                                                                                                                                                                        |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| “The product shall consume no more than 20 W in normal operation.”                | Requirement record `REQ-POWER`, with statement, acceptance criterion and rationale.                           | Engineers manage and revise the obligation.                                                                                                                                |
| Customer specification, revision C, section 4.2                                   | One resource plus a **definition** reference from the requirement, pinned to the observed revision C content. | Retain the authoritative source and the reason for this use without duplicating the document.                                                                              |
| Product revision A                                                                | Component/article record with the tested revision explicitly declared.                                        | Identify the candidate that was assessed.                                                                                                                                  |
| Power measurement procedure P1                                                    | Verification-plan record linked to the requirement and article as appropriate.                                | Preserve the planned method separately from an execution.                                                                                                                  |
| Run A at 23 °C in normal mode                                                     | A test-run record with conditions, if runs need independent management.                                       | Conditions and activities can differ between executions.                                                                                                                   |
| Report showing a measured peak of 19 W                                            | Resource plus a **supporting result** reference from the run.                                                 | Preserve the reported material and its interpretation.                                                                                                                     |
| “SIMULATED PASS: 19 W ≤ 20 W for article A under P1 and the recorded conditions.” | Evaluation receipt for a managed power-assessment record.                                                     | Preserve the conclusion with explicit inputs: criterion, article revision, procedure, run/conditions, source/report observations and any relevant reference relationships. |

Keep a stable assessment output if a later receipt will explicitly supersede this one. A repeat run can have its own record and conditions as inputs. Supersession requires the same output identity and retains the original receipt; unrelated run identities do not automatically replace each other. These project record types are optional modeling choices, not extra core primitives. For controlled criterion results and case-level replacement accounting, use the [requirement verification capability](#requirement-verification); generic receipt supersession and explicit verification-result selection are different operations.

### Use the primitives in the application

1. Open **Model** to inspect the project's types, fields and allowed connections. Create the requirement, article and plan using those definitions. Use **Add relationship** to connect independently managed records.
2. To cite material, first configure a relationship family that explicitly permits references and resource targets. See the [reference-family example](../reference/developer-reference.md#local-resources-and-contextual-references); the Engineering starter does not automatically supply every reference family. Select the subject and open **References and supporting material**. Choose an existing resource or create one, give the use a role and explanation, and identify the section or passage.
3. For a local file, enter its path and choose **Observe file**. Choose current or deliberately pin an observed state. Location is separate from identity: after a move, keep the resource identity and observe its new location. Similar titles, paths or hashes do not automatically merge resources.
4. When recording an evaluation, select its output and explicitly declare the actual inputs and their state/field scope. **Project settings → Advanced → Evaluation records → Record native-input receipt** handles native inputs; the reference task and [headless reference/evaluation API](../reference/developer-reference.md#local-resources-and-contextual-references) also support captured content and direct relationship inputs. Record a real outcome, or clearly label a simulated one.
5. After changing a native input or explicitly observing changed external content, choose **Review changed evidence** on the affected record to open Evidence review. Inspect captured/current inputs, then **Review receipt** and record a reasoned decision. Returning to the graph or opening another view does not itself record a judgment.

Saving creates guarded native changes; rejected/conflicting saves retain proposals for deliberate correction. Finish or discard drafts before reloading. File/Git observations are explicit local operations, not continuous synchronization or a general cloud-document integration. See the [developer reference](../reference/developer-reference.md#offline-evaluation-workflow) for exact API/CLI selectors, guards and limits.

### Understand versions, change and uncertainty

**Identity answers “which thing?”; captured state answers “which version or content?”** A resource's native version covers its Tracer annotations. Its external content can change while that native version stays the same.

| Selection or result    | Meaning                                                                                              | What to do                                                                                                                        |
| ---------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| **Current reference**  | Uses the latest recorded/observed state. It does not promise a live source check.                    | Observe external content explicitly when you need a newer state.                                                                  |
| **Pinned reference**   | Selects an exact native revision or external observation; later changes do not silently retarget it. | Inspect selected versus latest state and deliberately adopt a different pin if appropriate.                                       |
| **Evaluation capture** | Freezes the declared inputs/output and outcome used for that conclusion.                             | Capture a new receipt for a new execution; preserve the old one.                                                                  |
| **Freshness: changed** | Declared input scope differs from what the receipt captured.                                         | Assess relevance. Change is not an automatic failed test or invalid historical result.                                            |
| **Freshness: unknown** | Available recorded information cannot establish the comparison. Known changes may also be present.   | Resolve missing information or record Needs reevaluation; unknown input state cannot be accepted as known.                        |
| **Review: accepted**   | A reviewer accepted the explained comparison context.                                                | Read the rationale and scope. Acceptance does not erase drift, change the outcome or automatically mark the requirement verified. |

In the power example, changing the criterion from 20 W to 18 W leaves the original “19 W ≤ 20 W” outcome intact and makes the relevant input comparison changed. That receipt still explains the original assessment; applicability to the new criterion needs review or another execution. An unrelated rationale edit can leave a field-scoped comparison unchanged. A later relevant change requires renewed assessment even if an earlier comparison was accepted.

A different whole-file hash does not prove that section 4.2 changed, and an unchanged native annotation does not prove external content is current. Passage resolution remains unknown in the local slice. Observations retain metadata, not external file bytes: preserve the source content separately when reproducibility requires it. Pinning a hash is not a document archive.

### Reuse information across views and milestones

Graph, Table, Matrix, History and evidence views project the same identities and links. A different presentation does not create another engineering model or infer an evidence dependency. Structural coverage means qualifying connections exist; it does not mean the requirement passed a test.

A **configuration** captures explicitly selected native member and relationship revisions, observed-content selections and declared scope/context. Older native-only captures retain their original omissions; omitted topology or content stays unknown. A **baseline** captures a committed native project state, including schema and topology. Neither retains external file bytes or proves release readiness. Named **Table collections** and **Matrix configurations** are instead saved presentation recipes. Neither pins the engineering versions shown.

For implementation contracts, see [primitive contracts for extension](../architecture.md#primitive-contracts-for-extension). For exact source/state selectors, receipt inputs and commands, use the [developer reference](../reference/developer-reference.md#local-resources-and-contextual-references).

## Workspace navigation

The desktop sidebar opens **Workspace**, **Next work**, **Configurations**,
**Verification** and **Change assessments** directly. **Model**, **Documentation**
and **Project settings** sit below. Graph, Table, Matrix and History remain perspectives
on the same selected record and revision.

At 760px and below, **Open navigation** (☰) opens the same destinations in a side
drawer. Close it with ×, Escape or a backdrop click. Keyboard focus stays in the
drawer and returns to a usable control after dismissal, including after resize.

**Project settings** is a workspace page with visible **Import & export** and
**Advanced** sections. Advanced holds evaluation records, the retained Development
map and manual refresh. Refresh is also prominent when workspace reads fail;
uncertain saves still require inspection rather than replay.

Use **Create record** in the workspace. The inspector places editing, connections
and references beside the selected identifier. **Next work**, **Model** and
**Documentation** keep their direct navigation. Search / ⌘K includes every task,
with the selected record's identifier on record-specific commands. Use **Project task**
in an open task or model-page header for the complete catalog. **Return to workspace**
returns to the perspective, selection and revision you left.

Switching tasks keeps their in-session drafts. It does not save them, adopt a new
basis or acknowledge an uncertain mutation. Unsaved drafts still do not survive
reload or closing the tab. Tasks that require a selected record are disabled when
no record is selected. The task selector supports normal keyboard selection;
Escape closes a task dialog and returns to the workspace.

![Desktop sidebar in the shared workspace](../images/aster-workbench-navigation-desktop.png)

_Desktop navigation uses the existing Atlas visual language; the graph, selected record and revision remain visible._

![Mobile navigation drawer](../images/aster-workbench-navigation-mobile.png)

_The same destinations in a mobile side drawer, over the retained workspace. These are production UI captures from a fictional project, not a different visual theme._

## Configuration changes

Open **Configurations** to work with a named engineering change.

1. Use **Capture configuration** to prepare explicit native members,
   relationships and observed resource content. Inspect scope and omitted/unknown
   states before capturing; a capture does not establish complete project coverage.
2. Use **Compare configurations** to select the exact before/after pair. Apply
   that pair deliberately; refreshing live evidence does not replace its states.
3. Inspect record, relationship/reference and observed-content differences.
   Whole-document change does not establish that a referenced passage changed.
4. Use **Assess displayed pair** for a reasoned scope and follow-up actions.
   Verification can target the selected after configuration; only an actual
   controlled conclusion can account for required re-verification.

The same **Project task** selector moves between Configurations, Change
assessments and Verification while their drafts remain mounted. Existing guarded
handoff controls carry the exact selected pair/target; manually switching tasks
alone does not invent a handoff or change an already selected candidate. See the
[configuration workspace reference](../reference/developer-reference.md#use-the-configuration-workspace)
for detailed authoring and service bounds.

## Requirement verification

Open **Verification** to manage an explicit requirement-to-verification case. **Change assessments** track scoped judgments and follow-up actions; **Evidence review** judges individual captured results' applicability; Verification records the criterion outcomes and controlled conclusion. Neither a plan link nor an accepted evidence review establishes a passing result.

A project must supply a native `requirement_verification` application-model descriptor and permitted requirement, method, case and activity types. The descriptor binds project field names, relationship roles, state/outcome labels and the policy for assessed design changes. Existing schemas are not upgraded automatically. See the [model installation and headless contracts](../reference/developer-reference.md#controlled-verification-cases-and-execution-capture).

Verification opens as a full workspace page in the shared workbench. The sidebar, mobile navigation and Search remain available. **Criteria**, **Results** and **Supporting evidence** move within the page without unmounting editors or reviews. The sticky scope strip distinguishes Proposed, Prepared and Recorded basis and names the exact requirement version, native basis revision and configuration target (or current-head policy). These are independent of the investigation revision shown beside **Back to investigation**.

For a selected record whose type is explicitly bound by an installed verification model, choose **Verify this requirement** in the inspector. It carries the saved identity/version into a preparation proposal, not a verified result. Choose a model and prepare the basis explicitly; no configuration or case is selected automatically. A subsequent contextual request retains an existing draft until you explicitly replace it. If the requested requirement changed, **Adopt displayed requirement version** deliberately clears the previous preparation/ranges while retaining the title and purpose. Unsaved workspace field edits are not verification inputs until saved.

1. Choose **New verification**, select the model and requirement (or keep the contextual proposal), and prepare the current basis. Highlight exact acceptance passages or choose an entire acceptance field; give each criterion a stable identity. Assign methods through the declared requirement-to-method connections. Declare complete or partial source coverage and explain the scope. Complete coverage must account for all acceptance text, and every declared criterion needs its method obligations before verification can conclude.
2. **Record activity** with a declared method, actual conditions and explicit observations, rationale and outcome for each assigned criterion. Outcomes are passed, failed, blocked or not run, with project-configured labels. Recording `not_run` does not claim the method executed. Choose an earlier recorded activity only when deliberately interpreting its exact original requirement/method inputs; retain the original receipt and explain the interpretation.
3. Add relevant supporting native fields, observed content or direct connections. The model, governing basis and owned activity membership are captured automatically. Selecting an external record's native annotations does not capture its file bytes. Inspect saved activities to see their exact input versions and any separate original-activity comparison.
4. **Choose results** explicitly for each criterion/method obligation. Account for every activity as selected, historical or superseded, with rationale and an appropriate replacement where required. A later failure or partial activity cannot silently disappear behind an older pass. Failed results remain failed even when superseded.
5. Read the outstanding-work explanation, then give a reason and **Conclude verification** when all declared obligations have applicable passing results, complete source coverage and current accounting. The conclusion applies to this case's scope; it does not rewrite a global requirement status or establish release approval or user validation.
6. After a relevant change, refresh and inspect the affected activity. **Compare and review activity inputs** opens the shared exact comparison and review controls. A review cannot override changed governing criteria/methods or turn a failed result into a pass. Where the pinned policy permits assessed design changes, explicitly reselect results after review. Otherwise reopen, revise the basis if needed, record new activity, account for the retained history and conclude again.

**Back to investigation**, sidebar navigation and Search retain in-session verification drafts while preserving the investigation's selection, perspective, revision and camera. Confirmed writes still refresh the live workspace to the returned head; they do not rewrite historical bases. Page reading position and active field/caret survive shell rerenders and resize. Refresh retains draft text, but changed preparation requires explicit adoption before saving. A failed read pauses writes. An uncertain save uses **Save recovery** to inspect the original command outcome; it never automatically replays the proposal. Reload retains saved engineering work but discards unsaved drafts after the existing warning; reopen Verification and select the saved case. Input-review drafts also remain mounted when returning to activity inspection; save or discard them before authoring or concluding.

![Verification workspace with an exact configuration target](../images/verification-workspace-desktop.png)

_The shared page retains its declared requirement/version, native basis and exact configuration target. This synthetic case is open and has no recorded execution; the screenshot is not physical or representative-user validation._

![Verification workspace on a narrow screen](../images/verification-workspace-mobile.png)

_The same controlled scope and draft owner on mobile, with the project navigation and return path retained._

The retained Development map continues using its existing task dialog and the same verification owner/services. Change assessments has not been converted into a page by this slice.

The UI searches the complete bounded project snapshot and shows up to 50 matching record choices. Supporting material has explicit 25-item pages. Basis preparation currently offers the first 100 requirement-to-method connections and discloses any additional population; use the headless exact-selection contract for methods beyond that authoring limit. The application limits a basis to 25 criteria, 10 methods and 100 assignments, a case to 100 activities, and an activity to 20 additional support uses. These are explicit scope limits, not arbitrary-scale readiness.

## Scoped change assessments

For an exact captured change, start in **Configurations → Compare configurations**, apply the pair and choose **Assess displayed pair** with an explicit investigation root. Explicitly start the offered assessment, choose its model/traversal and prepare it. Pair candidate context reads the selected before/after states; later project edits do not replace them. The baseline/current workflow below remains available.

Within a pair assessment, **Verify after configuration** offers a case bound to the after capture. Prepare criteria and methods from that target, record actual results, select/account for activities and conclude. Supporting inputs distinguish selected resource defaults from independent contextual reference uses. Inspect target-qualified support judgments separately from live-head drift. Return to the assessment and attach the controlled conclusion under an action's **After-target verification conclusion**. Refresh scope and account for new candidates before completion. A raw passing report, review or link does not establish controlled verification.

Use **Change assessments** when a change needs an independently tracked scope, candidate judgments and unfinished actions. This is different from reviewing one captured receipt's applicability. The project must already contain a versioned change-assessment application model; [application-model setup](../reference/developer-reference.md#pinned-application-models) explains installation without silently changing existing projects.

1. Choose **New assessment**, select the application model/version, and enter a title and purpose. Select the changed record and a named native baseline. Choose direction, relationship kinds and depth deliberately. No relationship kinds means the root record and its declared captured uses. If there are no baselines, name and capture the current native state first.
2. Choose **Prepare assessment**, then **Open assessment**. Preparation captures the current native/model/evidence context. A competing change rejects the save and retains the proposal; refresh, inspect and explicitly adopt refreshed context. Opening freezes a complete selected traversal within the 25-candidate limit, not every possible engineering consequence. An oversized scope must be narrowed explicitly.
3. Select a candidate. Read why it was included, the recorded discovery basis and current context. Evaluation candidates retain their original outcome; the full captured-input comparison may be broader than this assessment's selected scope.
4. Choose a decision and explain the rationale. Supporting selections distinguish **Historical context** from **Must remain current**. Native record selections capture annotations; observations select external content state. A historical result does not assert that its inputs still apply today.
5. Record actions for required revision, investigation or reverification. Saved actions retain their identity. Done actions need a resolution and known support including current evidence; reverification needs a related current evaluation with explicit candidate inputs. Record the actual execution separately through Evaluations or the headless interface. A report title or output name alone does not establish verification. Waiver and unknown acknowledgment are available only under the pinned model's explicit policy.
6. Save candidate judgments. **Refresh selected scope**, with a reason, includes newly discovered results while retaining earlier obligations. A new verification receipt may itself add a candidate that needs a judgment. Complete counts and outstanding states come from the shared application service.
7. Enter a reason and choose **Complete assessment** once discovery is current and every candidate is accounted for. **Scope accounted** means that declared scope has a controlled conclusion; it is not release approval. Later changes can show **Needs reassessment** while preserving historical completion. **Reopen for reassessment** records a reason and starts explicit reassessment.

Returning to the map retains the task and its tab-local drafts. Reload preserves saved records, not unsaved forms. A refreshed candidate or project cannot silently replace a judgment's assessed basis: inspect it and choose **Adopt current assessed basis**. Failed reads retain the view/draft but pause saves. An uncertain save pauses all writes; **Refresh saved records**, inspect the exact command result, then deliberately continue. Continuing never replays the write. For an uncertain opening, inspect the recorded assessment list before deciding to prepare another creation.

Assessment names and candidates are discovered from the loaded project snapshot; searches disclose their display bounds. Server validation establishes controlled opening, judgment ownership and completion. The UI does not infer those guarantees from a record type, JSON field, graph link or authored status. See [application contracts](../architecture.md) for exact semantics and limits.

## Table

Open **Table** in the workspace or use `?view=table`. Choose a type to see one row per record, including records without connections. **Columns** shows or hides declared fields without changing the model. Filter by identifier or field value, including hidden values. Use **Previous** and **Next** to move through 50-row pages. When the footer identifies a batch, filtering only covers that batch (up to 1,000 records). A blank result does not imply absence elsewhere.

- At the latest revision, choose **Record types** in the sidebar (on phones, **Open navigation**) or use the **Type** selector. Identifiers with the same prefix sort by their trailing number, so F-2 precedes F-10. A saved property sort takes precedence. **Wrap text** expands compact cell previews; open the editor for the full value. Wrapping is temporary, not part of a saved collection.
- During **Add row**, press **Ctrl/⌘ Shift Enter** to save and start another row. Each save is a separate change.
- Click an identifier to select the record. Switch to **Graph** to inspect it, then return to **Table**. An explicitly selected record outside the displayed page can appear separately, labeled **Outside page**.
- Click a property to edit it, or use arrows and Tab to move between cells and **Enter** or **F2** to edit. **Ctrl/⌘ Enter** saves; **Esc** cancels. Enter alone saves single-line fields. Only the current cell is submitted; other fields are preserved. While editing, the draft actions replace the collection toolbar. **Save & edit below** (Ctrl/⌘ Shift Enter) continues in the same property on the next displayed record. With an unchanged value it skips the write. It does not cross page boundaries.
- Use **Add row** to create a record of the selected type. Check the suggested identifier, which is based on loaded records. **Save and add another** records one row at a time and prepares the next. A rejected identifier or invalid value leaves the proposal available for correction.
- A dot on **Table** marks a pending edit while you inspect Graph, Matrix or History. Return to Table to resume the field and its text selection. Historical revisions are read-only; return to latest to continue. Nothing restores draft contents automatically on reload.

### Preview a proposed change

Choose **Preview change** while editing an existing record in **Table**, the **Matrix** record editor or the **inspector**. In Matrix, edit the record itself, not its connection. In the inspector, previewing a single inline field leaves other pending fields separate. If you change multiple properties in the full editor, preview opens [grouped review](#review-related-changes-together). The preview highlights the difference between the recorded version and the unsaved value, using the same field conversion as Save. It does not create a record, run a test or record an assessment.

Keep one pending property edit per record across these editors. If the selected record already has an edit elsewhere, use **Resume Table edit**, **Resume Matrix edit** or **Resume Inspector edit** to return to its editor. The other perspectives still show recorded data. Finish or cancel the original edit before starting a competing one. A range containing a conflicting record is rejected as a whole.

- **Connected records to check** shows up to 25 direct connections in either direction. Open a path to see the other record and the exact relationship properties. A connection gives you a reason to inspect a record, not proof that it needs to change.
- **Follow two steps** lets you choose a relationship type and direction for each step. Choose **Trace paths**. Open the first row of a branch to inspect the intermediate record and its incoming or outgoing connection. Open a longer path to inspect the second connection and endpoint. The arrows follow stored relationships, even when you trace backwards. The preview shows up to ten matching connections per record at each step and flags omitted connections. Returns to an earlier record stop the path.
- **Captured inputs to check** shows up to five receipts that declared this record as an input. Expand a result to see **Captured**, **Current** and **Proposed** for the edited property. Both comparisons use the captured value as their starting point. Check the other declared properties that differ and the reasons for the recorded input status. Restoring a value does not restore a record version or prove that the result still applies. If the declaration covers external content or excludes the edited property, the preview explains that instead of comparing unrelated values.
- **Back to edit** retains the proposal. **Discard proposal** cancels it. **Apply change** saves only the reviewed record. If the project or evidence changed since preview, check the latest state and preview again. A failed read does not mean there are no connections or receipts.

For example, in Aster, propose changing PRS-02’s temperature range from 10–40 °C to 5–45 °C without altering ±3 mmHg. Inspect the allocation in SYS-02 and the recorded input to RUN-01. To follow the allocations, select outgoing **Decomposes Into** for both steps. Four paths reach three component requirements: CMP-01 appears through both SYS-01 and SYS-02. It is one record, not two proposed edits. Its captured statement describes 15–35 °C. It does not establish actual test temperatures or performance over the proposed range. Decide separately whether an allocation, evaluation or formal change assessment needs follow-up.

Preview is optional. Direct **Save** is still available for routine edits, with record and schema version guards. For a paste or fill, **Review** opens the grouped workflow directly.

### Review related changes together

1. In a property preview with connections, choose **Review related changes**. Alternatively, start with **Review** after a paste or fill. The table lists every proposed difference, including changes to records outside the original Table page.
2. Select a **Related record**, choose **Edit related record**, change its properties and choose **Include in proposal**. Repeat from any included record. For Aster, start with PRS-02, include an edit to SYS-02, then include CMP-01. Each record can be included only once, even if several paths lead to it.
3. Inspect the connections marked **Both included**. Expand **Connections outside the proposal** for other records to investigate. This is a bounded direct lookup, not an exhaustive analysis. A shared result indicates that the same receipt declared more than one included input. Expand each input record to compare its properties with capture.
4. Use **Undo last related edit** to remove additions in reverse order. **Back to Table**, **Back to Matrix** or **Back to Inspector** keeps the original editor draft, but asks before dropping related edits. Nothing is saved until you choose **Apply changes**. Closing or reloading the tab does not preserve the proposal.
5. **Apply changes** saves the listed property changes in one revision. It does not edit relationships, execute tests or approve results. A stale record, schema, project or evidence revision rejects the entire group. If evidence alone changed, choose **Refresh review** and check the new context before applying again. If a response is lost, inspect the original command rather than submitting it again.

Review includes up to 51 records and 500 property differences. Each included record contributes up to 25 direct connections and five matching receipts; the review flags partial results. If a context read fails, retry it or reduce the proposal. A failed read cannot be treated as an empty result.

### Pause and resume a property draft

1. For an existing record, choose **Preview change → Download draft**. For a paste, fill or related edits, choose **Download draft** in the combined review. Finish including the current related edit first. The file is plain JSON containing record identities, changed property names and proposed values, including removals. Keep it private. Downloading does not save records.
2. After reopening the same project, choose **Open draft…** in the Table footer. Tracer checks the project, revision, schema and record versions. It reads current evidence and shows the differences without applying them. If the project advanced, keep the file for manual comparison; Tracer will not silently rebase or replay it.
3. Select a **Draft record** and choose **Revise draft record** to continue editing. Choose **Include in proposal** to review your revision. Download a new copy to keep these changes outside the tab. The original file is not updated automatically.
4. Inspect every difference before choosing **Apply changes**. A draft is editable text, not proof of authorship or approval. If a save outcome is uncertain, inspect that command first; do not use a draft as a retry.

Draft files are for proposed changes to existing record properties only. They do not preserve new rows, link edits, undo history, engineering judgments or the layout of the Table. Use a collection for layout and filters.

### Save and reopen a collection

A collection is a named way to see **current records**, not a copy of them. For example, choose Aster’s component requirements, show incoming parents, and move Owner earlier to compare assignments.

1. Use **Columns** to show or hide fields, move a field earlier with **←**, and choose incoming and outgoing links.
2. Open **Collections…** to set one project-wide field filter and one sort. Numbers support equality, **At least** and **At most**. Text supports exact equality and case-sensitive **Contains**. Booleans support equality. Sorting places missing values last. JSON is available for display and editing, not field filtering or sorting.
3. Choose **Apply to Table** to try the settings, or enter a name and **Save as new**. **Update collection** changes the active recipe, including its name. A modified recipe is not saved automatically.
4. To switch, choose the collection directly from the workspace sidebar or navigation drawer, or choose a **Saved collection** and **Open**. Finish a Table edit or cell selection before switching. **Reset collection** returns to the type’s default layout. **Delete** removes the selected recipe, not any records.

The typed filter and sort run **before** paging. The quick text filter runs **within** each batch, after the typed filter. Both are saved along with the record type, visible property order and link choices. The workspace remembers the active collection ID on reload; a fresh browser can open the collection from the project. Current rows may differ from the previous session. Recipes do not store drafts, selected ranges or historical snapshots. Collections and other saved views share the project’s 50-view limit.

### Paste and fill down

Use **Select cells** to edit several existing records together. First choose the type, filter, page and visible properties. In selection mode, only visible property columns count. Identifiers, hidden fields and connections are not paste targets.

1. Click the top-left property cell, or drag, Shift-click or use Shift+arrows to select a rectangle. You can also paste directly onto a property button focused by keyboard navigation. Pasting inside an open field editor is ordinary text entry instead.
2. Paste tab-separated values **without a header**. A block expands from one cell or must match the selected rectangle. One value fills the selection. **Fill down** (Ctrl/⌘ D) copies each selected column’s top value, including pending edits, to the rows below.
3. Check the underlined pending cells. **Undo** and **Redo** (Ctrl/⌘ Z and Ctrl/⌘ Shift+Z) cover the last 20 pending actions. **Review** shows the original and proposed values for each changed field. Close the review to continue editing or use **Discard changes** to abandon the proposal.
4. **Apply changes** records all changed rows in one changeset. If any version conflicts, none of the rows are updated. If a response is lost, inspect the saved result before deciding what to do. Undo does not reverse a recorded changeset.

Use decimal numbers, true/false and valid JSON. Empty cells clear optional fields; required fields cannot be cleared. Formulas are not evaluated. A malformed or out-of-bounds paste leaves earlier pending changes intact. Work on one displayed page, up to 500 cells per paste or fill and 500 pending changes, 512 KiB of clipboard text and 900 KiB of proposed record fields. Pending changes are tab-local, not restored on reload. To add new records from a file, use **Import CSV** instead.

### Inspect and edit connections

At the latest revision, open **Columns** and choose one type each for **Incoming links** and **Outgoing links**. You can show both or hide either. Incoming links point from the displayed source to this row. Outgoing links point from this row to the displayed target. For example, Aster’s component requirements show **Parents ← Decomposes into** by default. Each button represents one connection. Two buttons with the same identifier can represent different connections. **More…** loads the next five connections for that row. **Links unavailable** means the read failed, not that the row has no matches.

While editing CMP-01’s owner, click SYS-01 or SYS-02 to read its statement, or press **Alt+Enter** in a property cell to focus the row’s first link and Tab between links. The dialog shows the connected record’s fields, the direction, the exact connection ID and its properties. Close it to resume the edit. Inspection does not change the selected record or save the draft. The filter searches record values, not linked records.

Finish or cancel a pending property edit before changing connections.

- **Connect an existing record:** choose **+ Connect** in the appropriate cell. Choose the other record’s type, search and select a match. Check the source → relationship → target line, fill any required connection properties, then choose **Connect**. Search can find records outside this Table batch.
- **Create and connect:** choose **Create new** instead of **Find existing**. Enter the identifier and record fields, then the connection properties. **Create and connect** saves both in one revision or neither. A rejected save retains the proposal in the dialog.
- **Edit connection properties:** open the specific connection, check its ID, then choose **Edit connection properties** and **Save connection**. This does not replace either endpoint. Reference-qualified connections remain read-only here; use References for their separate workflow.

For relationship paths use **Matrix**. Connection edits are separate from grouped property changes.

## Graph, Matrix and History

The normal launch opens **Graph**. Search for an artifact, use **Matrix** for quick creation and direct connections, then edit a field and open **History** to read its saved diff. **Explore potential impact** follows exact recorded paths; connectivity alone does not establish an assessed effect.

For a project without seeded evidence, open **Project settings → Advanced → Evaluation records → Record native-input receipt**. Choose the output, write the actual outcome and declare the exact input items and field scope. Historical native versions and configuration pins are available when needed. Record the receipt before changing an input, then return to that input and choose **Review changed evidence**. Compare the captured and current values, select **Review receipt**, choose a decision and record its rationale. The receipt, freshness comparison and review remain separate facts.

Use **Create record** in the workspace, and **Edit record and connections** or **References and supporting material** in the inspector beside the selected record's identifier. **Model**, **Documentation** and **Next work** have direct navigation; Search / ⌘K exposes all tasks. The **Project task** selector switches directly between these tasks; **Return to workspace** retains the in-session draft and original perspective. These tools use the selected database and existing version guards.

Reload recovers selection, graph positions, Matrix settings, revision and investigation scope in the same browser and origin. Use **Save Matrix configuration** for a named database-backed row-type/path/search recipe; loading one applies it across the project. Unsaved edits and review rationales are not recovered after reload or close: the browser warns, and reopening explains that policy. An unconfirmed save requires inspection and acknowledgment before new writes; it is never automatically resubmitted.

**Graph — investigate a change through its recorded dependency paths.**

![Tracer workbench Graph showing the changed Aster requirement, recorded dependency paths and artifact inspector.](../images/aster-workbench-graph.png)

**Matrix — edit engineering information without leaving the traceability context.**

Choose **New artifact** in the traceability Matrix. Enter the first field and press **Save**. If more required fields appear, complete them before saving. **More fields** shows the identifier and optional fields. For example, a conclusion with a required `text` field needs no `title` or `statement`. Double-click its cell to edit the declared fields; typing directly in the grid starts a quick edit of the primary text field.

For a Boolean field, **Not set** is different from **false**. Enter JSON as a complete value, including quotes around JSON strings. Creating a new connected record and its relationship saves both together. The record and the relationship can each have their own properties.

![Tracer workbench Matrix with grouped requirement-to-verification paths and a floating statement editor.](../images/aster-workbench-matrix.png)

**History — inspect the saved change and connected engineering work.**

![Tracer workbench History showing the saved operating-temperature change at revision 400 and its field-level diff.](../images/aster-workbench-history.png)

**Assessments — compare captured inputs and record an engineering decision.**

![Tracer workbench assessment showing captured versus current requirement statements and a recorded Needs reevaluation decision.](../images/aster-workbench-assessment.png)

_Native-backed workbench at 1440×1000 using fictional Aster data. The walkthrough saves an edit at r400 and an immutable review; evaluation outcomes are explicitly simulated._

## Search, edit and connect

Open **Search** or press **Command/Control-K** to find an artifact by identifier, title or statement, or run a workspace command. Use Up/Down to move through suggestions and Enter to choose one; Escape closes search. Counts disclose matches beyond the displayed results.

![Aster search results for pressure, showing the matching artifact count, active suggestion and keyboard guidance.](../images/aster-workbench-search.png)

Click a declared text field to edit it in the inspector. **Command/Control-Enter** saves the active editor; **Escape** cancels it. Saving or cancelling one inline field retains other unsaved field proposals in the same tab. **Unsaved changes** describes the proposal; a saved revision is confirmed only after the guarded write succeeds. Pending saves lock their controls, and conflicts retain the proposal for deliberate review.

![Aster statement editor with an unsaved field proposal, Save and Cancel controls, and keyboard help.](../images/aster-workbench-editor.png)

Choose **Add relationship** in the inspector or **Connect** on the graph. The source uses an existing identifier. Search the target by identifier or title, then choose a compatible suggestion to supply its exact identifier. Review the selected target, relationship type and any required scope before **Connect**. **Cancel** closes the dialog without creating a relationship. Returning from relationship inspection or a dismissed dialog restores a usable focus target, including after resize.

![Aster connection dialog at 390 pixels wide, with exact source and target summaries, required scope, and Connect and Cancel actions.](../images/aster-workbench-connection-mobile.png)

_These additional captures use a fresh fictional Aster project at r399. The statement is an unsaved proposal; the connection is prepared but has not been submitted. The phone capture is 390×844; desktop captures are 1440×1000._

## Use the retained Development map

The following map walkthrough uses **Project settings → Advanced → Development map**. It retains the overview, Items table and guided connection controls; **Graph / Matrix / History** returns to the main workspace. Finish or deliberately discard unsaved drafts before changing workspaces.

## Follow a shared design

Choose **Orbit R1**, search `DES-01`, and open the matching result. The map follows the actual recorded relationships around the blower-control firmware design. Use **Levels** and **Trace direction** to adjust context, or **Follow connections** to walk one native link at a time. **← Data model** returns to the overview. **Frame all** changes the camera; it does not change scope or evidence.

Choose **Items table** to read the same scope as rows. Select an item for its full statement and immediate connections. **Graph** returns to the map. A shared item retains one native identity, even when several requirements refer to it.

In Aster, search `PRS-01` to follow a product requirement into its subsystem allocations and verification plan. Allowed schema routes and recorded links remain distinct; a plan is not an executed test result.

## Make and retain an edit

Select an item and choose **Edit item and connections**. Click a displayed field or choose **Edit item** for the complete form. **Save item** checks the captured version. **Cancel** discards that editor's local proposal; rejected saves retain it. Review current versions deliberately after a conflict.

**Return to map** or Escape hides the task while keeping its in-session draft. Open the same task to resume. Choosing another item with a dirty editor requires an explicit discard decision. Reloading the browser does not preserve an unsaved draft.

The task's connection controls create native typed directed links with captured endpoint/schema guards. A saved connection is trace information, not approval or proof of satisfaction.

## Create records and configure the model

Use **Configure model** to define item types, typed fields and allowed relationships. The [custom model exercise](custom-model.md) walks through defining a vocabulary from scratch. The existing Visual/Text proposal editor retains its schema-version checks and conflict recovery. On a new project, choose a starter or define your own model. **New item** creates a native record using that project's actual fields; optional keys remain optional. A model change retains a creation proposal and requires explicit adoption before saving.

## Import existing CSV data

Use **Project settings → Import & export → Import CSV** after saving a model. Map record fields and key-based links, inspect errors and ignored columns, then commit the entire file together. See the [CSV import guide](csv-import.md) for record/link modes, formats, limits and concurrency behavior.

## Export project records and evidence references

Use **Project settings → Import & export → Export project** to prepare and download one consistent snapshot with exact current/historical versions, original provenance, recorded evidence and captures. The prepared file stays fixed until you prepare again. External content must be preserved separately. See the [export guide](project-export.md) for the format, CLI/API access and bounds.

## Choose the next piece of work

Open **Next work** from the sidebar or Search / ⌘K. Statement, allocation, verification-plan, evidence-drift and review queues have separate counts and direct actions. Return from editing/review refreshes the list while retaining in-session drafts. The [next-work guide](next-work.md) explains queue definitions, model choices and why a review decision does not clear input changes.

## Review evidence and change

Open **Evaluations**, choose a receipt, and compare its captured/current declared inputs. Orbit's `EVAL-R02` predates a change to `DES-01`. The recorded outcome stays unchanged while input freshness shows the difference. Freshness, technical outcome and missing execution evidence are different questions.

Record a native-input receipt, observe an external artifact or record a scoped review through the existing evidence controls. Unknown save outcomes pause further saves and offer **Refresh saved records**; inspect the result before explicitly continuing. A lost response is not evidence that nothing saved.

## Inspect a build

Open **Configurations** to read or capture exact native member revisions. Orbit includes `BUILD-R01 · selected native inputs`, which captures older firmware while the current design identity has moved forward. Captures are immutable selected sets, not proof of a complete BOM or release readiness.

## Organize and return

Expand a type on the **Development map**, open a folder where one has been explicitly authored in this session, or use **Browse folders**. Categories narrow records across types. Unassigned records remain directly discoverable; no folder hierarchy is inferred from an engineering trace.

Folder/category edits, their Undo operation and map **Save view** recipes are session-only. They do not change native engineering identities/links and are discarded on reload or project switching. The headless API/CLI's existing saved-view contracts are separate from these map recipes. Durable map organization is not delivered by this integration.

## Open multiple projects

Supply the databases explicitly to add a second project to the picker:

```sh
npm start -- --db first/project.sqlite --secondary-db second/project.sqlite
```

Optional `--guide` and `--secondary-guide` arguments attach example guides. The databases must be different. Switching projects confirms draft disposal and reloads against the selected database; records and browser recovery stay project-specific. Use the printed **Resume saved setup** command to reopen the configured projects. See [realistic examples](realistic-examples.md) for seeding and resuming example databases.
