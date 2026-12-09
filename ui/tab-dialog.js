import { modal } from "@zang3th/md-libs/ui";

window.MDManager = window.MDManager || /** @type {MDApp} */ ({});

// The dialog that creates, renames, and deletes tabs. Its callers decide what a submitted name means.
(function (app) {
  /** @param {string} id */
  const byId = id => /** @type {HTMLElement} */ (document.getElementById(id));
  const tabDialog = /** @type {HTMLDialogElement} */ (byId("tabDialog"));
  /** @type {((first: string, second: string) => string) | null} */
  let tabDialogSubmit = null;

  /**
   * Opens the tab dialog. `submit` returns a problem to show, or "" when the dialog may close.
   * @param {MDTabDialogOptions} options
   */
  function open({ title, text = "", first = null, second = null, confirm, submit }) {
    byId("tabDialogTitle").textContent = title;
    byId("tabDialogText").textContent = text;
    byId("tabDialogText").hidden = !text;
    for (const [key, field] of /** @type {Array<["First" | "Second", {label: string, value: string} | null]>} */ ([["First", first], ["Second", second]])) {
      byId(`tabDialog${key}Field`).hidden = !field;
      byId(`tabDialog${key}Label`).textContent = field?.label || "";
      /** @type {HTMLInputElement} */ (byId(`tabDialog${key}`)).value = field?.value || "";
    }
    byId("tabDialogError").hidden = true;
    byId("tabDialogConfirm").textContent = confirm;
    // Deleting is a warning; creating and renaming confirm in green.
    byId("tabDialogConfirm").classList.toggle("dirty", confirm === "Delete");
    byId("tabDialogConfirm").classList.toggle("tab-dialog-positive", confirm !== "Delete");
    tabDialogSubmit = submit;
    tabDialog.showModal();
    const input = /** @type {HTMLInputElement} */ (byId("tabDialogFirst"));
    if (first) input.select();
    else byId("tabDialogConfirm").focus();
  }

  tabDialog.addEventListener("submit", event => {
    event.preventDefault();
    const problem = tabDialogSubmit?.(/** @type {HTMLInputElement} */ (byId("tabDialogFirst")).value, /** @type {HTMLInputElement} */ (byId("tabDialogSecond")).value) || "";
    byId("tabDialogError").textContent = problem;
    byId("tabDialogError").hidden = !problem;
    if (!problem) tabDialog.close();
  });
  tabDialog.addEventListener("input", () => { byId("tabDialogError").hidden = true; });
  tabDialog.addEventListener("close", () => { tabDialogSubmit = null; });
  byId("tabDialogCancel").addEventListener("click", () => tabDialog.close());
  modal.closeOnBackdrop({ dialog: tabDialog, close: () => tabDialog.close() });

  app.tabDialog = { open, isOpen: () => tabDialog.open };
})(window.MDManager);
