const { test, expect, openMarkdown } = require("./fixtures");

test("a task card shows plain lists, code blocks, and nested todos as written", async ({ page }) => {
  await openMarkdown(page, `# Content

## Feature

### Task
- Plain item
  - Nested item
\`\`\`md
#### Not a group
- [ ] Not a todo
\`\`\`
- [ ] Parent
  - [x] ~Child~`);
  const card = page.locator("#content > .release .card").first();
  await card.locator(".card-header").click();
  await expect(card.locator(".text-list > li > span")).toHaveText(["Plain item"]);
  await expect(card.locator(".text-list ul li > span")).toHaveText(["Nested item"]);
  await expect(card.locator("pre code")).toHaveText("#### Not a group\n- [ ] Not a todo");
  await expect(card.locator(".todo-item .todo-text")).toHaveText(["Parent", "Child"]);
  await expect(card.locator('.todo-item[data-depth="1"] .todo-text')).toHaveText("Child");
  await expect(page.locator("#content > .release")).toHaveCount(1);
  // Text before the first todo renders before it, as in the file.
  expect(await card.locator(".text-list").evaluate(list => Boolean(list.compareDocumentPosition(/** @type {Node} */ (document.querySelector(".todo-item"))) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);

  await card.locator(".todo-item").first().locator(".checkbox").click();
  await page.keyboard.press("Control+s");
  await expect.poll(() => page.evaluate(() => window.__savedMarkdown)).toContain("- Plain item\n  - Nested item\n```md\n#### Not a group\n- [ ] Not a todo\n```\n- [x] ~Parent~\n  - [x] ~Child~");
});
