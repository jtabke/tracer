import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test as base, expect, closeTestPage, type Page } from "./browser-test.ts";
import { seedRealisticProject } from "../examples/seed-realistic-project.ts";
import { SQLiteRepository } from "../src/persistence/sqlite.ts";
import { Tracer } from "../src/application/service.ts";
import { startLocalServer } from "../src/interfaces/local-server.ts";

type Fixture = {
  app: {
    origin: string;
    tracer: Tracer;
    entities: Awaited<ReturnType<typeof seedRealisticProject>>["entities"];
    errors: string[];
  };
};
const test = base.extend<Fixture>({
  app: async ({ page }, use) => {
    const directory = mkdtempSync(join(tmpdir(), "tracer-inspector-polish-"));
    const fixture = await seedRealisticProject(join(directory, "project"), "medical");
    const repository = new SQLiteRepository(fixture.database);
    const tracer = new Tracer(repository);
    const server = await startLocalServer(tracer, resolve("dist"), 0, fixture.guide);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    try {
      await use({ origin: server.origin, tracer, entities: fixture.entities, errors });
    } finally {
      await closeTestPage(page);
      await server.close();
      repository.close();
      rmSync(directory, { recursive: true, force: true });
    }
  },
});

for (const width of [1440, 390])
  test(
    "Proposal preview separates recorded, proposed and captured Aster statements at " +
      width +
      "px",
    async ({ page, app }) => {
      await page.setViewportSize({ width, height: 900 });
      const { tracer } = app;
      const original = await tracer.getEntity(app.entities["PRS-02"].id);
      const before = await tracer.exportProject();
      const proposed = String(original.fields.statement).replace("10–40 °C", "5–45 °C");
      const writes: string[] = [];
      page.on("request", (r) => {
        if (r.method() === "POST") writes.push(r.url());
      });
      await page.goto(app.origin + "/?view=table");
      await page.locator("#records-type").selectOption(original.type);
      const grid = page.getByRole("grid", { name: "Records" });
      const cell = grid.getByRole("button", { name: /PRS-02 · Statement:/ });
      await cell.click();
      const input = grid.getByLabel(/^Statement/);
      await input.fill(proposed);
      const preview = page.getByRole("button", { name: "Preview change", exact: true });
      await preview.click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.locator(".proposal-values section").first()).toContainText("10–40 °C");
      await expect(dialog.locator(".proposal-values section").last()).toContainText("5–45 °C");
      await expect(dialog.locator(".proposal-values section").last()).toContainText("±3 mmHg");
      const allocation = dialog
        .locator(".proposal-paths details")
        .filter({ has: page.locator("summary").filter({ hasText: "SYS-02" }) })
        .first();
      await allocation.locator("summary").click();
      await expect(allocation.locator("dl").first()).toContainText("15–35 °C");
      const trace = dialog.locator(".proposal-trace");
      for (const step of ["First", "Second"])
        await trace.getByLabel(step + " relationship").selectOption("decomposes_into");
      await page.route("**/api/proposal-context*", (route) => route.abort(), { times: 1 });
      await trace.getByText("Trace paths").click();
      await expect(trace).toContainText("Paths unavailable");
      await expect(trace).not.toContainText("No matching");
      await trace.getByText("Trace paths").click();
      await expect(trace).toContainText("4 two-step paths to 3 distinct records");
      for (const via of ["SYS-01", "SYS-02"]) {
        const path = trace.getByText("PRS-02 → " + via + " → CMP-01 · 2 paths shown", {
          exact: true,
        });
        await path.click();
        await expect(path.locator("..").locator("strong")).toContainText("CMP-01");
      }
      await trace.getByLabel("Second direction").selectOption("incoming");
      await expect(trace.locator("article")).toHaveCount(0);
      await trace.getByText("Trace paths").click();
      await expect(trace).toContainText("returning to a record on this path");
      const result = dialog
        .locator(".proposal-evidence details")
        .filter({ has: page.locator("summary").filter({ hasText: "RUN-01" }) })
        .first();
      await result.locator("summary").click();
      await expect(result.locator("blockquote")).toContainText("15–35 °C");
      const comparison = result.locator(".proposal-comparison section");
      await expect(comparison).toHaveCount(3);
      await expect(comparison.nth(0)).toContainText("Captured · v1");
      await expect(comparison.nth(1)).toContainText("Current · v2");
      await expect(comparison.nth(1)).toContainText("10–40 °C");
      await expect(comparison.nth(2)).toContainText("Proposed · not saved");
      await expect(comparison.nth(2)).toContainText("5–45 °C");
      for (const column of await comparison.all()) await expect(column).toContainText("±3 mmHg");
      await expect(result.getByText("Differs from captured value", { exact: true })).toHaveCount(2);
      await expect(result).toContainText("already differs from capture");
      await expect(result).toContainText("SIMULATED within old target");
      await expect(result).toContainText("changed");
      await dialog.getByText("Back to edit").click();
      await expect(input).toBeFocused();
      await expect(input).toHaveValue(proposed);
      await preview.click();
      await dialog.getByText("Discard proposal").click();
      await expect(cell).toBeVisible();
      expect(writes).toEqual([]);
      expect(await tracer.exportProject()).toEqual(before);
      await cell.click();
      await input.fill(proposed);
      await preview.click();
      await dialog.getByRole("button", { name: "Apply change", exact: true }).click();
      await expect(dialog).toBeHidden();
      await expect(cell).toContainText("5–45 °C");
      expect(writes).toHaveLength(1);
      const after = await tracer.exportProject();
      expect(after.evidence).toEqual(before.evidence);
      expect(after.current.relationships).toEqual(before.current.relationships);
      expect((await tracer.getEntity(original.id)).version).toBe(original.version + 1);
      expect(app.errors).toEqual([]);
    },
  );
for (const width of [1440, 390])
  test(
    "Review and apply three connected Aster record types together at " + width + "px",
    async ({ page, app }) => {
      await page.setViewportSize({ width, height: 900 });
      const { tracer } = app;
      const records = await Promise.all(
        ["PRS-02", "SYS-02", "CMP-01"].map((key) => tracer.getEntity(app.entities[key].id)),
      );
      const statements = [
        String(records[0].fields.statement).replace("10–40 °C", "5–45 °C"),
        String(records[1].fields.statement).replace("15–35 °C", "5–45 °C"),
        "Check the calibration table across 5–45 °C.",
      ];
      const before = await tracer.exportProject();
      await page.goto(app.origin + "/?view=table");
      await page.locator("#records-type").selectOption(records[0].type);
      const grid = page.getByRole("grid", { name: "Records" });
      await grid.getByRole("button", { name: /PRS-02 · Statement:/ }).click();
      await grid.getByLabel(/^Statement/).fill(statements[0]);
      await page.getByRole("button", { name: "Preview change" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByText("Review related changes").click();
      const add = async (index: number) => {
        const select = dialog.getByRole("combobox", { name: "Related record" });
        await expect(dialog).toContainText("Edit related record");
        const key = records[index].key!;
        const option = select.locator("option").filter({ hasText: key });
        await expect(option).toHaveCount(1);
        await select.selectOption((await option.getAttribute("value"))!);
        await dialog.getByText("Edit related record").click();
        await dialog.getByLabel(/^Statement/).fill(statements[index]);
        await dialog.getByText("Include in proposal").click();
      };
      await add(1);
      page.once("dialog", (prompt) => prompt.dismiss());
      await dialog.getByText("Back to Table").click();
      await expect(dialog.locator("tbody tr")).toHaveCount(2);
      await add(2);
      await expect(dialog.locator("tbody tr")).toHaveCount(3);
      await dialog.getByText("Undo last related edit").click();
      await expect(dialog.locator("tbody tr")).toHaveCount(2);
      await add(2);
      await expect(dialog.getByText(/PRS-02 → .* → SYS-02 · Both included/)).toHaveCount(1);
      await expect(dialog.getByText(/SYS-02 → .* → CMP-01 · Both included/)).toHaveCount(1);
      await expect(
        dialog.locator("[data-related] option").filter({ hasText: "CMP-01" }),
      ).toHaveCount(0);
      await expect(dialog).toContainText("RUN-01 · shared result");
      for (const id of ["PRS-02", "SYS-02"]) {
        const section = dialog.locator("[data-receipts]").filter({ hasText: id });
        await section.locator("summary").first().click();
        const run = section
          .locator(".proposal-evidence details")
          .filter({ has: page.locator("summary").filter({ hasText: "RUN-01" }) });
        await run.locator("summary").click();
        await expect(run.locator(".proposal-comparison section").last()).toContainText("5–45 °C");
      }
      expect(await tracer.exportProject()).toEqual(before);
      await dialog.getByText("Apply changes").click();
      await expect(dialog).toBeHidden();
      const after = await tracer.exportProject();
      expect(after.projectRevision).toBe(before.projectRevision + 1);
      expect(after.evidence).toEqual(before.evidence);
      expect(after.current.relationships).toEqual(before.current.relationships);
      for (const [i, record] of records.entries())
        expect(await tracer.getEntity(record.id)).toEqual({
          ...record,
          version: record.version + 1,
          fields: { ...record.fields, statement: statements[i] },
        });
      expect(app.errors).toEqual([]);
    },
  );
test("Table edits the shared component once and returns its identity to Graph", async ({
  page,
  app,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const original = await app.tracer.getEntity(app.entities["CMP-01"].id);
  await page.goto(app.origin + "/?view=table");
  await page.locator("#records-type").selectOption(original.type);
  const grid = page.getByRole("grid", { name: "Records" });
  await expect(grid.locator("tbody th button")).toHaveText(
    Array.from({ length: 12 }, (_, i) => "CMP-" + String(i + 1).padStart(2, "0")),
  );
  await expect(grid.locator("[data-incoming-link]").first()).toBeVisible();
  const visibleRows = () =>
    grid.evaluate((table) => {
      const bounds = table.parentElement!.getBoundingClientRect();
      return [...table.querySelectorAll("tbody tr")].filter(
        (row) => row.getBoundingClientRect().bottom <= bounds.bottom,
      ).length;
    });
  const compact = await visibleRows();
  expect(compact).toBeGreaterThanOrEqual(8);
  const wrap = page.getByRole("button", { name: "Wrap text" });
  await wrap.click();
  expect(await visibleRows()).toBeLessThan(compact);
  await wrap.click();
  await grid.getByRole("button", { name: /CMP-01 · Owner:/ }).click();
  const owner = grid.getByLabel(/^Owner/);
  await owner.fill("Calibration");
  for (const key of ["SYS-01", "SYS-02"]) {
    const parent = await app.tracer.getEntity(app.entities[key].id);
    await grid.getByRole("button", { name: "Inspect " + key + " for CMP-01", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(String(parent.fields.statement));
    await page.keyboard.press("Escape");
    await expect(owner).toBeFocused();
    await expect(owner).toHaveValue("Calibration");
  }
  await owner.press("Control+Enter");
  await expect(grid.getByRole("button", { name: "CMP-01 · Owner: Calibration" })).toBeFocused();
  const saved = await app.tracer.getEntity(original.id);
  expect(saved.fields).toEqual({ ...original.fields, owner: "Calibration" });
  expect(saved.version).toBe(original.version + 1);
  await page.locator("#records-columns").click();
  await page.locator("#records-incoming").selectOption("");
  await expect(grid.locator("[data-incoming]")).toHaveCount(0);
  await page.locator("[data-view=graph]").click();
  await expect(page.locator('.node[data-key="CMP-01"]')).toHaveAttribute("aria-pressed", "true");
  expect(app.errors).toEqual([]);
});

async function selectArtifact(page: Page, key: string) {
  await expect(page.locator(".node").first()).toBeVisible();
  await page.keyboard.press("Control+k");
  await page.locator("#search").fill(key);
  await page.locator(`[data-result="${key}"]`).click();
  await page.locator('[data-action="details"]').click();
  const expand = page.getByRole("button", { name: "Expand artifact details", exact: true });
  if (await expand.isVisible()) await expand.click();
}

test("Inspector preview shares recorded context, guards a retained edit and applies multiple fields together", async ({
  page,
  app,
}) => {
  await page.goto(app.origin);
  await selectArtifact(page, "PRS-02");
  const before = await app.tracer.exportProject();
  const original = await app.tracer.getEntity(app.entities["PRS-02"].id);
  const proposed = String(original.fields.statement).replace("10–40 °C", "5–45 °C");
  await page.getByRole("button", { name: "Edit statement", exact: true }).click();
  const field = page.locator("#inline-value");
  await field.fill(proposed);
  const preview = page.locator(".inspector [data-action=preview-edit]");
  await preview.click();
  const dialog = page.locator("#workspace-dialog");
  await expect(dialog.locator(".proposal-values")).toContainText("5–45 °C");
  await expect(dialog.locator(".proposal-evidence")).toContainText("RUN-01");
  await dialog.getByText("Back to edit").click();
  await expect(field).toBeFocused();
  await page.locator("[data-view=table]").click();
  await page.getByRole("button", { name: /PRS-02 · Statement:/ }).click();
  await expect(page.locator(".workspace-notice")).toContainText("pending edit in Inspector");
  await expect(page.locator(".records-edit")).toHaveCount(0);
  await page.locator("[data-view=graph]").click();
  await expect(field).toHaveValue(proposed);
  await page.getByRole("button", { name: "Edit artifact", exact: true }).click();
  await page.locator("#draft-title").fill("Extended operating range");
  await preview.click();
  await expect(dialog.locator("tbody tr")).toHaveCount(2);
  expect(await app.tracer.exportProject()).toEqual(before);
  await dialog.getByText("Apply changes").click();
  await expect(dialog).toBeHidden();
  expect(await app.tracer.getEntity(original.id)).toEqual({
    ...original,
    version: original.version + 1,
    fields: { ...original.fields, title: "Extended operating range", statement: proposed },
  });
  expect(await app.tracer.workspaceClock()).toBe(before.projectRevision + 1);
  expect(app.errors).toEqual([]);
});
test("Matrix and Table protect the same native record and share change preview", async ({
  page,
  app,
}) => {
  await page.goto(app.origin + "/?view=matrix");
  const head = await app.tracer.workspaceClock();
  const cell = page.locator('[data-grid-artifact="PRS-01"]').first();
  await cell.dblclick();
  const editor = page.locator("#matrix-cell-form");
  const title = editor.locator("[name=title]");
  await title.fill("One pending title");
  await page.locator("[data-view=table]").click();
  await expect(page.locator("[data-view=matrix]")).toHaveAttribute("data-resume", "");
  const tableCell = page.getByRole("button", { name: /PRS-01 · Title:/ });
  await tableCell.click();
  await expect(page.locator(".workspace-notice")).toContainText("pending edit in Matrix");
  await expect(page.locator(".records-edit")).toHaveCount(0);
  await page.getByRole("button", { name: "Resume Matrix edit" }).click();
  await expect(title).toHaveValue("One pending title");
  await editor.getByText("Preview change").click();
  const dialog = page.locator("#workspace-dialog");
  await expect(dialog.locator(".proposal-values")).toContainText("One pending title");
  await dialog.getByText("Back to edit").click();
  await expect(title).toHaveValue("One pending title");
  expect(await app.tracer.workspaceClock()).toBe(head);
  await editor.getByText("Preview change").click();
  await dialog.getByText("Apply change", { exact: true }).click();
  await expect(editor).toHaveCount(0);
  expect(await app.tracer.workspaceClock()).toBe(head + 1);
  await page.locator("[data-view=table]").click();
  await tableCell.click();
  await page.locator(".records-edit input").fill("Retained Table title");
  await page.locator("[data-view=matrix]").click();
  await cell.dblclick();
  await expect(page.locator(".workspace-notice")).toContainText("pending edit in Table");
  await expect(editor).toHaveCount(0);
  await page.getByRole("button", { name: "Resume Table edit" }).click();
  await expect(page.locator(".records-edit input")).toHaveValue("Retained Table title");
  expect(app.errors).toEqual([]);
});
for (const width of [1440, 680, 390]) {
  test(`inspector retains draft fields, reading position and keyboard focus at ${width}px`, async ({
    page,
    app,
  }, info) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await page.goto(app.origin);
    await expect(page.locator(".node").first()).toBeVisible();
    await selectArtifact(page, "PRS-01");
    await page.keyboard.press("Control+k");
    await page.locator("#search").fill("pressure");
    await page.screenshot({ path: info.outputPath("search.png") });
    await page.keyboard.press("Escape");
    const original = await app.tracer.getEntity(app.entities["PRS-01"].id);
    const revision = (await app.tracer.getProjectSnapshot()).projectRevision;
    const editStatement = page.getByRole("button", { name: "Edit statement", exact: true });
    await editStatement.click();
    await expect(page.locator("[data-inspector-draft-status]")).toHaveText("No changes yet");
    await page.locator("#inline-value").press("Escape");
    await expect(editStatement).toBeFocused();
    await page.getByRole("button", { name: "Edit artifact", exact: true }).click();
    await page.locator("#draft-title").fill("Pending title retained in this tab");
    await page.locator("#draft-statement").fill("Revised statement saved independently.");
    await expect(page.locator("[data-inspector-draft-status]")).toHaveText("Unsaved changes");
    await page.locator('[data-view="matrix"]').click();
    await page.locator('[data-view="graph"]').click();
    await expect(page.locator("#draft-title")).toHaveValue("Pending title retained in this tab");
    await selectArtifact(page, "SYS-03");
    await selectArtifact(page, "PRS-01");
    await expect(page.locator(".retained-artifact-draft")).toContainText(
      "Unsaved edits in this tab",
    );
    await editStatement.click();
    const input = page.locator("#inline-value");
    await expect(input).toHaveValue("Revised statement saved independently.");
    await page.screenshot({ path: info.outputPath("statement-editor.png") });
    await input.press("Control+Enter");
    await expect(editStatement).toBeFocused();
    const saved = await app.tracer.getEntity(original.id);
    expect(saved.fields.title).toBe(original.fields.title);
    expect(saved.fields.statement).toBe("Revised statement saved independently.");
    await expect(page.getByRole("button", { name: "Resume editing", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Edit acceptance criterion", exact: true }).click();
    await page.locator("#inline-value").fill("Only this field should be cancelled.");
    await page.locator("#inline-value").press("Escape");
    await page.getByRole("button", { name: "Resume editing", exact: true }).click();
    await expect(page.locator("#draft-title")).toHaveValue("Pending title retained in this tab");
    await page.locator("#draft-title").press("Escape");
    await expect(page.getByRole("button", { name: "Edit artifact", exact: true })).toBeFocused();
    await expect(page.locator(".retained-artifact-draft")).toHaveCount(0);
    const panel = page.getByLabel("Artifact inspector", { exact: true });
    await panel.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    const scroll = await panel.evaluate((element) => element.scrollTop);
    expect(scroll).toBeGreaterThan(0);
    const camera = await page.locator(".scene").getAttribute("style");
    await page.locator('[data-view="matrix"]').click();
    await page.locator('[data-view="history"]').click();
    await page.locator('[data-view="graph"]').click();
    await expect.poll(() => panel.evaluate((element) => element.scrollTop)).toBe(scroll);
    await expect(page.locator(".scene")).toHaveAttribute("style", camera!);
    const inspectLink = page.getByRole("button", {
      name: "Inspect relationship PRS-01 to SYS-03",
      exact: true,
    });
    await inspectLink.scrollIntoViewIfNeeded();
    const linkScroll = await panel.evaluate((element) => element.scrollTop);
    await inspectLink.click();
    await expect(page.getByLabel("Relationship inspector", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Edit relationship scope", exact: true }).click();
    await page
      .getByRole("textbox", { name: "Relationship scope", exact: true })
      .press("Control+Enter");
    await expect(
      page.getByRole("button", { name: "Edit relationship scope", exact: true }),
    ).toBeFocused();
    expect((await app.tracer.getProjectSnapshot()).projectRevision).toBe(revision + 1);
    await page.getByRole("button", { name: "Back to artifact", exact: false }).click();
    await expect(inspectLink).toBeFocused();
    await expect.poll(() => panel.evaluate((element) => element.scrollTop)).toBe(linkScroll);
    await editStatement.click();
    await input.fill("Unsaved preview of the polished inspector.");
    await expect(page.locator("[data-apply-field]")).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath("inspector.png") });
    await input.press("Escape");
    expect((await app.tracer.getProjectSnapshot()).projectRevision).toBe(revision + 1);
    expect(app.errors).toEqual([]);
  });

  test(`relationship search resolves titles to exact compatible targets at ${width}px`, async ({
    page,
    app,
  }, info) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await page.goto(app.origin);
    await expect(page.locator(".node").first()).toBeVisible();
    await selectArtifact(page, "PRS-01");
    const revision = (await app.tracer.getProjectSnapshot()).projectRevision;
    await page.getByRole("button", { name: "Add relationship", exact: true }).click();
    const form = page.locator("#connection-form");
    const target = page.getByRole("combobox", { name: "Target", exact: true });
    await expect(target).toBeFocused();
    await expect(page.locator("#connection-source-summary")).toContainText(
      "Report a completed measurement",
    );
    await target.fill("Acquire calibrated pressure samples");
    await expect(form.locator(".form-error")).toHaveText("");
    await expect(page.locator("[data-connection-candidate]")).toHaveCount(1);
    await target.press("Enter");
    await expect(target).toHaveValue("SYS-01");
    await expect(form).toBeVisible();
    await expect(target).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator("#connection-target-status")).toContainText(
      "SYS-01 · Acquire calibrated pressure samples",
    );
    await form
      .locator('[name="scope"]')
      .fill("Additional recorded allocation for this fictional example.");
    await page.screenshot({ path: info.outputPath("connection.png") });
    await form.getByRole("button", { name: "Connect", exact: true }).click();
    await expect(page.locator("#workspace-dialog")).not.toBeVisible();
    await expect(page.getByLabel("Relationship inspector", { exact: true })).toContainText(
      "PRS-01",
    );
    await expect(page.getByLabel("Relationship inspector", { exact: true })).toContainText(
      "SYS-01",
    );
    expect((await app.tracer.getProjectSnapshot()).projectRevision).toBe(revision + 1);
    await page.getByRole("button", { name: "Back to artifact", exact: false }).click();
    await page.getByRole("button", { name: "Add relationship", exact: true }).click();
    await target.fill("no matching artifact 83912");
    await expect(page.locator("#connection-target-status")).toContainText(
      "No compatible artifacts match",
    );
    await expect(form.getByRole("button", { name: "Connect", exact: true })).toBeDisabled();
    await form.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByRole("button", { name: "Add relationship", exact: true })).toBeFocused();
    expect((await app.tracer.getProjectSnapshot()).projectRevision).toBe(revision + 1);
    expect(app.errors).toEqual([]);
  });
}

test("resize preserves an inspector caret and pending saves cannot be cancelled or duplicated", async ({
  page,
  app,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(app.origin);
  await expect(page.locator(".node").first()).toBeVisible();
  await selectArtifact(page, "PRS-01");
  await page.getByRole("button", { name: "Edit statement", exact: true }).click();
  const input = page.locator("#inline-value");
  await input.fill("One guarded save from a retained editor.");
  await input.press("Home");
  await input.press("ArrowRight");
  const caret = await input.evaluate((element) => (element as HTMLTextAreaElement).selectionStart);
  await page.setViewportSize({ width: 900, height: 1000 });
  await expect(input).toBeFocused();
  expect(await input.evaluate((element) => (element as HTMLTextAreaElement).selectionStart)).toBe(
    caret,
  );
  const revision = (await app.tracer.getProjectSnapshot()).projectRevision;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let writes = 0;
  await page.route("**/api/changesets", async (route) => {
    writes++;
    await pending;
    await route.continue();
  });
  await input.press("Control+Enter");
  await expect(page.locator("[data-apply-field]")).toHaveText("Saving…");
  await expect(input).toHaveAttribute("readonly", "");
  await expect(page.locator('[data-action="cancel-inline"]')).toBeDisabled();
  await input.press("Escape");
  await input.press("Control+Enter");
  await expect(input).toBeVisible();
  expect(writes).toBe(1);
  release();
  await expect(page.locator("#inline-value")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Edit statement", exact: true })).toBeFocused();
  expect((await app.tracer.getProjectSnapshot()).projectRevision).toBe(revision + 1);
  expect(app.errors).toEqual([]);
});

test("opening and saving a clean optional-field draft neither warns on reload nor adds a revision", async ({
  page,
  app,
}) => {
  const original = await app.tracer.getEntity(app.entities["PRS-01"].id);
  const fields = { ...original.fields };
  delete fields.acceptance;
  const schema = (await app.tracer.getSchema())!;
  const clean = await app.tracer.createEntity(
    { key: "PRS-CLEAN", type: original.type, fields },
    schema.version,
    { actor: "inspector test" },
  );
  const revision = (await app.tracer.getProjectSnapshot()).projectRevision;
  await page.goto(app.origin);
  await expect(page.locator(".node").first()).toBeVisible();
  await selectArtifact(page, "PRS-CLEAN");
  await page.getByRole("button", { name: "Edit artifact", exact: true }).click();
  let warnings = 0;
  page.on("dialog", async (dialog) => {
    warnings++;
    await dialog.dismiss();
  });
  await page.reload();
  await expect(page.locator(".node").first()).toBeVisible();
  expect(warnings).toBe(0);
  await selectArtifact(page, "PRS-CLEAN");
  await page.getByRole("button", { name: "Edit artifact", exact: true }).click();
  await page.locator('[data-action="apply-edit"]').click();
  await expect(page.locator(".workspace-notice")).toContainText("No changes to save");
  expect((await app.tracer.getEntity(clean.id)).fields).not.toHaveProperty("acceptance");
  expect((await app.tracer.getProjectSnapshot()).projectRevision).toBe(revision);
  expect(app.errors).toEqual([]);
});

test("saving one field retains the confirmed version when another actor edits before refresh", async ({
  page,
  app,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(app.origin);
  await expect(page.locator(".node").first()).toBeVisible();
  await selectArtifact(page, "PRS-01");
  await page.getByRole("button", { name: "Edit artifact", exact: true }).click();
  await page.locator("#draft-title").fill("Retained title proposal");
  await page.locator("#draft-statement").fill("Confirmed statement update");
  await selectArtifact(page, "SYS-03");
  await selectArtifact(page, "PRS-01");
  await page.getByRole("button", { name: "Edit statement", exact: true }).click();
  let intervened = false;
  await page.route("**/api/workspace-window*", async (route) => {
    if (!intervened) {
      intervened = true;
      const current = await app.tracer.getEntity(app.entities["PRS-01"].id);
      await app.tracer.updateEntity(
        current.id,
        current.version,
        { fields: { ...current.fields, title: "Another actor's title" } },
        (await app.tracer.getSchema())!.version,
        { actor: "concurrent inspector test" },
      );
    }
    await route.continue();
  });
  await page.locator("#inline-value").press("Control+Enter");
  await expect(page.getByRole("button", { name: "Resume editing", exact: true })).toBeVisible();
  const revision = (await app.tracer.getProjectSnapshot()).projectRevision;
  await page.getByRole("button", { name: "Resume editing", exact: true }).click();
  await expect(page.locator("#draft-title")).toHaveValue("Retained title proposal");
  await page.locator("#draft-title").press("Control+Enter");
  await expect(page.locator(".workspace-notice")).toContainText("older version");
  expect((await app.tracer.getEntity(app.entities["PRS-01"].id)).fields.title).toBe(
    "Another actor's title",
  );
  expect((await app.tracer.getProjectSnapshot()).projectRevision).toBe(revision);
  await page.locator("#draft-title").press("Escape");
  expect(app.errors).toEqual([]);
});

test("a pending connection keeps its exact proposal and cannot be dismissed as a cancellation", async ({
  page,
  app,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(app.origin);
  await expect(page.locator(".node").first()).toBeVisible();
  await selectArtifact(page, "PRS-01");
  await page.getByRole("button", { name: "Add relationship", exact: true }).click();
  const form = page.locator("#connection-form");
  await page.locator("#connection-target").fill("SYS-01");
  await form.locator('[name="scope"]').fill("Retained exact connection proposal");
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/changesets", async (route) => {
    await pending;
    await route.continue();
  });
  await form.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(form.getByRole("button", { name: "Cancel", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Close dialog", exact: true })).toBeDisabled();
  await expect(page.locator("#connection-target")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(form).toBeVisible();
  await page.mouse.click(1, 1);
  await expect(form).toBeVisible();
  release();
  await expect(page.locator("#workspace-dialog")).not.toBeVisible();
  await expect(page.getByLabel("Relationship inspector", { exact: true })).toContainText(
    "Retained exact connection proposal",
  );
  expect(app.errors).toEqual([]);
});

for (const width of [1440, 390]) {
  test(`connection keyboard navigation wraps and ignores composition at ${width}px`, async ({
    page,
    app,
  }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await page.goto(app.origin);
    await selectArtifact(page, "PRS-01");
    const revision = (await app.tracer.getProjectSnapshot()).projectRevision;
    await page.getByRole("button", { name: "Add relationship", exact: true }).click();
    const target = page.getByRole("combobox", { name: "Target", exact: true });
    const candidates = page.locator("[data-connection-candidate]");
    expect(await candidates.count()).toBeGreaterThan(1);
    await target.press("ArrowUp");
    await expect(candidates.last()).toHaveAttribute("aria-selected", "true");
    await expect(target).toBeFocused();
    await target.press("ArrowDown");
    await expect(candidates.first()).toHaveAttribute("aria-selected", "true");
    await target.dispatchEvent("keydown", { key: "ArrowDown", isComposing: true });
    await target.press("Control+ArrowDown");
    await expect(candidates.first()).toHaveAttribute("aria-selected", "true");
    await target.dispatchEvent("keydown", { key: "Enter", isComposing: true });
    await expect(target).toHaveValue("");
    await target.press("ArrowUp");
    await target.fill("pressure");
    await expect(candidates.first()).toBeInViewport({ ratio: 1 });
    await target.press("ArrowDown");
    const key = await candidates.nth(1).getAttribute("data-connection-candidate");
    await target.press("Enter");
    await expect(target).toHaveValue(key!);
    await expect(target).not.toHaveAttribute("aria-activedescendant");
    await expect(target).toBeFocused();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByRole("button", { name: "Add relationship", exact: true })).toBeFocused();
    expect((await app.tracer.getProjectSnapshot()).projectRevision).toBe(revision);
    expect(app.errors).toEqual([]);
  });

  test(`graph relationship keyboard inspection returns focus without a connection row at ${width}px`, async ({
    page,
    app,
  }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await page.goto(app.origin);
    await selectArtifact(page, "PRS-01");
    const edge = page.locator('.edgehit:not([aria-label*="PRS-01"])').first();
    await edge.focus();
    await edge.press("Enter");
    const back = page.getByRole("button", { name: "Back to artifact", exact: false });
    await expect(back).toBeFocused();
    await back.press("Enter");
    await expect(page.locator("#artifact-heading")).toBeFocused();
    await expect(page.locator("#artifact-heading")).toHaveText("Report a completed measurement");
    // SVG paths are dialog openers too, including when resize replaces the path.
    const path = page.locator(".edgehit").first();
    const name = await path.getAttribute("aria-label");
    await path.focus();
    await page.keyboard.press("Control+k");
    await expect(page.locator("#search")).toBeFocused();
    const opener = await path.elementHandle();
    await page.setViewportSize({ width: width + 10, height: width === 390 ? 844 : 1000 });
    await expect.poll(() => opener!.evaluate((element) => element.isConnected)).toBe(false);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: name!, exact: true })).toBeFocused();
    expect(app.errors).toEqual([]);
  });
}

test("dialog cancellation restores its logical opener after a workspace resize", async ({
  page,
  app,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(app.origin);
  await selectArtifact(page, "PRS-01");
  await page.getByRole("button", { name: "Add relationship", exact: true }).click();
  const opener = await page
    .getByRole("button", { name: "Add relationship", exact: true })
    .elementHandle();
  await page.setViewportSize({ width: 1380, height: 960 });
  await expect.poll(() => opener!.evaluate((element) => element.isConnected)).toBe(false);
  await page.getByRole("combobox", { name: "Target", exact: true }).fill("pressure");
  page.once("dialog", (confirmation) => confirmation.accept());
  await page.keyboard.press("Escape");
  await expect(page.locator("#workspace-dialog")).not.toBeVisible();
  await expect(page.getByRole("button", { name: "Add relationship", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#connection-form")).toBeVisible();
  expect(app.errors).toEqual([]);
});

for (const width of [1440, 680, 390]) {
  test(`inspector replacement and cached-page return discard detached bindings at ${width}px`, async ({
    page,
    app,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(app.origin);
    await selectArtifact(page, "PRS-01");
    const revision = (await app.tracer.getProjectSnapshot()).projectRevision;
    const oldRelated = await page.locator(".inspector [data-related]").first().elementHandle();
    const oldHistory = await page
      .locator(".inspector [data-artifact-event]")
      .first()
      .elementHandle();
    const oldResize = await page.$(".inspector-resize");
    await page.getByRole("button", { name: "Edit statement", exact: true }).click();
    const input = page.locator("#inline-value");
    await input.fill("Draft survives inspector binding replacement.");
    const oldInput = await input.elementHandle();
    const oldSave = await page.locator("[data-apply-field]").elementHandle();
    const oldCancel = await page.locator('[data-action="cancel-inline"]').elementHandle();
    await page.setViewportSize({ width: width + 1, height: 1000 });
    await expect.poll(() => oldInput!.evaluate((element) => element.isConnected)).toBe(false);
    for (const element of [oldRelated, oldHistory, oldSave, oldCancel]) {
      await element!.evaluate((node) =>
        node.dispatchEvent(new MouseEvent("click", { bubbles: true })),
      );
    }
    await oldInput!.evaluate((node) => {
      if (!(node instanceof HTMLTextAreaElement)) throw new Error("Expected the statement editor");
      node.value = "Detached input must not overwrite the retained draft.";
      node.dispatchEvent(new Event("input", { bubbles: true }));
      node.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true }),
      );
    });
    if (oldResize)
      await oldResize.evaluate((node) =>
        node.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true })),
      );
    await expect(input).toHaveValue("Draft survives inspector binding replacement.");
    await expect(page.locator(".inspector")).toHaveAttribute(
      "data-inspector-context",
      /artifact:PRS-01:/,
    );
    expect((await app.tracer.getProjectSnapshot()).projectRevision).toBe(revision);

    await page.evaluate(() =>
      window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })),
    );
    await page.locator("[data-apply-field]").dispatchEvent("click");
    await page.locator('[data-action="cancel-inline"]').dispatchEvent("click");
    await input.dispatchEvent("keydown", { key: "Enter", ctrlKey: true });
    expect((await app.tracer.getProjectSnapshot()).projectRevision).toBe(revision);
    await expect(input).toHaveValue("Draft survives inspector binding replacement.");
    await page.evaluate(() =>
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })),
    );
    await expect(input).toHaveValue("Draft survives inspector binding replacement.");
    await input.press("Control+Enter");
    await expect(page.getByRole("button", { name: "Edit statement", exact: true })).toContainText(
      "Draft survives inspector binding replacement.",
    );
    expect((await app.tracer.getProjectSnapshot()).projectRevision).toBe(revision + 1);
    await page.locator(".inspector [data-inspect-link]").first().click();
    await page.locator("[data-edit-relationship-scope]").click();
    const scope = page.locator("#relationship-scope-form textarea");
    await scope.fill("Relationship draft survives binding replacement.");
    const oldScope = await scope.elementHandle();
    const oldForm = await page.locator("#relationship-scope-form").elementHandle();
    const oldScopeCancel = await page.locator("[data-cancel-relationship-scope]").elementHandle();
    await page.setViewportSize({ width: width + 2, height: 1000 });
    await expect.poll(() => oldScope!.evaluate((element) => element.isConnected)).toBe(false);
    await oldForm!.evaluate((form) =>
      form.dispatchEvent(new SubmitEvent("submit", { bubbles: true, cancelable: true })),
    );
    await oldScopeCancel!.evaluate((button) =>
      button.dispatchEvent(new MouseEvent("click", { bubbles: true })),
    );
    await oldScope!.evaluate((node) => {
      if (!(node instanceof HTMLTextAreaElement)) throw new Error("Expected the scope editor");
      node.value = "Detached scope must not overwrite the retained draft.";
      node.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await expect(scope).toHaveValue("Relationship draft survives binding replacement.");
    await scope.press("Escape");
    await expect(page.locator("[data-edit-relationship-scope]")).toBeFocused();
    expect((await app.tracer.getProjectSnapshot()).projectRevision).toBe(revision + 1);
    expect(app.errors).toEqual([]);
  });
}

test("Matrix grid owns cell editing while relationship tables retain direct inspection", async ({
  page,
  app,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(app.origin + "/?view=matrix");
  const revision = (await app.tracer.getProjectSnapshot()).projectRevision;
  await page.locator('[data-grid-col="1"] [data-grid-artifact]').first().dblclick();
  await expect(page.locator("#matrix-cell-form")).toHaveAttribute(
    "aria-label",
    "Replace relationship target",
  );
  await expect(page.locator(".chosen-target")).toContainText("SYS-03");
  await page.locator("[data-cell-cancel]").click();
  await expect(page.locator('[data-grid-row="0"][data-grid-col="1"]')).toBeFocused();
  await page.locator('[data-matrix-mode="relationships"]').click();
  const edge = page.locator(".matrix table:not([role=grid]) [data-matrix-edge]").first();
  const id = await edge.getAttribute("data-matrix-edge");
  await edge.click();
  await expect(page.locator(".relationship-inspector")).toHaveAttribute(
    "data-inspector-context",
    `relationship:${id}`,
  );
  expect((await app.tracer.getProjectSnapshot()).projectRevision).toBe(revision);
  expect(app.errors).toEqual([]);
});

test("a confirmed save with a failed reload retains its proposal and blocks writes until project refresh", async ({
  page,
  app,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(app.origin);
  await selectArtifact(page, "PRS-01");
  const revision = (await app.tracer.getProjectSnapshot()).projectRevision;
  await page.getByRole("button", { name: "Edit statement", exact: true }).click();
  const proposal = "Confirmed statement retained while the project read is unavailable.";
  await page.locator("#inline-value").fill(proposal);
  let writes = 0;
  await page.route("**/api/changesets", async (route) => {
    writes++;
    await route.continue();
  });
  await page.route("**/api/workspace-window*", (route) => route.abort());
  await page.locator("#inline-value").press("Control+Enter");
  await expect(page.locator(".workspace-notice")).toContainText("Saved, but the refreshed project");
  await expect(page.locator("#inline-value")).toHaveValue(proposal);
  await page.locator("#inline-value").press("Control+Enter");
  expect(writes).toBe(1);
  expect((await app.tracer.getProjectSnapshot()).projectRevision).toBe(revision + 1);
  expect((await app.tracer.getEntity(app.entities["PRS-01"].id)).fields.statement).toBe(proposal);
  await page.unroute("**/api/workspace-window*");
  await expect(page.locator('[data-action="refresh-project"]')).toBeVisible();
  await page.locator('[data-action="refresh-project"]').click();
  await expect(page.locator('[data-apply-field="statement"]')).toBeEnabled();
  await expect(page.locator("#inline-value")).toHaveValue(proposal);
  await page.locator("#inline-value").press("Escape");
  await expect(page.locator(".inspector")).toContainText(proposal);
  expect(writes).toBe(1);
  expect(app.errors).toEqual([]);
});

for (const recovery of ["editor", "pending"] as const) {
  test(`an uncertain ${recovery} save requires a successful read before acknowledgment and never replays the proposal`, async ({
    page,
    app,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(app.origin);
    await selectArtifact(page, "PRS-01");
    const revision = (await app.tracer.getProjectSnapshot()).projectRevision;
    await page.getByRole("button", { name: "Edit statement", exact: true }).click();
    const proposal = "Recorded once despite an unreadable save response.";
    await page.locator("#inline-value").fill(proposal);
    let writes = 0;
    await page.route("**/api/changesets", async (route) => {
      writes++;
      const response = await route.fetch();
      await route.fulfill({ response, body: "unreadable response" });
    });
    await page.locator("#inline-value").press("Control+Enter");
    await page
      .locator(
        recovery === "editor" ? "[data-inspect-outcome]" : '[data-action="inspect-pending-save"]',
      )
      .click();
    const acknowledge = page.getByRole("button", {
      name: "I have inspected the result",
      exact: true,
    });
    await expect(acknowledge).toBeVisible();
    await page.route("**/api/workspace-window*", (route) => route.abort());
    await acknowledge.click();
    await expect(
      page.locator(recovery === "editor" ? ".workspace-notice" : "#announcement"),
    ).toContainText("Could not read the project");
    await expect(page.locator('[data-apply-field="statement"]')).toBeDisabled();
    await expect(page.locator("#inline-value")).toHaveValue(proposal);
    await page.unroute("**/api/workspace-window*");
    await acknowledge.click();
    if (recovery === "editor") {
      await expect(page.locator(".save-recovery")).toContainText("Project refreshed");
      await expect(acknowledge).toBeDisabled();
    } else await expect(page.locator("#workspace-dialog")).not.toBeVisible();
    await page.locator("#inline-value").press("Escape");
    await expect(page.locator(".inspector")).toContainText(proposal);
    expect(writes).toBe(1);
    expect((await app.tracer.getProjectSnapshot()).projectRevision).toBe(revision + 1);
    expect(app.errors).toEqual([]);
  });
}

test("Graph node toolbar creates and connects a child atomically and rolls back on stale anchor", async ({
  page,
  app,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(app.origin);
  await selectArtifact(page, "SYS-02");
  const head = await app.tracer.workspaceClock();
  const sys02 = await app.tracer.getEntity(app.entities["SYS-02"].id);

  await page.locator('[data-node-action="add-child"]').click();
  const form = page.locator("#graph-create-form");
  await expect(form).toBeVisible();
  await expect(form.locator("[data-route]")).toContainText("SYS-02 → decomposes into →");
  const suggested = await form.locator('[name="key"]').inputValue();
  expect(suggested).toMatch(/^CMP-\d+$/);
  await form.getByLabel(/^Title/).fill("Graph authored calibration check");
  await form.getByLabel(/^Statement/).fill("Verify calibration table before measurement.");
  await form.getByLabel(/^Scope/).fill("Calibration table check under SYS-02");
  await form.getByRole("button", { name: "Create and connect", exact: true }).click();
  await expect(form).toBeHidden();
  expect(await app.tracer.workspaceClock()).toBe(head + 1);
  const created = (await app.tracer.queryEntities({ key: suggested })).items[0];
  expect(created.fields.title).toBe("Graph authored calibration check");
  const links = (await app.tracer.queryRelationships({ source: sys02.id, target: created.id }))
    .items;
  expect(links).toHaveLength(1);
  expect(links[0].fields.scope).toBe("Calibration table check under SYS-02");
  await expect(page.locator(`.node[data-key="${suggested}"]`)).toBeVisible();

  // Stale anchor rolls back both the new record and connection while keeping input
  await selectArtifact(page, "SYS-02");
  await page.locator('[data-node-action="add-parent"]').click();
  await expect(form).toBeVisible();
  await form.locator('[name="key"]').fill("PRS-ORPHAN");
  await form.getByLabel(/^Title/).fill("Do not orphan parent");
  await form.getByLabel(/^Statement/).fill("Should roll back on conflict.");
  await form.getByLabel(/^Scope/).fill("Rollback scope");
  await app.tracer.updateEntity(
    sys02.id,
    sys02.version,
    { fields: { ...sys02.fields, title: "Concurrent update" } },
    (await app.tracer.getSchema())!.version,
    { actor: "graph-conflict-test" },
  );
  const headBeforeConflict = await app.tracer.workspaceClock();
  await form.getByRole("button", { name: "Create and connect", exact: true }).click();
  await expect(form.getByRole("alert")).not.toBeEmpty();
  await expect(form.getByLabel(/^Title/)).toHaveValue("Do not orphan parent");
  expect(await app.tracer.workspaceClock()).toBe(headBeforeConflict);
  expect((await app.tracer.queryEntities({ key: "PRS-ORPHAN" })).items).toHaveLength(0);
  await page.keyboard.press("Escape");
  expect(app.errors).toEqual([]);
});

test("Pinned inspector stays on its record across Graph, Table and Matrix and edits only the pinned record", async ({
  page,
  app,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(app.origin);
  await selectArtifact(page, "PRS-02");
  const prs02 = await app.tracer.getEntity(app.entities["PRS-02"].id);
  const sys02 = await app.tracer.getEntity(app.entities["SYS-02"].id);

  await page.locator('[data-action="pin-inspector"]').click();
  await expect(page.locator(".inspector-pinned-bar")).toContainText("Pinned · PRS-02");
  const loadMore = page.locator('.inspector [data-action="load-connections"]');
  if (await loadMore.isVisible()) await loadMore.click();

  // Select SYS-02 via direct connections while PRS-02 stays pinned in the inspector
  await page.locator('.inspector [data-related="SYS-02"]').first().click();
  await expect(page.locator('.node[data-key="SYS-02"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".inspector-pinned-bar")).toContainText("Viewing SYS-02");
  await expect(page.locator(".inspector #artifact-heading")).toHaveText(String(prs02.fields.title));

  // Switch to Table and Matrix: pinned inspector remains docked beside both views
  await page.locator('[data-view="table"]').click();
  await expect(page.locator(".inspector-pinned-bar")).toContainText("Pinned · PRS-02");
  await page.locator('[data-view="matrix"]').click();
  await expect(page.locator(".inspector-pinned-bar")).toContainText("Pinned · PRS-02");

  // Edit statement in the pinned inspector: updates PRS-02, not SYS-02
  await page.getByRole("button", { name: "Edit statement", exact: true }).click();
  const updated = String(prs02.fields.statement).replace("10–40 °C", "8–42 °C");
  await page.locator("#inline-value").fill(updated);
  await page.locator("#inline-value").press("Control+Enter");
  await expect(page.getByRole("button", { name: "Edit statement", exact: true })).toContainText(
    "8–42 °C",
  );
  expect((await app.tracer.getEntity(prs02.id)).fields.statement).toBe(updated);
  expect((await app.tracer.getEntity(sys02.id)).version).toBe(sys02.version);

  // Follow selection switches inspector to SYS-02 and unpins
  await page.locator('[data-action="follow-selected"]').click();
  await expect(page.locator(".inspector-pinned-bar")).toHaveCount(0);
  await expect(page.locator(".inspector")).toContainText("SYS-02");
  expect(app.errors).toEqual([]);
});

test("Unified workspace proposal stages creates, edits and links across Graph and Table and commits atomically", async ({
  page,
  app,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(app.origin);
  const before = await app.tracer.exportProject();
  const prs02 = await app.tracer.getEntity(app.entities["PRS-02"].id);
  const sys02 = await app.tracer.getEntity(app.entities["SYS-02"].id);

  // Stage a new connected child directly from Graph
  await selectArtifact(page, "SYS-02");
  await page.locator('[data-node-action="add-child"]').click();
  const graphForm = page.locator("#graph-create-form");
  const stagedKey = await graphForm.locator('[name="key"]').inputValue();
  await graphForm.getByLabel(/^Title/).fill("Staged calibration rev");
  await graphForm
    .getByLabel(/^Statement/)
    .fill("Store calibration revision alongside coefficients.");
  await graphForm.getByLabel(/^Scope/).fill("Proposed calibration metadata");
  await graphForm.locator("[data-stage-graph-create]").click();
  await expect(graphForm).toBeHidden();

  const bar = page.locator(".workspace-proposal-bar");
  await expect(bar).toContainText("Proposed changes · 2");
  await expect(page.locator(`.node.proposed[data-key="${stagedKey}"]`)).toBeVisible();
  await expect(page.locator(".edge.proposed-edge")).toHaveCount(1);
  expect(await app.tracer.exportProject()).toEqual(before);

  // Stage a property edit on PRS-02 from Table
  await page.locator('[data-view="table"]').click();
  await page.locator("#records-type").selectOption(prs02.type);
  const grid = page.getByRole("grid", { name: "Records" });
  await grid.getByRole("button", { name: /PRS-02 · Statement:/ }).click();
  const proposedStatement = String(prs02.fields.statement).replace("10–40 °C", "5–45 °C");
  await grid.getByLabel(/^Statement/).fill(proposedStatement);
  await page.getByRole("button", { name: "Stage", exact: true }).click();
  await expect(bar).toContainText("Proposed changes · 3");
  await expect(grid.locator(".proposal-pending")).toContainText("5–45 °C");

  // Component requirement table shows the staged create in tbody.records-proposed
  await page.locator("#records-type").selectOption("component_requirement");
  await expect(grid.locator("tbody.records-proposed")).toContainText(stagedKey);
  await expect(grid.locator("tbody.records-proposed")).toContainText("Proposed");

  // Historical revisions hide the proposal banner and never contaminate recorded history
  await page.locator("#revision-range").press("ArrowLeft");
  await expect(bar).toHaveCount(0);
  await page.locator('[data-action="latest"]').click();
  await expect(bar).toContainText("Proposed changes · 3");

  // Review, remove an extra staged edit, then commit the remaining 3 operations atomically
  await page.locator("#records-type").selectOption(prs02.type);
  await grid.getByRole("button", { name: /PRS-01 · Title:/ }).click();
  await grid.getByLabel(/^Title/).fill("Temporary staged title");
  await page.getByRole("button", { name: "Stage", exact: true }).click();
  await expect(bar).toContainText("Proposed changes · 4");

  await bar.getByRole("button", { name: "Review proposal…" }).click();
  const review = page.locator("#workspace-proposal-form");
  await expect(review).toContainText("Temporary staged title");
  await review
    .locator("tr")
    .filter({ hasText: "PRS-01" })
    .getByRole("button", { name: "Remove" })
    .click();
  await expect(review).not.toContainText("Temporary staged title");
  await expect(review).toContainText(stagedKey);
  await expect(review).toContainText("5–45 °C");
  await expect(review).toContainText(`SYS-02 → decomposes into → ${stagedKey}`);
  expect(await app.tracer.exportProject()).toEqual(before);

  await review.getByRole("button", { name: "Apply 3 operations" }).click();
  await expect(review).toBeHidden();
  await expect(bar).toHaveCount(0);

  const after = await app.tracer.exportProject();
  expect(after.projectRevision).toBe(before.projectRevision + 1);
  expect(after.evidence).toEqual(before.evidence);
  const created = (await app.tracer.queryEntities({ key: stagedKey })).items[0];
  expect(created.fields.title).toBe("Staged calibration rev");
  const links = (await app.tracer.queryRelationships({ source: sys02.id, target: created.id }))
    .items;
  expect(links).toHaveLength(1);
  expect((await app.tracer.getEntity(prs02.id)).fields.statement).toBe(proposedStatement);
  expect(app.errors).toEqual([]);
});
