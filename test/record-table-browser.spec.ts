import { resolve } from "node:path";
import { test, expect, closeTestPage, type Page } from "./browser-test.ts";
import { Tracer } from "../src/application/service.ts";
import { SQLiteRepository } from "../src/persistence/sqlite.ts";
import { startLocalServer } from "../src/interfaces/local-server.ts";

const origin = { actor: "collection-test" };
async function project(page: Page, count = 3) {
  const db = new SQLiteRepository(":memory:");
  const tracer = new Tracer(db);
  await tracer.setSchema(
    {
      entityTypes: {
        finding: {
          fields: {
            text: { type: "string", required: true },
            score: { type: "number" },
            flag: { type: "boolean" },
            details: { type: "json" },
          },
        },
        artifact: { fields: { description: { type: "string", required: true } } },
      },
      relationshipTypes: {
        supports: {
          source: ["artifact"],
          target: ["finding"],
          fields: {
            weight: { type: "number" },
            checked: { type: "boolean" },
            metadata: { type: "json" },
          },
        },
      },
    },
    0,
    origin,
  );
  for (let i = 0; i < count; i += 500)
    await tracer.applyChangeset(
      {
        expectedSchemaVersion: 1,
        operations: Array.from({ length: Math.min(500, count - i) }, (_, j) => ({
          op: "entity.create",
          id: `00000000-0000-4000-8000-${String(i + j + 1).padStart(12, "0")}`,
          input: {
            type: "finding",
            key: `F-${i + j + 1}`,
            fields: {
              text: `Finding ${i + j + 1}`,
              score: 0,
              flag: false,
              details: { index: i + j },
            },
          },
        })),
      },
      origin,
    );
  const server = await startLocalServer(tracer, resolve("dist"), 0);
  return {
    tracer,
    url: server.origin,
    close: async () => {
      await closeTestPage(page);
      await server.close();
      db.close();
    },
  };
}
import { readFileSync } from "node:fs";
const grid = (page: Page) => page.getByRole("grid", { name: "Records" });

for (const width of [1440, 390])
  test(
    "Save down and return to the exact Table edit from other perspectives at " + width + "px",
    async ({ page }) => {
      const f = await project(page);
      try {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(f.url + "/?view=table");
        const table = grid(page);
        await table.getByText("Finding 1", { exact: true }).click();
        const input = table.getByLabel(/^Text/);
        await input.fill("Saved one");
        await input.press("Control+Shift+Enter");
        await expect(input).toHaveValue("Finding 2");
        await expect(input).toBeFocused();
        await expect(page.locator(".records-tools")).toHaveCount(0);
        await input.fill("In progress");
        await input.evaluate((el: HTMLInputElement) => el.setSelectionRange(3, 8));
        for (const name of ["graph", "matrix", "history"]) {
          await page.locator("[data-view=" + name + "]").click();
          const back = page.locator("[data-view=table][data-resume]");
          await expect(back).toBeVisible();
          await back.click();
          await expect(input).toBeFocused();
          await expect(input).toHaveValue("In progress");
          expect(
            await input.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd]),
          ).toEqual([3, 8]);
        }
        await page.getByRole("button", { name: "Save & edit below" }).click();
        await expect(input).toHaveValue("Finding 3");
        await input.press("Escape");
        await expect(page.locator("#records-type")).toBeVisible();
        expect((await f.tracer.queryEntities({ key: "F-2" })).items[0].fields.text).toBe(
          "In progress",
        );
      } finally {
        await f.close();
      }
    },
  );
test("Skipping unchanged cells and downloading an individual edit do not write a revision", async ({
  page,
}) => {
  const f = await project(page);
  try {
    const before = await f.tracer.exportProject();
    await page.goto(f.url + "/?view=table");
    await grid(page).getByText("Finding 1", { exact: true }).click();
    const input = grid(page).getByLabel(/^Text/);
    await input.fill("temporary");
    await input.fill("Finding 1");
    await input.press("Control+Shift+Enter");
    await expect(input).toHaveValue("Finding 2");
    await input.fill("Second draft");
    await page.getByText("Preview change", { exact: true }).click();
    page.once("dialog", (prompt) => prompt.accept());
    const download = page.waitForEvent("download");
    await page.getByText("Download draft").click();
    const file = JSON.parse(readFileSync((await (await download).path())!, "utf8"));
    expect(file.edits).toHaveLength(1);
    expect(file.edits[0].changes).toEqual([{ name: "text", value: "Second draft" }]);
    await page.getByText("Discard proposal").click();
    expect(await f.tracer.exportProject()).toEqual(before);
  } finally {
    await f.close();
  }
});
test("A downloaded range draft restores only proposed fields, requires review and refuses stale replay", async ({
  page,
}) => {
  const f = await project(page);
  try {
    const before = await f.tracer.exportProject();
    await page.goto(f.url + "/?view=table");
    await grid(page).getByText("F-1", { exact: true }).click();
    await page.keyboard.press("ArrowRight");
    await paste(page, "Private proposed text\t4\nTwo\t5");
    await page.getByRole("button", { name: "Review 4 changes" }).click();
    const dialog = page.getByRole("dialog");
    page.once("dialog", (prompt) => prompt.accept());
    const wait = page.waitForEvent("download");
    await dialog.getByText("Download draft").click();
    const file = readFileSync((await (await wait).path())!);
    expect(file.toString()).not.toContain("Finding 1");
    expect(file.toString()).not.toContain("details");
    expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(
      "Private proposed text",
    );
    await page.keyboard.press("Escape");
    page.once("dialog", (prompt) => prompt.accept());
    await page.getByText("Discard changes", { exact: true }).click();
    await page.reload();
    const open = async () => {
      const chooser = page.waitForEvent("filechooser");
      await page.getByText("Open draft…").click();
      await (
        await chooser
      ).setFiles({ name: "draft.json", mimeType: "application/json", buffer: file });
    };
    await open();
    await expect(dialog.locator("tbody tr")).toHaveCount(4);
    await expect(dialog).toContainText("Private proposed text");
    await dialog.getByText("Revise draft record").click();
    const editor = dialog.getByLabel(/^Text/);
    await expect(editor).toHaveValue("Private proposed text");
    await editor.fill("Revised after reload");
    await dialog.getByText("Include in proposal").click();
    await expect(dialog.locator("tbody tr")).toHaveCount(4);
    await expect(dialog).toContainText("Revised after reload");
    expect(await f.tracer.exportProject()).toEqual(before);
    await dialog.getByText("Apply changes").click();
    await expect(dialog).toBeHidden();
    await open();
    await expect(dialog).toContainText("different project or revision");
    expect((await f.tracer.queryEntities({ key: "F-1" })).items[0].fields).toMatchObject({
      text: "Revised after reload",
      score: 4,
    });
    await expect(dialog.getByText("Apply changes")).toHaveCount(0);
    expect(await f.tracer.workspaceClock()).toBe(before.projectRevision + 1);
  } finally {
    await f.close();
  }
});
test("Restoring one captured property does not restore the other declared inputs", async ({
  page,
}) => {
  const f = await project(page);
  try {
    const { tracer } = f;
    const [first, second] = (await tracer.queryEntities({ type: "finding" })).items;
    await tracer.evidence.recordReceipt(
      {
        outputId: second.id,
        expectedOutputVersion: 1,
        outcome: "Prior finding",
        inputs: [{ entityId: first.id, expectedVersion: 1, fields: ["text", "score"] }],
      },
      origin,
    );
    await tracer.updateEntity(
      first.id,
      1,
      { fields: { ...first.fields, text: "Revised", score: 5, flag: true } },
      1,
      origin,
    );
    const before = await tracer.exportProject();
    await page.goto(f.url + "/?view=table");
    await grid(page).getByText("Revised", { exact: true }).click();
    const editor = grid(page).getByLabel(/^Text/);
    await editor.fill("Finding 1");
    await page.getByRole("button", { name: "Preview change" }).click();
    const result = page.locator(".proposal-evidence details");
    await result.locator("summary").click();
    await expect(result).toContainText("Matches captured value");
    await expect(result).toContainText("restores the captured value only");
    await expect(result).toContainText(
      "Other declared properties that differ from capture: score.",
    );
    await expect(result).not.toContainText("flag");
    await expect(result).toContainText("changed");
    await page.getByText("Discard proposal", { exact: true }).click();
    expect(await tracer.exportProject()).toEqual(before);
  } finally {
    await f.close();
  }
});
test("Single-property preview preserves a draft on failed reads and refuses stale evidence", async ({
  page,
}) => {
  const f = await project(page);
  try {
    const { tracer } = f;
    const [first, second, third] = (await tracer.queryEntities({ type: "finding" })).items;
    const capture = (id: string) =>
      tracer.evidence.recordReceipt(
        {
          outputId: id,
          expectedOutputVersion: 1,
          outcome: "Observed",
          inputs: [{ entityId: first.id, expectedVersion: 1, fields: ["score"] }],
        },
        origin,
      );
    await capture(second.id);
    const head = await tracer.workspaceClock();
    await page.goto(f.url + "/?view=table");
    await grid(page).getByText("Finding 1", { exact: true }).click();
    const editor = grid(page).getByLabel(/^Text/);
    const preview = page.getByRole("button", { name: "Preview change" });
    await preview.click();
    await expect(page.locator(".records-draft")).toContainText("Change a value");
    await editor.fill("Keep this <proposal>");
    await page.route("**/api/proposal-context*", (route) => route.abort(), { times: 1 });
    await preview.click();
    const dialog = page.getByRole("dialog");
    const apply = dialog.getByRole("button", { name: "Apply change", exact: true });
    await expect(dialog).toContainText("Context unavailable");
    await expect(apply).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(editor).toHaveValue("Keep this <proposal>");
    await preview.click();
    await dialog.locator(".proposal-evidence summary").click();
    await expect(dialog).toContainText("Outside the declared field scope");
    await expect(dialog.locator(".proposal-comparison")).toHaveCount(0);
    await expect(dialog.locator(".proposal-values")).toContainText("Keep this <proposal>");
    await capture(third.id);
    await apply.click();
    await expect(dialog.getByRole("alert")).toContainText("Evidence changed");
    await expect(apply).toBeDisabled();
    await dialog.getByText("Back to edit").click();
    await expect(editor).toHaveValue("Keep this <proposal>");
    expect(await tracer.workspaceClock()).toBe(head);
    await preview.click();
    await apply.click();
    await expect(dialog).toBeHidden();
    expect(await tracer.workspaceClock()).toBe(head + 1);
  } finally {
    await f.close();
  }
});

test("A typed collection finds records outside the opening batch and rejects a stale update", async ({
  page,
}) => {
  const f = await project(page, 1001);
  try {
    const { tracer } = f;
    const saved = await tracer.savedViews.save({
      name: "Last result",
      definition: {
        kind: "collection",
        type: "finding",
        columns: ["text"],
        filter: { field: "text", operator: "contains", value: "1001" },
      },
      expectedVersion: 0,
      expectedSchemaVersion: 1,
    });
    await page.goto(f.url + "/?view=table");
    const open = page.locator("#records-collections"),
      dialog = page.getByRole("dialog");
    await open.click();
    await dialog.getByRole("button", { name: "Open", exact: true }).click();
    await expect(grid(page).locator("tbody th button")).toHaveText(["F-1001"]);
    await page.locator("#records-filter").fill("result");
    await expect(page.locator(".collection-summary")).toContainText("Modified");
    await tracer.savedViews.save({
      expectedVersion: saved.version,
      expectedSchemaVersion: 1,
      name: "Other author",
      id: saved.id,
      definition: saved.definition,
    });
    await open.click();
    await dialog.getByText("Update collection").click();
    await expect(dialog.getByRole("alert")).toContainText("changed");
    expect((await tracer.savedViews.list())[0].name).toBe("Other author");
  } finally {
    await f.close();
  }
});

for (const width of [1440, 390])
  test(
    "Saved collections restore ordered fields, typed scope and links without writing records at " +
      width +
      "px",
    async ({ page }) => {
      const f = await project(page);
      try {
        const { tracer } = f;
        const rows = (await tracer.queryEntities({ type: "finding" })).items;
        for (const [index, item] of rows.entries())
          await tracer.updateEntity(
            item.id,
            item.version,
            { fields: { ...item.fields, score: [2, 10, 1][index] } },
            1,
            origin,
          );
        const head = await tracer.workspaceClock();
        await page.setViewportSize({ width, height: 900 });
        await page.goto(f.url + "/?view=table");
        const table = grid(page),
          dialog = page.getByRole("dialog"),
          open = page.locator("#records-collections");
        await page.locator("#records-columns").click();
        await page.locator("#records-incoming").selectOption("supports");
        await page.getByRole("button", { name: "Move Score earlier" }).click();
        await page.getByLabel("Details", { exact: true }).uncheck();
        await page.locator("#records-filter").fill("Finding");
        await open.click();
        await dialog.getByLabel("Filter field").selectOption("score");
        await dialog.getByLabel("Comparison").selectOption("min");
        await dialog.getByLabel("Value", { exact: true }).fill("2");
        await dialog.getByLabel("Sort by").selectOption("score");
        await dialog.getByLabel("Direction").selectOption("desc");
        await dialog.getByLabel("Collection name").fill("Priority findings");
        await dialog.getByText("Save as new").click();
        await expect(dialog).toBeHidden();
        await expect(table.locator("tbody th button")).toHaveText(["F-2", "F-1"]);
        await page.reload();
        await expect(page.locator(".collection-summary")).toContainText("Priority findings");
        await expect(page.locator("#records-filter")).toHaveValue("Finding");
        await expect(table.locator("tbody th button")).toHaveText(["F-2", "F-1"]);
        await expect(table.locator("thead th")).toHaveText([
          "Identifier",
          /Incoming.*supports/i,
          "Score",
          "Text",
          "Flag",
        ]);
        await expect(table.locator("[data-incoming]")).toHaveCount(2);
        await open.click();
        await dialog.getByText("Reset collection").click();
        await expect(table.locator("tbody tr")).toHaveCount(3);
        const shortcut = page.getByRole("button", { name: "Priority findings", exact: true });
        const drawer = async () => {
          if (width <= 760) await page.getByRole("button", { name: "Open navigation" }).click();
        };
        await drawer();
        await page
          .getByRole("navigation", { name: "Table shortcuts" })
          .getByRole("button", { name: /^artifact$/i })
          .click();
        await expect(page.locator("#records-type")).toHaveValue("artifact");
        await page.locator("[data-view=graph]").click();
        await drawer();
        await shortcut.click();
        await expect(table.locator("tbody th button")).toHaveText(["F-2", "F-1"]);
        await table.getByRole("button", { name: /F-2 · Text:/ }).click();
        await drawer();
        await expect(shortcut).toBeDisabled();
        if (width <= 760) await page.keyboard.press("Escape");
        await page.locator("#records-cancel").click();
        await open.click();
        await dialog.getByText("Reset collection").click();
        await open.click();
        await dialog.getByRole("button", { name: "Open", exact: true }).click();
        await expect(table.locator("tbody th button")).toHaveText(["F-2", "F-1"]);
        await open.click();
        await dialog.getByLabel("Filter field").selectOption("flag");
        await dialog.locator("[name=value]").selectOption("false");
        await dialog.getByText("Update collection").click();
        await expect(table.locator("tbody th button")).toHaveText(["F-2", "F-1", "F-3"]);
        const [saved] = await tracer.savedViews.list();
        expect(saved.version).toBe(2);
        expect(saved.definition).toMatchObject({
          kind: "collection",
          incoming: "supports",
          filter: { field: "flag", value: false },
          columns: ["score", "text", "flag"],
        });
        await open.click();
        page.once("dialog", (d) => d.accept());
        await dialog.getByText("Delete", { exact: true }).click();
        await expect(dialog).toBeHidden();
        expect(await tracer.savedViews.list()).toEqual([]);
        expect(await tracer.workspaceClock()).toBe(head);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
      } finally {
        await f.close();
      }
    },
  );
test("Dragging and pasting from the clipboard stages only visible properties and can be discarded", async ({
  page,
  context,
}) => {
  const f = await project(page);
  try {
    const head = await f.tracer.workspaceClock();
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: f.url });
    await page.goto(f.url + "/?view=table");
    await page.locator("#records-columns").click();
    await page.getByLabel("Score", { exact: true }).uncheck();
    await page.locator("#records-select").click();
    const table = grid(page);
    const first = table.getByText("Finding 1", { exact: true });
    const last = table.getByRole("button", { name: /F-2 · Flag/ });
    await first.dragTo(last);
    await expect(table.locator("td[aria-selected=true]")).toHaveCount(4);
    await page.evaluate(() => navigator.clipboard.writeText("Updated 1\tTRUE\nUpdated 2\tTRUE"));
    await page.keyboard.press("Control+v");
    await expect(table.locator(".range-pending")).toHaveCount(4);
    await page.getByText("Review 4 changes").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).not.toContainText("score");
    await page.keyboard.press("Escape");
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByText("Discard changes").click();
    await expect(first).toBeVisible();
    await expect(page.locator("#records-select")).toBeVisible();
    expect(await f.tracer.workspaceClock()).toBe(head);
  } finally {
    await f.close();
  }
});
async function paste(page: Page, text: string) {
  await page.evaluate((value) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", value);
    document.activeElement!.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }),
    );
  }, text);
}
test("Table stages a rectangular paste and fill, then applies one reviewed changeset", async ({
  page,
}) => {
  const f = await project(page);
  try {
    const head = await f.tracer.workspaceClock();
    await page.goto(f.url + "/?view=table");
    const table = grid(page);
    await page.getByRole("button", { name: "Select cells" }).click();
    await table.getByRole("button", { name: /F-1 · Score/ }).click();
    await page.keyboard.press("Shift+ArrowRight");
    await page.keyboard.press("Shift+ArrowDown");
    await expect(table.locator("td[aria-selected=true]")).toHaveCount(4);
    await paste(page, "1\tTRUE\r\n2\tbad");
    await expect(page.locator(".records-tools")).toContainText("F-2 · flag");
    await expect(table.locator(".range-pending")).toHaveCount(0);
    await paste(page, "1\tTRUE\r\n2\tfalse\r\n");
    await expect(table.locator(".range-pending")).toHaveCount(3);
    await page.keyboard.press("Control+z");
    await expect(table.locator(".range-pending")).toHaveCount(0);
    await page.keyboard.press("Control+Shift+z");
    await table.getByRole("button", { name: /F-1 · score/i }).click();
    await table.getByRole("button", { name: /F-3 · Flag/ }).click({ modifiers: ["Shift"] });
    await page.getByRole("button", { name: "Fill down" }).click();
    await expect(table.locator(".range-pending")).toHaveCount(6);
    await page.locator("[data-view=graph]").click();
    await page.locator("[data-view=table]").click();
    await expect(table.locator(".range-pending")).toHaveCount(6);
    await page.getByRole("button", { name: "Review 6 changes" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.locator("tbody tr")).toHaveCount(6);
    await expect(dialog).toContainText("3 records");
    expect(await f.tracer.workspaceClock()).toBe(head);
    await dialog.getByText("Apply changes").click();
    await expect(dialog).toBeHidden();
    expect(await f.tracer.workspaceClock()).toBe(head + 1);
    const saved = (await f.tracer.queryEntities({ type: "finding" })).items;
    for (const item of saved) {
      expect(item.version).toBe(2);
      expect(item.fields).toMatchObject({
        score: 1,
        flag: true,
        details: { index: Number(item.key!.slice(2)) - 1 },
      });
    }
  } finally {
    await f.close();
  }
});
test("Grouped review retains staged values on unavailable context and independent evidence changes", async ({
  page,
}) => {
  const f = await project(page);
  try {
    const { tracer } = f;
    const [first, second, third] = (await tracer.queryEntities({ type: "finding" })).items;
    const before = await tracer.workspaceClock();
    await page.goto(f.url + "/?view=table");
    await grid(page).getByText("F-1", { exact: true }).click();
    await page.keyboard.press("ArrowRight");
    await paste(page, "One\t4\nTwo\t5");
    await page.route("**/api/proposal-context*", (route) => route.abort(), { times: 1 });
    await page.getByRole("button", { name: "Review 4 changes" }).click();
    const dialog = page.getByRole("dialog");
    const apply = dialog.getByText("Apply changes");
    await expect(dialog).toContainText("Context unavailable");
    await expect(apply).toBeDisabled();
    await dialog.getByText("Retry review").click();
    await expect(apply).toBeEnabled();
    await tracer.evidence.recordReceipt(
      {
        outputId: third.id,
        expectedOutputVersion: 1,
        outcome: "Prior observations",
        inputs: [first, second].map((row) => ({
          entityId: row.id,
          expectedVersion: 1,
          fields: ["text", "score"],
        })),
      },
      origin,
    );
    await apply.click();
    await expect(dialog.getByRole("alert")).toContainText("Evidence changed");
    await expect(apply).toBeDisabled();
    expect(await tracer.getEntity(first.id)).toEqual(first);
    expect(await tracer.getEntity(second.id)).toEqual(second);
    await dialog.getByText("Refresh review").click();
    await expect(dialog.locator("tbody tr")).toHaveCount(4);
    await expect(dialog.locator("[data-receipts]")).toHaveCount(2);
    const receipt = dialog.locator("[data-receipts]").first();
    await receipt.locator("summary").first().click();
    await receipt.locator(".proposal-evidence summary").click();
    await expect(receipt.locator(".proposal-comparison")).toHaveCount(2);
    await expect(receipt).toContainText("Prior observations");
    await apply.click();
    await expect(dialog).toBeHidden();
    expect(await tracer.workspaceClock()).toBe(before + 1);
    expect((await tracer.getEntity(first.id)).fields).toMatchObject({ text: "One", score: 4 });
    expect((await tracer.getEntity(second.id)).fields).toMatchObject({ text: "Two", score: 5 });
  } finally {
    await f.close();
  }
});
for (const outcome of ["conflict", "lost response"] as const)
  test("Table grouped paste handles " + outcome + " without replay", async ({ page }) => {
    const f = await project(page);
    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(f.url + "/?view=table");
      const table = grid(page);
      await table.getByText("F-1", { exact: true }).click();
      await page.keyboard.press("ArrowRight");
      await paste(page, "One\nTwo");
      await page.getByRole("button", { name: "Review 2 changes" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByText("Apply changes")).toBeEnabled();
      let writes = 0;
      await page.route("**/api/changesets", async (route) => {
        writes++;
        if (outcome === "conflict") return route.continue();
        const response = await route.fetch();
        await route.fulfill({ response, body: "lost" });
      });
      if (outcome === "conflict") {
        const row = (await f.tracer.queryEntities({ key: "F-2" })).items[0];
        await f.tracer.updateEntity(
          row.id,
          row.version,
          { fields: { text: "Concurrent" } },
          1,
          origin,
        );
      }
      const head = await f.tracer.workspaceClock();
      await dialog.getByText("Apply changes").click();
      await expect(dialog.getByRole("alert")).not.toBeEmpty();
      if (outcome === "lost response") {
        await dialog.getByText("Inspect saved result").click();
        await dialog.getByText("I have inspected the result").click();
        await expect(dialog).toContainText("Project refreshed");
      }
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(page.getByRole("button", { name: "Review 2 changes" })).toBeVisible();
      expect(writes).toBe(1);
      expect(await f.tracer.workspaceClock()).toBe(head + Number(outcome === "lost response"));
      expect((await f.tracer.queryEntities({ key: "F-1" })).items[0].fields.text).toBe(
        outcome === "conflict" ? "Finding 1" : "One",
      );
    } finally {
      await f.close();
    }
  });

test("Table rolls back a new source if its target changes before submission", async ({ page }) => {
  const f = await project(page);
  try {
    const { tracer } = f;
    await page.goto(f.url + "/?view=table");
    await page.locator("#records-type").selectOption("finding");
    await page.locator("#records-columns").click();
    await page.locator("#records-incoming").selectOption("supports");
    await grid(page).locator('[data-incoming="F-1"]').getByText("+ Connect").click();
    const dialog = page.getByRole("dialog");
    await dialog.locator("[data-mode]").selectOption("create");
    await dialog.getByLabel("Identifier").fill("A-NEW");
    await dialog.getByLabel(/^Description/).fill("Do not orphan");
    const target = (await tracer.queryEntities({ key: "F-1" })).items[0];
    await tracer.updateEntity(
      target.id,
      target.version,
      { fields: { text: "Other version" } },
      1,
      origin,
    );
    const head = await tracer.workspaceClock();
    await dialog.getByText("Create and connect").click();
    await expect(dialog.getByRole("alert")).not.toBeEmpty();
    await expect(dialog.getByLabel(/^Description/)).toHaveValue("Do not orphan");
    expect(await tracer.workspaceClock()).toBe(head);
    expect((await tracer.queryEntities({ key: "A-NEW" })).items).toHaveLength(0);
    expect((await tracer.queryRelationships({ target: target.id })).items).toHaveLength(0);
  } finally {
    await f.close();
  }
});

test("Table creates an incoming source atomically, searches outgoing targets and preserves connection properties", async ({
  page,
}) => {
  const f = await project(page, 60);
  try {
    const { tracer } = f;
    const before = await tracer.workspaceClock();
    await page.goto(f.url + "/?view=table");
    await page.locator("#records-type").selectOption("finding");
    await page.locator("#records-columns").click();
    await page.locator("#records-incoming").selectOption("supports");
    const table = grid(page);
    await table
      .getByRole("button", { name: "Connect incoming supports for F-1", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog.locator("[data-mode]").selectOption("create");
    const search = dialog.locator("[data-search]");
    await expect(search).toBeHidden();
    await expect(search).toBeDisabled();
    await dialog.locator("[data-mode]").selectOption("existing");
    await expect(search).toBeVisible();
    await expect(search).toBeEnabled();
    await dialog.locator("[data-mode]").selectOption("create");
    await dialog.getByLabel("Identifier").fill("A-1");
    await dialog.getByLabel(/^Description/).fill("Supporting source");
    await dialog.getByLabel("Weight").fill("2.5");
    await dialog.getByLabel("Metadata (JSON)").fill("{");
    await dialog.getByText("Create and connect").click();
    await expect(dialog.getByRole("alert")).toContainText("valid JSON");
    expect(await tracer.workspaceClock()).toBe(before);
    await dialog.getByLabel("Metadata (JSON)").fill('{"source":true}');
    await dialog.getByText("Create and connect").click();
    await expect(dialog).toBeHidden();
    await expect(table.locator('[data-incoming="F-1"]')).toContainText("A-1");
    expect(await tracer.workspaceClock()).toBe(before + 1);
    const source = (await tracer.queryEntities({ key: "A-1" })).items[0];
    const first = (await tracer.queryRelationships({ source: source.id })).items[0];
    expect(first.target).toBe((await tracer.queryEntities({ key: "F-1" })).items[0].id);
    expect(first.fields).toEqual({ weight: 2.5, metadata: { source: true } });
    await page.locator("#records-type").selectOption("artifact");
    await page.locator("#records-columns").click();
    await page.locator("#records-outgoing").selectOption("supports");
    const cell = table.locator('[data-outgoing="A-1"]');
    await cell.getByText("F-1", { exact: true }).click();
    await dialog.getByText("Edit connection properties").click();
    await dialog.getByLabel("Weight").fill("3");
    await dialog.getByText("Save connection").click();
    await expect(dialog).toBeHidden();
    expect((await tracer.queryRelationships({ source: source.id })).items[0].fields).toEqual({
      weight: 3,
      metadata: { source: true },
    });
    await cell.getByText("+ Connect").click();
    await dialog.getByLabel("Search records").fill("F-60");
    await dialog.locator("[data-results] button").filter({ hasText: "F-60" }).click();
    await dialog.getByRole("button", { name: "Connect", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(cell).toContainText("F-60");
    const links = (await tracer.queryRelationships({ source: source.id })).items;
    expect(links).toHaveLength(2);
    expect(links.map((link) => link.target)).toContain(
      (await tracer.queryEntities({ key: "F-60" })).items[0].id,
    );
    await cell.getByText("+ Connect").click();
    await dialog.getByLabel("Search records").fill("F-60");
    await dialog.locator("[data-results] button").filter({ hasText: "F-60" }).click();
    await dialog.getByRole("button", { name: "Connect", exact: true }).click();
    await expect(dialog.getByRole("alert")).not.toBeEmpty();
    expect(await tracer.workspaceClock()).toBe(before + 3);
  } finally {
    await f.close();
  }
});

test("Incoming column distinguishes parallel links, retries failed reads and keeps unlinked rows", async ({
  page,
}) => {
  const f = await project(page);
  try {
    const { tracer } = f;
    const source = await tracer.createEntity(
      { type: "artifact", key: "A", fields: { description: "Original <note>" } },
      1,
      origin,
    );
    const target = (await tracer.queryEntities({ key: "F-1" })).items[0];
    for (let i = 0; i < 6; i++)
      await tracer.createRelationship(
        { source: source.id, target: target.id, type: "supports", fields: {} },
        1,
        origin,
      );
    await page.setViewportSize({ width: 390, height: 840 });
    await page.goto(f.url + "/?view=table");
    await page.locator("#records-type").selectOption("finding");
    await page.locator("#records-columns").click();
    await page.route("**/api/workspace-incoming*", (route) => route.abort(), { times: 1 });
    await page.locator("#records-incoming").selectOption("supports");
    const table = grid(page),
      cell = table.locator('[data-incoming="F-1"]');
    await cell.getByText("Retry").click();
    await expect(table.getByText("No matching links")).toHaveCount(2);
    await cell.getByText("More…").click();
    const links = cell.locator("[data-incoming-link]");
    await expect(links).toHaveCount(6);
    const ids = await links.evaluateAll((buttons) =>
      buttons.map((button) => button.getAttribute("data-incoming-link")),
    );
    expect(new Set(ids).size).toBe(6);
    await table.getByText("Finding 1", { exact: true }).click();
    const editor = table.getByLabel(/^Text/);
    await editor.fill("Draft");
    await editor.press("Alt+Enter");
    await expect(links.first()).toBeFocused();
    await links.last().click();
    await expect(page.getByRole("dialog")).toContainText(ids[5]!);
    await expect(page.getByRole("dialog")).toContainText("Original <note>");
    await page.keyboard.press("Escape");
    await expect(editor).toHaveValue("Draft");
    await editor.press("Escape");
    await expect(table.locator("tbody tr")).toHaveCount(3);
    await links.last().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText("Edit connection properties").click();
    await dialog.getByLabel("Weight").fill("0");
    await dialog.getByLabel("Checked").selectOption("false");
    await dialog.getByText("Save connection").click();
    await expect(dialog).toBeHidden();
    const saved = (await tracer.queryRelationships({ target: target.id })).items;
    expect(saved.filter((item) => item.version === 2).map((item) => item.id)).toEqual([ids[5]]);
    expect(saved.find((item) => item.id === ids[5])?.fields).toEqual({ weight: 0, checked: false });
  } finally {
    await f.close();
  }
});
test("Table enters thirty records from an empty type without reopening a form", async ({
  page,
}) => {
  const f = await project(page, 0);
  try {
    await page.goto(f.url + "/?view=table");
    await page.locator("#records-type").selectOption("finding");
    await page.locator("#records-add").click();
    const field = page.locator(".records-new").getByLabel(/^Text/);
    for (let i = 1; i <= 30; i++) {
      await expect(field).toHaveValue("");
      await expect(field).toBeFocused();
      await field.fill("Finding " + i);
      if (i < 29) {
        await field.press("Control+Shift+Enter");
        continue;
      }
      await page
        .getByRole("button", { name: i === 30 ? "Save" : "Save and add another", exact: true })
        .click();
    }
    await expect(grid(page).locator("tbody tr")).toHaveCount(30);
    const records = await f.tracer.queryEntities({ type: "finding", limit: 50 });
    expect(new Set(records.items.map((item) => item.fields.text)).size).toBe(30);
    await page.reload();
    await expect(grid(page).locator("tbody tr")).toHaveCount(30);
  } finally {
    await f.close();
  }
});

test("Table retains an uncertain edit while the original save is inspected without replay", async ({
  page,
}) => {
  const f = await project(page);
  try {
    await page.goto(f.url + "/?view=table");
    let writes = 0;
    await page.route("**/api/changesets", async (route) => {
      writes++;
      const response = await route.fetch();
      await route.fulfill({ response, body: "unreadable" });
    });
    await grid(page).getByText("Finding 1", { exact: true }).click();
    const input = grid(page).getByLabel(/^Text/);
    await input.fill("One save only");
    await input.press("Enter");
    const inspect = page.locator('[data-action="inspect-pending-save"]');
    await expect(inspect).toBeVisible();
    await expect(input).toHaveValue("One save only");
    await expect(page.locator("#records-cancel")).toBeDisabled();
    await inspect.click();
    await page.locator("#acknowledge-pending-save").click();
    await page.locator("#records-cancel").click();
    await expect(grid(page).getByText("One save only")).toBeVisible();
    expect(writes).toBe(1);
  } finally {
    await f.close();
  }
});

test("Historical Table is read only without losing the pending current edit", async ({ page }) => {
  const f = await project(page);
  try {
    const item = (await f.tracer.queryEntities({ key: "F-1" })).items[0];
    await f.tracer.updateEntity(
      item.id,
      item.version,
      { fields: { ...item.fields, text: "Current" } },
      1,
      origin,
    );
    await page.goto(f.url + "/?view=table");
    const table = grid(page);
    await table.getByText("Current", { exact: true }).click();
    await table.getByLabel(/^Text/).fill("Pending");
    await page.locator("#revision-range").press("ArrowLeft");
    await expect(table).toHaveAttribute("aria-readonly", "true");
    await expect(page.locator("#records-add")).toBeDisabled();
    await table.getByText("Finding 1", { exact: true }).click();
    await expect(table.locator("input")).toHaveCount(0);
    await page.locator("[data-action=latest]").click();
    await expect(table.getByLabel(/^Text/)).toHaveValue("Pending");
    await page.locator("#records-cancel").click();
    await expect(table.getByText("Current", { exact: true })).toBeVisible();
  } finally {
    await f.close();
  }
});
for (const width of [1440, 680, 390])
  test(`Table edits typed cells, filters, keeps an interrupted edit and adds successive rows at ${width}px`, async ({
    page,
  }) => {
    const f = await project(page);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    try {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(f.url);
      await page.locator("[data-view=table]").click();
      const table = grid(page);
      await expect(table.locator("tbody tr")).toHaveCount(3);
      const filter = page.getByRole("searchbox", { name: "Filter records" });
      await filter.fill("finding 2");
      await expect(table.locator("tbody tr")).toHaveCount(1);
      await page.locator("#records-columns").click();
      await page.getByLabel("Details", { exact: true }).uncheck();
      await expect(table.getByRole("columnheader", { name: "Details" })).toHaveCount(0);
      await page.locator("#records-columns").click();
      await table.getByText("F-2", { exact: true }).click();
      await page.keyboard.press("ArrowRight");
      await expect(table.getByRole("button", { name: /F-2 · Text/ })).toBeFocused();
      await page.keyboard.press("F2");
      const text = table.getByLabel(/^Text/);
      await text.fill("Revised finding 2");
      await page.locator("[data-view=graph]").click();
      await expect(page.locator('.node[data-key="F-2"]')).toHaveAttribute("aria-pressed", "true");
      await page.locator("[data-view=table]").click();
      await expect(text).toHaveValue("Revised finding 2");
      await text.press("Enter");
      await expect(table.getByText("Revised finding 2")).toBeVisible();
      const item = async () => (await f.tracer.queryEntities({ key: "F-2" })).items[0];
      expect((await item()).fields).toEqual({
        text: "Revised finding 2",
        score: 0,
        flag: false,
        details: { index: 1 },
      });
      await table.getByRole("button", { name: /Score: 0/ }).click();
      await table.getByLabel("Score").fill("12.5");
      await page.keyboard.press("Control+Enter");
      await expect(table.getByText("12.5")).toBeVisible();
      await table.getByRole("button", { name: /Flag: false/ }).click();
      await table.getByLabel("Flag").selectOption("true");
      await page.keyboard.press("Escape");
      expect((await item()).fields.flag).toBe(false);
      await page.locator("#records-type").selectOption("artifact");
      await expect(filter).toHaveValue("");
      await page.locator("#records-add").click();
      const create = page.locator(".records-new");
      await create.getByLabel("Identifier").fill("SOURCE-1");
      await create.getByLabel(/^Description/).fill("Research note");
      await page.getByRole("button", { name: "Save and add another" }).click();
      await expect(create.getByLabel("Identifier")).toHaveValue("SOURCE-02");
      await create.getByLabel(/^Description/).fill("Research update");
      await create.getByLabel(/^Description/).press("Enter");
      await expect(table.locator("tbody tr")).toHaveCount(2);
      await page.reload();
      await expect(table.getByText("Research update")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      expect(errors).toEqual([]);
    } finally {
      await f.close();
    }
  });

test("Table reads one pinned batch at a time and follows an off-window selection into Graph", async ({
  page,
}) => {
  const f = await project(page, 1001);
  const requests: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/workspace-page")) requests.push(r.url());
  });
  try {
    await page.goto(f.url + "/?view=table");
    const table = grid(page);
    await expect(table.locator("tbody tr")).toHaveCount(50);
    expect(requests).toHaveLength(1);
    await expect(page.locator(".records-pager")).toContainText("more available");
    await page.locator("#records-next").click();
    await expect(page.locator(".records-pager")).toContainText("51–100");
    await page.locator("#records-prev").click();
    await page.locator("#records-filter").fill("missing");
    await expect(table.locator("tbody tr")).toHaveCount(0);
    await page.locator("#records-next").click();
    await expect(page.locator(".records-pager")).toContainText("Batch 2");
    expect(requests).toHaveLength(2);
    await page.locator("#records-filter").fill("");
    const row = table.locator("tbody tr").first();
    const key = await row.locator("th button").innerText();
    await row.locator("th button").click();
    await page.locator("[data-view=graph]").click();
    await expect(page.locator(`.node[data-key="${key}"]`)).toHaveAttribute("aria-pressed", "true");
    await page.locator("[data-view=table]").click();
    await expect(table.locator("tr[aria-selected=true] th button")).toHaveText(key);
  } finally {
    await f.close();
  }
});

test("Table preserves a rejected draft and cannot overwrite a concurrent change", async ({
  page,
}) => {
  const f = await project(page);
  try {
    await page.goto(f.url + "/?view=table");
    const table = grid(page);
    await table.getByRole("button", { name: /F-1 · Details/ }).click();
    const details = table.getByLabel("Details (JSON)");
    await details.fill("{");
    await details.press("Control+Enter");
    await expect(page.locator(".records-draft")).toContainText("valid JSON");
    const item = (await f.tracer.queryEntities({ key: "F-1" })).items[0];
    await f.tracer.updateEntity(
      item.id,
      item.version,
      { fields: { ...item.fields, text: "External change" } },
      1,
      origin,
    );
    await details.fill('{"n":2}');
    await details.press("Control+Enter");
    await expect(page.locator(".records-draft .form-error")).not.toContainText("valid JSON");
    await expect(page.locator(".records-draft .form-error")).not.toBeEmpty();
    await expect(details).toHaveValue('{"n":2}');
    await page.locator("#records-cancel").click();
    expect((await f.tracer.queryEntities({ key: "F-1" })).items[0].fields.text).toBe(
      "External change",
    );
  } finally {
    await f.close();
  }
});

test("Inline new-row entry, keyboard shortcuts, direct cell lookup and column resizing work together", async ({
  page,
}) => {
  const f = await project(page, 2);
  try {
    const { tracer } = f;
    await tracer.createEntity(
      { type: "artifact", key: "ART-001", fields: { description: "Primary evidence" } },
      1,
      origin,
    );
    await tracer.createEntity(
      { type: "artifact", key: "ART-002", fields: { description: "Secondary evidence" } },
      1,
      origin,
    );
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto(f.url + "/?view=table");
    const table = grid(page);

    // Inline add row sits inside tfoot; pressing N on Identifier starts inline creation
    await expect(table.locator("tfoot #records-add")).toBeVisible();
    await table.getByText("F-1", { exact: true }).click();
    await page.keyboard.press("n");
    const createRow = table.locator("tfoot.records-new");
    await expect(createRow).toBeVisible();
    await expect(createRow.getByLabel("Identifier")).toHaveValue("F-03");
    await createRow.getByLabel(/^Text/).fill("Inline row three");
    await createRow.getByLabel(/^Text/).press("Enter");
    await expect(table.locator("tbody tr")).toHaveCount(3);
    await expect(table.getByText("Inline row three")).toBeVisible();

    // Direct relationship lookup right from a link cell (keyboard @ and popover)
    await page.locator("#records-columns").click();
    await page.locator("#records-incoming").selectOption("supports");
    await page.locator("#records-columns").click();
    await expect(table.locator('[data-incoming="F-1"] [data-quick-connect]')).toBeVisible();
    await table.getByText("F-1", { exact: true }).click();
    await page.keyboard.press("@");
    const lookup = page.locator(".record-link-lookup");
    await expect(lookup).toBeVisible();
    const search = lookup.getByRole("combobox");
    await search.fill("ART-002");
    await expect(lookup.getByRole("option")).toHaveCount(1);
    await search.press("Enter");
    await expect(lookup).toBeHidden();
    await expect(table.locator('[data-incoming="F-1"]')).toContainText("ART-002");

    // Duplicate connection via quick lookup shows inline error without creating a duplicate
    const headAfterLink = await tracer.workspaceClock();
    await table.locator('[data-incoming="F-1"] [data-quick-connect]').click();
    await lookup.getByRole("combobox").fill("ART-002");
    await expect(lookup.getByRole("option")).toHaveCount(1);
    await lookup.getByRole("option").first().click();
    await expect(lookup.getByRole("alert")).not.toBeEmpty();
    expect(await tracer.workspaceClock()).toBe(headAfterLink);

    // + Create new… hands off to create-and-connect with 3-digit suggested identifier ART-003
    await lookup.getByText("+ Create new…").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByLabel("Identifier")).toHaveValue("ART-003");
    await page.keyboard.press("Escape");

    // Column width resizing via pointer drag and double-click reset
    const textHeader = table.locator('thead th[data-col-key="field:text"]');
    const beforeWidth = (await textHeader.boundingBox())!.width;
    const handle = textHeader.locator(".col-resize-handle");
    const box = (await handle.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2);
    await page.mouse.up();
    const afterWidth = (await textHeader.boundingBox())!.width;
    expect(afterWidth).toBeGreaterThan(beforeWidth + 80);
    await page.locator("#records-columns").click();
    await expect(page.locator("#records-reset-widths")).toBeVisible();
    await page.locator("#records-reset-widths").click();
    await expect(textHeader).not.toHaveAttribute("data-resized", "");
  } finally {
    await f.close();
  }
});

for (const width of [1440, 390])
  test(`Multi-record selection supports compare, bulk field update and bulk connect at ${width}px`, async ({
    page,
  }) => {
    const f = await project(page, 3);
    try {
      const { tracer } = f;
      const art = await tracer.createEntity(
        { type: "artifact", key: "ART-01", fields: { description: "Shared source" } },
        1,
        origin,
      );
      await page.setViewportSize({ width, height: 900 });
      await page.goto(f.url + "/?view=table");
      const table = grid(page);

      // Select F-1 and F-3 via checkboxes
      await table.getByLabel("Select F-1").click();
      await table.getByLabel("Select F-3").click();
      const bar = page.locator(".records-selection-bar");
      await expect(bar).toContainText("2 selected");

      // Compare selected records without modifying project revision
      const head = await tracer.workspaceClock();
      await bar.getByRole("button", { name: "Compare" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toContainText("Compare 2 records");
      await expect(dialog.locator(".compare-diff")).toHaveCount(2);
      await page.keyboard.press("Escape");
      expect(await tracer.workspaceClock()).toBe(head);

      // Bulk set field flows through grouped review and commits in one revision
      await bar.getByRole("button", { name: "Set field…" }).click();
      await dialog.getByLabel("Field").selectOption("score");
      await dialog.getByLabel("Score").fill("42");
      await dialog.getByRole("button", { name: "Review changes" }).click();
      await expect(dialog.locator("tbody tr")).toHaveCount(2);
      await dialog.getByRole("button", { name: "Apply changes" }).click();
      await expect(dialog).toBeHidden();
      expect(await tracer.workspaceClock()).toBe(head + 1);
      expect((await tracer.queryEntities({ key: "F-1" })).items[0].fields.score).toBe(42);
      expect((await tracer.queryEntities({ key: "F-2" })).items[0].fields.score).toBe(0);
      expect((await tracer.queryEntities({ key: "F-3" })).items[0].fields.score).toBe(42);

      // Select all via header checkbox and bulk connect to ART-01 in one revision
      await table.getByLabel("Select all visible rows").click();
      await expect(bar).toContainText("3 selected");
      await bar.getByRole("button", { name: "Connect…" }).click();
      await dialog.locator("[data-results] button").filter({ hasText: "ART-01" }).click();
      await dialog.getByRole("button", { name: "Connect 3 records" }).click();
      await expect(dialog).toBeHidden();
      expect(await tracer.workspaceClock()).toBe(head + 2);
      const links = (await tracer.queryRelationships({ source: art.id })).items;
      expect(links).toHaveLength(3);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    } finally {
      await f.close();
    }
  });
