const { test, expect, openMarkdown } = require("./fixtures");

const editorFixture = "# A\n\n## Feature\n### Task\n- [ ] A item";

/** @param {import("@playwright/test").Page} page @param {"task" | "feature"} kind */
async function openEditor(page, kind) {
  if (kind === "task") {
    await page.locator(".card-header").hover();
    await page.locator('[data-edit="task"]').click();
  } else {
    await page.locator(".release-heading").hover();
    await page.locator(".feature-menu-button").click();
    await page.locator('[data-edit="feature"]').click();
  }
}

for (const kind of ["task", "feature"]) {
  test(`file-opening shortcuts preserve an open ${kind} editor and its draft`, async ({ page }) => {
    await openMarkdown(page, editorFixture);
    await page.evaluate(() => {
      window.__editorOpenCount = 0;
      window.MDManager.files.open = async () => {
        window.__editorOpenCount++;
        return { handle: { name: "B.md" }, markdown: "# B\n## B feature\n### B task\n- [ ] B item" };
      };
    });
    await openEditor(page, /** @type {"task" | "feature"} */ (kind));
    await page.locator(`#${kind}EditorTitle`).fill("Draft title");
    for (const shortcut of ["Control+o", "Meta+o"]) await page.keyboard.press(shortcut);
    expect(await page.evaluate(() => window.__editorOpenCount)).toBe(0);
    await expect(page.locator(`#${kind}Editor`)).toBeVisible();
    await expect(page.locator(`#${kind}EditorTitle`)).toHaveValue("Draft title");
    await expect(page.locator("#projectTitle")).toHaveText("A");
    await page.locator(kind === "task" ? "#cancelTaskEditor" : "#cancelFeatureEditor").click();
    await page.keyboard.press("Control+o");
    await expect(page.locator("#projectTitle")).toHaveText("B");
  });

  test(`project replacement closes the ${kind} editor and rejects its stale callback`, async ({ page }) => {
    await openMarkdown(page, editorFixture);
    await page.evaluate(kind => {
      const method = kind === "task" ? "open" : "openFeature";
      const original = window.MDManager.editor[method];
      /** @param {...any} args */
      window.MDManager.editor[method] = (...args) => {
        window.__staleDraftSave = args[2];
        original(...args);
      };
      window.MDManager.files.open = () => new Promise(resolve => {
        window.__finishFileOpen = () => resolve({ handle: { name: "B.md" }, markdown: "# B\n## B feature\n### B task\n- [ ] B item" });
      });
    }, kind);
    await page.keyboard.press("Control+o");
    await expect.poll(() => page.evaluate(() => typeof window.__finishFileOpen)).toBe("function");
    await openEditor(page, /** @type {"task" | "feature"} */ (kind));
    await page.locator(`#${kind}EditorTitle`).fill("Stale draft");
    await page.evaluate(() => window.__finishFileOpen());
    await expect(page.locator("#projectTitle")).toHaveText("B");
    await expect(page.locator(`#${kind}Editor`)).not.toBeVisible();
    await page.evaluate(kind => {
      window.__staleDraftSave(kind === "task" ? { title: "Stale draft", lines: ["- [ ] Stale item"] } : { title: "Stale draft", metadata: "", info: "", warn: "" });
    }, kind);
    await expect(page.locator(".release-title")).toHaveAttribute("data-full-title", "B feature");
    await expect(page.locator(".card-title")).toHaveAttribute("data-full-title", "B task");
    await expect(page.locator(".todo-text")).toHaveText("B item");
    await expect(page.locator("#undoChange")).toBeDisabled();
    await expect(page.locator("#saveFile")).toHaveAttribute("aria-label", "Saved");
  });
}
