import { resolve } from "node:path";
import { test, expect, closeTestPage } from "./browser-test.ts";
import { SQLiteRepository } from "../src/persistence/sqlite.ts";
import { Tracer } from "../src/application/service.ts";
import { startLocalServer } from "../src/interfaces/local-server.ts";

const actor = { actor: "authoring-test" };

test("Graph creation uses custom fields and keeps each type's values separate", async ({
  page,
}) => {
  const repository = new SQLiteRepository(":memory:");
  const tracer = new Tracer(repository);
  await tracer.setSchema(
    {
      entityTypes: {
        conclusion: {
          fields: {
            text: { type: "string", required: true },
            key: { type: "number" },
            type: { type: "boolean" },
          },
        },
        artifact: { fields: { description: { type: "string", required: true } } },
      },
      relationshipTypes: {},
    },
    0,
    actor,
  );
  await tracer.createEntity(
    { type: "conclusion", key: "C-1", fields: { text: "Original" } },
    1,
    actor,
  );
  const server = await startLocalServer(tracer, resolve("dist"), 0);
  try {
    await page.goto(server.origin);
    await expect(page.locator(".node").first()).toBeVisible();
    await page.keyboard.press("/");
    await page.getByLabel("Search artifacts and commands").fill("Add existing record");
    await page.locator("[data-command]").click();
    await page.locator("#create-new").click();
    const form = page.locator("#create-form");
    const type = form.locator('[name="type"]');
    await type.selectOption("conclusion");
    await form.locator('[name="key"]').fill("C-2");
    await form.getByLabel(/^Text/).fill("Second conclusion");
    await form.locator('[data-record-field="key"]').fill("0");
    await form.locator('[data-record-field="type"]').selectOption("false");
    await type.selectOption("artifact");
    await expect(form.getByLabel(/^Description/)).toHaveValue("");
    await type.selectOption("conclusion");
    await expect(form.getByLabel(/^Text/)).toHaveValue("Second conclusion");
    await form.locator('[type="submit"]').click();
    await expect(form).toBeHidden();
    expect((await tracer.queryEntities({ key: "C-2" })).items[0].fields).toEqual({
      text: "Second conclusion",
      key: 0,
      type: false,
    });
  } finally {
    await closeTestPage(page);
    await server.close();
    repository.close();
  }
});
test("Matrix authors a custom conclusion and creates a typed source and relationship together", async ({
  page,
}) => {
  const repository = new SQLiteRepository(":memory:");
  const tracer = new Tracer(repository);
  await tracer.setSchema(
    {
      entityTypes: {
        conclusion: {
          fields: {
            text: { type: "string", required: true },
            score: { type: "number", required: true },
            published: { type: "boolean", required: true },
            context: { type: "json" },
            note: { type: "string" },
          },
        },
        artifact: { fields: { description: { type: "string", required: true } } },
      },
      relationshipTypes: {
        generated_from: {
          source: ["conclusion"],
          target: ["artifact"],
          fields: { weight: { type: "number", required: true } },
        },
      },
    },
    0,
    actor,
  );
  await tracer.createEntity(
    {
      type: "conclusion",
      key: "C-1",
      fields: { text: "Initial finding", score: 1, published: true },
    },
    1,
    actor,
  );
  const server = await startLocalServer(tracer, resolve("dist"), 0);
  try {
    await page.goto(server.origin + "/?view=matrix");
    await page.locator("[data-grid-create-root]").click();
    const form = page.locator("#create-form");
    await expect(form.locator('[name="title"]')).toHaveCount(0);
    await form.getByLabel("Text").fill("Preliminary association");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(form.getByLabel("Score")).toBeFocused();
    await form.getByLabel("Score").fill("0");
    await form.getByLabel("Published").selectOption("false");
    await form.getByText("More fields").click();
    await form.getByLabel("Identifier").fill("C-2");
    await form.getByLabel("Context").fill("{");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(form.getByRole("alert")).toContainText("valid JSON");
    const stored = async () => (await tracer.queryEntities({ key: "C-2" })).items[0];
    expect(await stored()).toBeUndefined();
    await form.getByLabel("Context").fill('{"source":null}');
    await form.getByRole("button", { name: "Save" }).click();
    await expect(form).toHaveCount(0);
    const expected = {
      text: "Preliminary association",
      score: 0,
      published: false,
      context: { source: null },
    };
    expect((await stored()).fields).toEqual(expected);
    await page.reload();
    const cell = page.locator('[data-grid-artifact="C-2"]').first();
    await expect(cell).toContainText(expected.text);
    await cell.dblclick();
    const edit = page.locator("#matrix-cell-form");
    await edit.getByLabel(/^Text/).fill("Revised finding");
    await edit.getByRole("button", { name: "Save" }).click();
    await expect(edit).toHaveCount(0);
    expect((await stored()).fields).toEqual({ ...expected, text: "Revised finding" });
    await page.locator(".trace-config-toggle summary").click();
    await page.locator("#trace-column-count").selectOption("1");
    await page.locator(".trace-config-toggle summary").click();
    await page.locator('[data-grid-col="1"] [data-cell-add]').first().click();
    await edit.locator("[data-cell-create]").click();
    await edit.getByLabel("Description").fill("Dataset extract");
    await edit.getByLabel("Weight").fill("0.25");
    await edit.getByRole("button", { name: "Save" }).click();
    await expect(edit).toHaveCount(0);
    expect((await tracer.queryEntities({ type: "artifact" })).items[0].fields).toEqual({
      description: "Dataset extract",
    });
    expect((await tracer.queryRelationships({ type: "generated_from" })).items[0].fields).toEqual({
      weight: 0.25,
    });
  } finally {
    await closeTestPage(page);
    await server.close();
    repository.close();
  }
});
