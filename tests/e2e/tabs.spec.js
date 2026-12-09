const { test, expect, appUrl } = require("./fixtures");

const source = `# Tabs Project

# Alpha

#Pinned
## Alpha Feature
### Alpha Task
- [ ] alpha todo

#Archived
## Alpha Shipped
#Date
- 2026-01-01
### Done
- [x] ~done~

#Ignored
# Hidden

## Hidden Feature
### Hidden Task
- [ ] hidden todo

# Beta

## Beta Feature
### Beta Task
- [ ] beta todo

# Empty

#Backlog
## Backlog
### Later
- [ ] later todo
`;

/** @param {import("@playwright/test").Page} page */
async function open(page) {
  await page.goto(appUrl);
  await page.evaluate(value => {
    window.MDManager.files.open = async () => ({ handle: { name: "Tabs.md" }, markdown: value });
    window.MDManager.files.remember = async () => {};
    window.MDManager.files.save = async (/** @type {unknown} */ _handle, /** @type {string} */ markdown) => { window.__savedMarkdown = markdown; };
  }, source);
  await page.getByRole("button", { name: "Open File", exact: true }).click();
}

const title = "#projectTitle";
const workspaceTitles = "#content > .release .release-title";
const archiveCount = "#projectStats tbody tr:first-child td.archive-stat";

test("digit keys switch between visible tabs, which scope the Workspace, Archive, and statistics, and undo returns to the tab of the change", async ({ page }) => {
  await open(page);
  await expect(page.locator(title)).toHaveText("Tabs Project/Alpha");
  await expect(page.locator(`${title} .project-title-tab`)).toHaveText("Alpha");
  await expect(page.locator(workspaceTitles)).toHaveText(["Alpha Feature"]);
  await expect(page.locator(archiveCount)).toHaveText("1");

  // The ignored tab gets no digit, so 2 is Beta.
  await page.keyboard.press("2");
  await expect(page.locator(title)).toHaveText("Tabs Project/Beta");
  await expect(page.locator(workspaceTitles)).toHaveText(["Beta Feature"]);
  await expect(page.locator(archiveCount)).toHaveText("0");

  await page.keyboard.press("a");
  await expect(page.locator("#archive .archive-feature")).toHaveCount(0);
  await page.keyboard.press("1");
  await expect(page.locator(title)).toHaveText("Tabs Project/Alpha");
  await expect(page.locator("#archive .archive-feature-title")).toHaveText(["Alpha Shipped"]);
  await page.keyboard.press("w");

  await page.keyboard.press("9");
  await expect(page.locator(title)).toHaveText("Tabs Project/Alpha");
  await page.keyboard.press("3");
  await expect(page.locator(title)).toHaveText("Tabs Project/Empty");
  await expect(page.locator("#content")).toHaveText("This tab has no features.");

  await page.locator("#addFeature").click();
  await page.locator("#newFeature").click();
  await page.locator("#saveFeatureEditor").click();
  await expect(page.locator(workspaceTitles)).toHaveText(["New Feature"]);
  await page.locator("#saveFile").click();
  await expect.poll(() => page.evaluate(() => window.__savedMarkdown)).toMatch(/\n# Empty\n\n## New Feature\n[\s\S]*\n#Backlog\n/);

  await page.keyboard.press("1");
  await expect(page.locator(workspaceTitles)).toHaveText(["Alpha Feature"]);
  await page.locator("#undoChange").click();
  await expect(page.locator(title)).toHaveText("Tabs Project/Empty");
  await expect(page.locator("#content")).toHaveText("This tab has no features.");
});

const entries = "#tabSwitcher .tab-entry";

test("the title opens a switcher that lists visible tabs with progress and selects by click and keyboard", async ({ page }) => {
  await open(page);
  const button = page.locator("#tabSwitcherButton");
  await button.click();
  await expect(page.locator("#tabSwitcher")).toBeVisible();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(`${entries} .tab-entry-title`)).toHaveText(["Alpha", "Beta", "Empty"]);
  await expect(page.locator(`${entries} .tab-entry-digit`)).toHaveText(["1", "2", "3"]);
  await expect(page.locator(entries).first()).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(`${entries} .tab-entry-percent`)).toHaveText(["50%", "0%", "0%"]);

  await page.keyboard.press("ArrowDown");
  await expect(page.locator(entries).nth(1)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#tabSwitcher")).toBeHidden();
  await expect(page.locator(title)).toHaveText("Tabs Project/Beta");

  await button.click();
  await page.keyboard.press("Escape");
  await expect(page.locator("#tabSwitcher")).toBeHidden();
  await page.locator("#tabSwitcherButton").click();
  await page.locator(entries).nth(2).click();
  await expect(page.locator("#tabSwitcher")).toBeHidden();
  await expect(page.locator(title)).toHaveText("Tabs Project/Empty");
});

test("the project name is renamed in place: Escape cancels, Enter and leaving the field commit, each undoable, and a name the file cannot hold is undone", async ({ page }) => {
  await open(page);
  const name = page.locator("#projectTitleName");
  const field = page.locator("#projectTitleInput");
  await name.click();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("Tabs Project");
  await expect(page.locator("#tabSwitcher")).toBeHidden();
  await field.fill("Renamed");
  await page.keyboard.press("Escape");
  await expect(field).toHaveCount(0);
  await expect(page.locator(title)).toHaveText("Tabs Project/Alpha");

  await name.click();
  await field.fill(" Renamed ");
  await page.keyboard.press("Enter");
  await expect(page.locator(title)).toHaveText("Renamed/Alpha");
  await expect(name).not.toBeFocused();
  await page.locator("#saveFile").click();
  await expect.poll(() => page.evaluate(() => window.__savedMarkdown)).toMatch(/^# Renamed\n\n# Alpha\n/);

  await name.click();
  await field.fill("Blurred");
  await field.blur();
  await expect(page.locator(title)).toHaveText("Blurred/Alpha");
  await page.locator("#undoChange").click();
  await expect(page.locator(title)).toHaveText("Renamed/Alpha");
  await page.locator("#undoChange").click();
  await expect(page.locator(title)).toHaveText("Tabs Project/Alpha");

  await name.click();
  await field.fill("Ends with #");
  await page.keyboard.press("Enter");
  await expect(page.locator(".notification-title").last()).toHaveText("Change not applied");
  await expect(page.locator(title)).toHaveText("Tabs Project/Alpha");
  await expect(page.locator("#undoChange")).toBeDisabled();
});

test("tabs are created, renamed, reordered, and deleted, each undoable", async ({ page }) => {
  await page.goto(appUrl);
  await page.evaluate(() => {
    window.MDManager.files.open = async () => ({ handle: { name: "Plain.md" }, markdown: "# Plain\n\n## A\n### Task\n- [ ] a\n\n#Backlog\n## Backlog\n### Later\n- [ ] later" });
    window.MDManager.files.remember = async () => {};
    window.MDManager.files.save = async (/** @type {unknown} */ _handle, /** @type {string} */ markdown) => { window.__savedMarkdown = markdown; };
  });
  await page.getByRole("button", { name: "Open File", exact: true }).click();
  const saved = async () => {
    await page.locator("#saveFile").click();
    return page.evaluate(() => window.__savedMarkdown);
  };
  const headings = async () => Array.from((await saved()).matchAll(/^#{1,2} .+$/gm), match => match[0]);
  await expect(page.locator(title)).toHaveText("Plain");
  await expect(page.locator("#tabSwitcherButton")).toHaveCount(0);

  // The first new tab of a file without tab headings also names the existing features.
  await page.locator("#addFeature").click();
  await page.locator("#newTab").click();
  const dialog = page.locator("#tabDialog");
  await expect(dialog.locator("#tabDialogFirstLabel")).toHaveText("Name for the existing tab");
  await expect(dialog.locator("#tabDialogSecondLabel")).toHaveText("Name for the new tab");
  await expect(dialog.locator("#tabDialogSecondField")).toBeVisible();
  await dialog.locator("#tabDialogConfirm").click();
  await expect(dialog.locator("#tabDialogError")).toHaveText("Enter a name.");
  // A click keeps the focus in the field, so typing goes there.
  await dialog.locator("#tabDialogFirst").click();
  await expect(dialog.locator("#tabDialogFirst")).toBeFocused();
  await page.keyboard.type("Now");
  await dialog.locator("#tabDialogSecond").fill("Now");
  await dialog.locator("#tabDialogConfirm").click();
  await expect(dialog.locator("#tabDialogError")).toHaveText("Use two different names.");
  await dialog.locator("#tabDialogSecond").fill("Next");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(page.locator(title)).toHaveText("Plain/Next");
  expect(await headings()).toEqual(["# Plain", "# Now", "## A", "# Next", "## Backlog"]);
  await page.locator("#undoChange").click();
  await expect(page.locator(title)).toHaveText("Plain");
  expect(await headings()).toEqual(["# Plain", "## A", "## Backlog"]);
  await page.locator("#redoChange").click();
  await expect(page.locator(title)).toHaveText("Plain/Next");

  // Rename through the entry menu; a taken name keeps the dialog open.
  const entry = (/** @type {string} */ name) => page.locator(entries, { has: page.locator(".tab-entry-title", { hasText: name }) });
  await page.locator("#tabSwitcherButton").click();
  await entry("Next").hover();
  await entry("Next").locator(".tab-entry-menu-button").click();
  await entry("Next").locator("[data-tab-action='rename']").click();
  await expect(dialog.locator("#tabDialogFirst")).toHaveValue("Next");
  await dialog.locator("#tabDialogFirst").fill("Now");
  await page.keyboard.press("Enter");
  await expect(dialog.locator("#tabDialogError")).toHaveText('A tab named "Now" already exists.');
  await dialog.locator("#tabDialogFirst").fill("Later");
  await page.keyboard.press("Enter");
  await expect(page.locator(title)).toHaveText("Plain/Later");
  await expect(page.locator("#tabSwitcher")).toBeHidden();
  await page.locator("#tabSwitcherButton").click();
  await expect(page.locator(`${entries} .tab-entry-title`)).toHaveText(["Now", "Later"]);

  // Drag reorders without selecting.
  const from = await entry("Later").boundingBox();
  const to = await entry("Now").boundingBox();
  if (!from || !to) throw new Error("missing entry geometry");
  await page.mouse.move(from.x + 60, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + 60, to.y + 4, { steps: 12 });
  await page.mouse.up();
  await expect(page.locator(`${entries} .tab-entry-title`)).toHaveText(["Later", "Now"]);
  await expect(page.locator(title)).toHaveText("Plain/Later");
  expect(await headings()).toEqual(["# Plain", "# Later", "# Now", "## A", "## Backlog"]);
  await page.locator("#undoChange").click();
  expect(await headings()).toEqual(["# Plain", "# Now", "## A", "# Later", "## Backlog"]);

  // Deleting a tab with features asks first; the last tab cannot be deleted.
  await page.locator("#tabSwitcherButton").click();
  await entry("Now").hover();
  await entry("Now").locator(".tab-entry-menu-button").click();
  await entry("Now").locator("[data-tab-action='delete']").click();
  await expect(dialog.locator("#tabDialogText")).toHaveText('"Now" and its feature will be deleted.');
  await dialog.locator("#tabDialogConfirm").click();
  await page.locator("#tabSwitcherButton").click();
  await expect(page.locator(`${entries} .tab-entry-title`)).toHaveText(["Later"]);
  await entry("Later").hover();
  await entry("Later").locator(".tab-entry-menu-button").click();
  await expect(entry("Later").locator("[data-tab-action='delete']")).toBeDisabled();
  await page.keyboard.press("Escape");
  expect(await headings()).toEqual(["# Plain", "# Later", "## Backlog"]);
  await page.locator("#undoChange").click();
  expect(await headings()).toEqual(["# Plain", "# Now", "## A", "# Later", "## Backlog"]);

  // An empty tab goes without asking, and the next tab becomes active when it was the active one.
  await page.locator("#tabSwitcherButton").click();
  await entry("Later").hover();
  await entry("Later").locator(".tab-entry-menu-button").click();
  await entry("Later").locator("[data-tab-action='delete']").click();
  await expect(dialog).toBeHidden();
  await expect(page.locator(title)).toHaveText("Plain/Now");
});

test("work crosses tabs: expansion is kept per tab, copies paste into other and empty tabs, features move to a tab, and search names the tab", async ({ page }) => {
  await open(page);
  const releases = page.locator("#content > .release");
  await releases.first().locator(".card-header").click();
  await page.keyboard.press("2");
  await page.keyboard.press("1");
  await expect(releases.first().locator(".card")).toHaveAttribute("aria-expanded", "true");

  // A copy from another tab marks the title and its switcher entry until it is pasted.
  await releases.first().locator(".release-header").click({ button: "right" });
  await page.keyboard.press("2");
  const marker = page.locator("#tabSwitcherButton .tab-clipboard-marker");
  await expect(marker).toBeVisible();
  await page.locator("#tabSwitcherButton").click();
  await expect(page.locator(`${entries} .tab-clipboard-marker`)).toHaveCount(3);
  await expect(page.locator(`${entries}:visible .tab-clipboard-marker:visible`)).toHaveCount(1);
  await expect(page.locator(entries).first().locator(".tab-clipboard-marker")).toBeVisible();
  await page.keyboard.press("Escape");
  const beta = await releases.first().boundingBox();
  if (!beta) throw new Error("missing feature geometry");
  await page.mouse.click(beta.x + beta.width * .75, beta.y + beta.height - 4, { button: "right" });
  await expect(page.locator(workspaceTitles)).toHaveText(["Beta Feature", "Alpha Feature"]);
  await expect(marker).toBeHidden();

  await releases.first().locator(".release-header").click({ button: "right" });
  await page.keyboard.press("3");
  const content = await page.locator("#content").boundingBox();
  if (!content) throw new Error("missing content geometry");
  await page.mouse.click(content.x + 200, content.y + 200, { button: "right" });
  await expect(page.locator(workspaceTitles)).toHaveText(["Beta Feature"]);

  // Move to tab keeps the view in the current tab.
  await releases.first().locator(".release-heading").hover();
  await releases.first().locator(".feature-menu-button").click();
  await releases.first().locator("[data-feature-action='move-menu']").click();
  await expect(releases.first().locator("[data-move-tab]")).toHaveText(["Alpha", "Beta"]);
  await releases.first().locator("[data-move-tab]", { hasText: "Alpha" }).click();
  await expect(page.locator(title)).toHaveText("Tabs Project/Empty");
  await expect(page.locator("#content")).toHaveText("This tab has no features.");
  await expect(page.locator(".notification-body").last()).toHaveText("Beta Feature moved to Alpha.");
  await page.locator("#saveFile").click();
  await expect.poll(() => page.evaluate(() => window.__savedMarkdown)).toMatch(/# Alpha\n[\s\S]*## Alpha Shipped[\s\S]*## Beta Feature\n[\s\S]*#Ignored\n# Hidden/);
  await page.locator("#undoChange").click();
  await expect(page.locator(workspaceTitles)).toHaveText(["Beta Feature"]);

  await page.keyboard.press("f");
  await page.locator("#searchInput").fill("alpha todo");
  await expect.poll(async () => (await page.locator(".search-result .search-tab-pill").allTextContents()).sort()).toEqual(["Alpha", "Beta"]);
});
