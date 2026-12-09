const { test, expect, appUrl, dismissNotifications } = require("./fixtures");


test("a save shows the saving state for at least 600 ms as an icon-only control of one size whose tooltip and accessible name carry the state, a failed save stays dirty and reports the error, and a later save succeeds", async ({ page }) => {
  await page.clock.install({ time: new Date(2026, 0, 1) });
  await page.goto(appUrl);
  await page.evaluate(() => {
    const markdown = "# Project\n\n## Feature\n### Task\n- [ ] Todo";
    const handle = { name: "Project.md" };
    window.MDManager.files.open = async () => ({ handle, markdown });
    window.MDManager.files.remember = async () => {};
    let attempts = 0;
    window.MDManager.files.save = async () => {
      attempts++;
      if (attempts === 1) throw new Error("Disk unavailable");
    };
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (/** @type {string} */ value) => { window.__copiedError = value; } }
    });
  });
  await page.locator("#openFile").click();
  const save = page.locator("#saveFile");
  // Every state shows only its icon in the same 32 px square; the tooltip names the state.
  /** @param {string} name @param {string} [tooltip] */
  const expectState = async (name, tooltip = name) => {
    await expect(save).toHaveAttribute("aria-label", name);
    await expect(save).toHaveAttribute("data-tooltip", tooltip);
    await expect(save).toHaveText("");
    expect(await save.evaluate(node => { const box = node.getBoundingClientRect(); return [box.width, box.height]; })).toEqual([32, 32]);
  };
  await expectState("Saved");
  await page.locator(".card-header").click();
  await page.locator(".checkbox").click();
  await expectState("Unsaved");
  await save.click();
  await expectState("Save failed", "Disk unavailable");
  await expect(save).toHaveClass(/dirty/);
  await expect(page.locator(".notification-error .notification-title")).toHaveText("File save");
  const saveError = page.locator(".notification-error");
  await expect(saveError.locator(".notification-text")).toHaveText("The open file could not be saved.");
  await expect(saveError.locator(".notification-body")).not.toContainText("Disk unavailable");
  await saveError.getByRole("button", { name: "Copy error" }).click();
  await expect.poll(() => page.evaluate(() => window.__copiedError)).toBe("Error: Code MDM-114 File save\nDetails: File could not be saved: Disk unavailable");
  await dismissNotifications(page);
  await page.clock.pauseAt(new Date(2026, 0, 2));
  await save.click();
  await expectState("Saving");
  await expect(save).toHaveAttribute("aria-busy", "true");
  await page.clock.runFor(599);
  await expectState("Saving");
  const saved = page.locator(".notification-title").getByText("File saved", { exact: true });
  await expect(saved).toHaveCount(0);
  await page.clock.runFor(1);
  await expectState("Saved");
  await expect(save).toHaveAttribute("aria-busy", "false");
  await expect(save).not.toHaveClass(/dirty/);
  await expect(saved).toBeVisible();
});

test("read and unsupported Markdown failures produce error notifications", async ({ page }) => {
  await page.goto(appUrl);
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (/** @type {string} */ value) => { window.__copiedError = value; } }
    });
    window.MDManager.files.open = async () => { throw new Error("Device read failed"); };
  });
  await page.locator("#openFile").click();
  await expect(page.locator(".notification-error .notification-title")).toHaveText("File read");
  let error = page.locator(".notification-error");
  await expect(error.locator(".notification-text")).toHaveText("The selected file could not be read.");
  await expect(error.locator(".notification-body")).not.toContainText("Device read failed");
  await error.getByRole("button", { name: "Copy error" }).click();
  await expect.poll(() => page.evaluate(() => window.__copiedError)).toBe("Error: Code MDM-107 File read\nDetails: File could not be read: Device read failed");
  await expect(page.locator(".recent-files-empty")).toHaveText("No recent files.");

  await page.goto(appUrl);
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (/** @type {string} */ value) => { window.__copiedError = value; } }
    });
    const handle = { name: "Broken.md" };
    window.MDManager.files.open = async () => ({ handle, markdown: "# Project\ninvalid\u0000content" });
  });
  await page.locator("#openFile").click();
  await expect(page.locator(".notification-error .notification-title")).toHaveText("File format");
  error = page.locator(".notification-error");
  await expect(error.locator(".notification-text")).toHaveText("The selected file has an invalid Markdown format.");
  await expect(error.locator(".notification-body")).not.toContainText("Line 2");
  await error.getByRole("button", { name: "Copy error" }).click();
  await expect.poll(() => page.evaluate(() => window.__copiedError)).toBe("Error: Code MDM-106 File format\nDetails: Line 2: Unreadable character at column 8.");
  await expect(page.locator("#content .start-screen")).toBeVisible();
  await expect(page.locator("#content > .error")).toHaveCount(0);
});

test("recent-file failures and unresponsive recent files keep the start content and use error notifications, missing ones warn once", async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (/** @type {string} */ value) => { window.__copiedError = value; } }
    });
    const handle = {
      name: "Unavailable.md",
      requestPermission: async () => "granted",
      getFile: async () => { throw new Error("Recent file unavailable"); }
    };
    const never = () => new Promise(() => {});
    const stale = { name: "Stale.md", queryPermission: never, requestPermission: never, getFile: never, isSameEntry: never };
    const missing = {
      name: "Missing.md",
      queryPermission: () => new Promise(resolve => setTimeout(() => resolve("granted"), 1000)),
      requestPermission: async () => "granted",
      getFile: async () => { throw new DOMException("A requested file or directory could not be found.", "NotFoundError"); }
    };
    /** @type {any} */
    const database = {
      close() {},
      transaction() {
        return { objectStore: () => ({ getAll: () => {
          /** @type {any} */
          const request = { result: [
            { id: "recent", name: handle.name, projectTitle: "Recent project", openedAt: 2, handle },
            { id: "stale", name: stale.name, projectTitle: "Stale project", openedAt: 1, handle: stale },
            { id: "missing", name: missing.name, projectTitle: "Missing project", openedAt: 0, handle: missing }
          ] };
          queueMicrotask(() => request.onsuccess());
          return request;
        } }) };
      }
    };
    indexedDB.open = /** @type {any} */ (() => {
      /** @type {any} */
      const request = { result: database };
      queueMicrotask(() => request.onsuccess());
      return request;
    });
  });
  await page.goto(appUrl);
  await page.locator(".recent-file-open", { hasText: "Recent project" }).click();

  await expect(page.locator(".recent-project-name")).toHaveText(["Recent project", "Stale project", "Missing project"]);
  await expect(page.locator(".notification-error .notification-title")).toHaveText("File open");
  await expect(page.locator(".notification-error .notification-text")).toHaveText("The recent file could not be opened.");

  await dismissNotifications(page);
  await page.locator(".recent-file-open", { hasText: "Stale project" }).click();
  await page.clock.runFor(5000);
  const error = page.locator(".notification-error");
  await expect(error.locator(".notification-title")).toHaveText("File open");
  await expect(error.locator(".notification-text")).toHaveText("The recent file could not be opened.");
  await error.getByRole("button", { name: "Copy error" }).click();
  await expect.poll(() => page.evaluate(() => window.__copiedError)).toBe("Error: Code MDM-109 File open\nDetails: Recent file could not be opened: The browser did not respond when checking access to \"Stale.md\". Remove it from the recent list and open it again.");
  await expect(page.locator(".recent-project-name")).toHaveText(["Recent project", "Stale project", "Missing project"]);

  await dismissNotifications(page);
  const missingFile = page.locator(".recent-file-open", { hasText: "Missing project" });
  for (let click = 0; click < 3; click += 1) await missingFile.click();
  await page.clock.runFor(1000);
  await expect(page.locator(".notification")).toHaveCount(1);
  await expect(page.locator(".notification-warning .notification-title")).toHaveText("File not found");
  await expect(page.locator(".notification-warning .notification-text")).toHaveText("Missing.md was moved or deleted.");
  await expect(page.locator(".recent-project-name")).toHaveText(["Recent project", "Stale project", "Missing project"]);
});

test("recent-list loading failures keep the empty state and use an error notification", async ({ page }) => {
  await page.addInitScript(() => {
    indexedDB.open = () => { throw new Error("Recent database unavailable"); };
  });
  await page.goto(appUrl);

  await expect(page.locator(".recent-files-empty")).toHaveText("No recent files.");
  await expect(page.locator(".notification-error .notification-title")).toHaveText("Recent files unavailable");
  await expect(page.locator(".notification-error .notification-text")).toHaveText("Browser storage for recent files is unavailable. Enable storage for local files and reload MD_Manager.");
  await expect(page.locator("body")).toHaveAttribute("data-startup-state", "blocked");
  await expect(page.locator("#openFile")).toBeDisabled();
  await expect(page.locator("#newProject")).toBeDisabled();
});

test("feature-card zoom is restored from the matching recent file after reload", async ({ page }) => {
  await page.addInitScript(() => {
    const markdown = "# Project\n\n## Feature\n### Task\n- [ ] Todo";
    const handle = {
      name: "Project.md",
      requestPermission: async () => "granted",
      getFile: async () => ({ text: async () => markdown, lastModified: 1, size: markdown.length }),
      isSameEntry: async (/** @type {unknown} */ other) => other === handle
    };
    let record = { id: "project", name: handle.name, projectTitle: "Project", openedAt: 1, featureWidth: Number(window.name) || 540, handle };
    /** @type {any} */
    const database = {
      close() {},
      transaction() {
        /** @type {any} */
        const transaction = {};
        transaction.objectStore = () => ({
          getAll() {
            /** @type {any} */
            const request = {};
            queueMicrotask(() => { request.result = [record]; request.onsuccess(); });
            return request;
          },
          put(/** @type {any} */ next) {
            record = next;
            window.name = String(next.featureWidth);
            queueMicrotask(() => transaction.oncomplete());
          },
          delete() {}
        });
        return transaction;
      }
    };
    indexedDB.open = /** @type {any} */ (() => {
      /** @type {any} */
      const request = { result: database };
      queueMicrotask(() => request.onsuccess());
      return request;
    });
  });

  await page.goto(appUrl);
  await page.locator(".recent-file-open").click();
  await expect(page.locator("#content > .release")).toHaveCSS("width", "540px");
  await expect(page.locator("#featureZoomValue")).toHaveText("140%");
  await dismissNotifications(page);
  await page.locator("#toggleWorkspaceZoom").click();
  const slider = page.locator("#featureWidth");
  await slider.press("ArrowLeft");
  await expect(page.locator("#content > .release")).toHaveCSS("width", "460px");
  await expect.poll(() => page.evaluate(() => window.name)).toBe("460");

  await page.reload();
  await expect.poll(() => page.evaluate(() => window.name)).toBe("460");
  await page.locator(".recent-file-open").click();
  await expect(page.locator("#featureZoomValue")).toHaveText("120%");
  await expect(page.locator("#content > .release")).toHaveCSS("width", "460px");
});
