<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="ui/public/tracer-wordmark-light.svg" />
    <img src="ui/public/tracer-wordmark.svg" alt="Tracer" width="264" height="72" />
  </picture>
</h1>

Follow engineering intent through requirements, implementation and evidence—and see what changed.

Tracer is a local-first engineering knowledge and traceability workspace. Define your own record types and relationships, compare sibling responsibilities in aligned traces, inspect captured evidence in context, and save useful working scopes. SQLite stores the project; no account or cloud service is required.

**Unreleased source preview (0.1.0).** Run from this checkout; no npm SDK, desktop installer or hosted service is published. The supported local workflow and current limits are below. See [changes](CHANGELOG.md), [support](SUPPORT.md) and [security](SECURITY.md).

![Tracer Graph workspace showing a selected pressure requirement, its recorded dependency paths and the contextual inspector](docs/images/aster-workbench-graph.png)

_Explore recorded connections without losing the selected requirement or its change context. Fictional Aster project; connectivity is not an assessed engineering impact._

Read [primitives and how to use them](docs/guides/workspace-guide.md#primitives-what-to-create-and-when) for the core concepts, modeling choices and a worked requirement/source/test/review example.

Local contextual references reuse native resource identities and qualified relationships. Select an item and open **References and supporting material** to reference a document, observe/pin a local source and capture its use in an evaluation. See the [local reference guide](docs/reference/developer-reference.md#local-resources-and-contextual-references) for explicit schema permissions, identity and version semantics. This slice preserves source states and uncertainty; it does not retain external bytes or automatically assess document passages.

## Get started

Use Node.js **24.15+**. Install dependencies from the repository root:

```sh
npm ci
```

### Explore an example

```sh
npm run demo
```

Open the printed URL to explore **Orbit R1**, a fictional robot-vacuum project with connected requirements, designs and simulated results. Follow the [example walkthrough](docs/guides/getting-started.md#explore-an-example) to inspect a trace, edit a record and review changed evidence inputs.

Each launch creates one fresh example. Saved edits stay in its database; use the printed **Resume saved setup** command to continue them.

### Start your own project

```sh
npm start -- --db my-project.sqlite
```

Choose **Engineering** in **Model** for acceptance criteria, verification methods, optional subsystem/build references, coverage policies and three saved Matrix views. The setup and your records persist in the database. Reopen the same file to continue.

Follow the [Engineering starter walkthrough](docs/guides/getting-started.md#start-your-own-project) to create a small CO₂-monitor trace and reopen it in a clean browser.

Use the same explicit database path to reopen your work. After the first successful build, `npm run serve -- --db my-project.sqlite` starts without rebuilding. `npm run backup -- my-project.sqlite new-backup.sqlite` creates a new online SQLite backup without overwriting an existing file. See [local operation and recovery](docs/guides/local-operation.md) before upgrading or restoring a project.

For existing spreadsheet records, save the model, then use **Project settings → Import & export → Import CSV** to map columns, preview errors and commit records/links together. See the [CSV import guide](docs/guides/csv-import.md).

Use **Project settings → Import & export → Export project** for deterministic JSON with records, links, schemas, exact history and evidence references. The same format is available through the CLI and API; see the [export guide](docs/guides/project-export.md).

Both paths use the same **Graph / Table / Matrix / History** workspace. Use [Table](docs/guides/workspace-guide.md#table) to edit records and connections, review a spreadsheet paste before saving, and reopen named collections with the columns, filter and sort you need. From Table, a Matrix record cell or the inspector, [preview the change](docs/guides/workspace-guide.md#preview-a-proposed-change) to follow recorded paths and compare captured inputs. [Review related edits together](docs/guides/workspace-guide.md#review-related-changes-together) to save changes across record types in a single revision. Use **Save & edit below** for consecutive updates or [download a property draft](docs/guides/workspace-guide.md#pause-and-resume-a-property-draft) to resume later without recording changes. The desktop sidebar and mobile navigation drawer open engineering work, Model and Documentation directly. **Project settings** owns import/export and Advanced; selected-record editing and references live in the inspector. The [documentation index](docs/README.md) provides reference material after the walkthrough. The [workspace reference](docs/guides/workspace-guide.md) illustrates the current views, search, editing and connection controls.

**Verification** records exact criterion/method scope, actual activity results, explicit result selection and a controlled scoped conclusion. It preserves failures and explains reassessment after changes. See the [verification guide](docs/guides/workspace-guide.md#requirement-verification) for model setup, authoring and recovery.

**Configurations** compares exact before/after engineering states and carries the selected pair into assessment and verification. The [configuration-change guide](docs/guides/workspace-guide.md#configuration-changes) explains captured scope, uncertainty and follow-through. Change assessments and Verification use retained workspace pages; sidebar/mobile navigation and Search preserve in-session drafts and investigation context.

**Next work** keeps statement gaps, unallocated requirements, missing verification plans, changed evidence inputs and unresolved reviews in separate actionable queues. See the [next-work guide](docs/guides/next-work.md).

## Key features

| Trace and edit in context                                                                                                                                                                                   | Understand what changed                                                                                                                                                           |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [![Matrix traceability with an unsaved statement edit beside connected allocations, design outputs and verification plans](docs/images/aster-workbench-matrix.png)](docs/images/aster-workbench-matrix.png) | [![History showing the exact before-and-after statement change and connected engineering work](docs/images/aster-workbench-history.png)](docs/images/aster-workbench-history.png) |
| **Matrix:** compare responsibilities and edit records while keeping their connections visible.                                                                                                              | **History:** inspect native revisions and field-level differences before investigating dependencies.                                                                              |

![Retained Change assessments page with readable configuration names, candidate judgments, remaining obligations and a Verification handoff](docs/images/change-assessments-workspace-desktop.png)

**Change assessments:** retain the exact before/after scope, judge affected candidates and follow through to Verification without losing drafts or investigation context.

Screenshots show fictional or synthetic projects, not real device results or representative-user validation. [Capture notes and reproduction steps](docs/images/README.md).

## Core contracts and current UI limits

- Versioned entities/links share captured-version checks and immutable history; failed saves retain drafts.
- Receipts capture declared inputs, including historical pins. Reviews are separate immutable decisions; freshness does not rewrite outcomes.
- Configurations pin selected members and optional links; baselines pin one complete native project revision. Neither ordinary membership links nor manifests establish a complete BOM or readiness.
- Headless `coverage list` / `coverage evaluate JSON`, `impact get JSON` and `working-context get JSON` provide structural gap checks, baseline-scoped investigation and branch/receipt reads. See the [API guide](docs/reference/developer-reference.md) for commands and guarded paging.

The browser's complete transactional snapshot is bounded to **10,000 records / 100,000 connections**; larger reads reject. Rendering/trace bounds are disclosed separately. Development-map folder/category edits and unnamed views are session-only. Named Matrix recipes and evidence persist in SQLite; browser-local spatial/investigation recovery stays with its origin.

Links do not establish satisfaction; changed inputs do not automatically invalidate results; schema permissions do not define completeness or release criteria. Engineering calculations, certification evaluation, hosted collaboration and CI/CAD/PLM synchronization are not implemented. File/Git observations require explicit actions.

## Documentation

Start with the [two-path walkthrough](docs/guides/getting-started.md). The [documentation index](docs/README.md) links to workspace reference, customization, additional examples, industry context and developer guides. In the application, open **Documentation**.

The [product vision](docs/development/user-needs.md#product-vision) describes the broader direction and stable needs. [UX exploration](docs/development/ux-plan.md) and the [checkpoint](docs/checkpoint.md) distinguish implemented behavior, proposals and historical checks.

## Use the headless core

Import `Tracer` from `@tracer-local/core` and `SQLiteRepository` from `@tracer-local/core/sqlite`, or use the CLI/local HTTP API. The [API guide](docs/reference/developer-reference.md#use-the-headless-core) covers commands, guards, paging, errors and sessions. The API ships as source; no npm SDK is published. For atomic native updates plus an immutable execution/analysis receipt, use [`evaluations.commit`](docs/reference/developer-reference.md#atomic-evaluation-operations), with explicit command recovery shared by core, CLI and HTTP.

To serve the API without a browser or frontend build:

```sh
npm run serve:api -- --db my-project.sqlite
```

Scripts can import `createClient` from `@tracer-local/core/client`. Each client has its own server, project and session; it uses the same typed contracts and response validation as the browser. See [headless HTTP operation](docs/reference/developer-reference.md#headless-http-operation) for connection and recovery details. `GET /api/capabilities` reports API version, supported operations/features and limits; clients can [check compatibility before writes](docs/reference/developer-reference.md#discover-capabilities-and-check-compatibility). The [endpoint reference](docs/reference/api-reference.md) is generated from the shared definitions.

## Development

```sh
npx playwright install chromium
npm run check       # formatting, types, hooks, unit/browser tests and quality
npm test            # focused unit/service/projection checks
npm run test:smoke  # production desktop/mobile smoke workflows
npm run build
npm run clean -- --dry-run  # preview reproducible build/cache cleanup
```

Linux runners may need additional Chromium system dependencies; see [contributing](CONTRIBUTING.md).

Review fixtures and scale commands are documented in the [developer reference](docs/reference/developer-reference.md#development-fixtures).

See the [repository map](CONTRIBUTING.md#repository-map) for source boundaries and the [historical study archive](docs/development/archive.md) for recovery notes. Internal experiments and full review galleries stay local; only selected documentation images are versioned.

The core and CLI use Node's built-in SQLite; React and Vite support the browser UI. No runtime server framework is required. Commands run from the repository root.

## License

[MIT](LICENSE). Dependencies retain their own licenses.
