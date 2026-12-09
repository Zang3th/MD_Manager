/* global MDM_VERSION -- inserted by the build from package.json (tools/build.js) */
// Entry point of the bundle (see README.md). The modules share window.MDManager and are imported in
// load order: SortableJS, domain, IO, UI, then this file.
import "sortablejs/Sortable.min.js";
import { history } from "@zang3th/md-libs/core";
import { audio, session, startup } from "@zang3th/md-libs/platform";
import { tooltips } from "@zang3th/md-libs/ui";
import "./domain/grammar.js";
import "./domain/timeline.js";
import "./domain/project.js";
import "./domain/status.js";
import "./domain/search.js";
import "./io/markdown.js";
import "./io/templates.js";
import "./io/files.js";
import "./ui/theme.js";
import "./ui/layout.js";
import "./ui/render.js";
import "./ui/editor.js";
import "./ui/notifications.js";
import "./ui/statistics.js";
import "./ui/archive-pointer.js";
import "./ui/tab-dialog.js";
import "./ui/clipboard.js";
import "./ui/interactions.js";
import "./ui/search.js";

window.MDManager = window.MDManager || /** @type {MDApp} */ ({});

/** @param {MDApp} app */
(function (app) {
  document.getElementById("appVersion").textContent = `v${MDM_VERSION}`;
  document.getElementById("watermarkVersion").textContent = `v${MDM_VERSION}`;
  tooltips.create({ window, element: document.getElementById("appTooltip") });

  // Completion sound, played with MD_Libs platform/audio: two upward octave sweeps.
  /** @type {import("@zang3th/md-libs/platform").audio.MDLSound} */
  const completionSound = {
    gain: .12,
    dry: .8,
    wet: .2,
    voices: [
      { start: 0, points: [{ time: 0, frequency: 65.41 }, { time: .085, frequency: 130.81 }], attack: .01, hold: .13, release: .255, gain: .9 },
      { start: .22, points: [{ time: 0, frequency: 196 }, { time: .07, frequency: 392 }], attack: .02, hold: .16, release: .305, gain: 1 }
    ]
  };
  const synth = audio.create({ window, AudioContext });
  app.sounds = { play: () => synth.play(completionSound), setMuted: synth.setMuted, isMuted: synth.isMuted };

  /** @param {string} title @param {string} message @param {string} copyMessage @param {string} errorCode */
  function startupFailure(title, message, copyMessage, errorCode) {
    app.render?.start([]);
    if (app.notifications?.fatal) app.notifications.fatal(title, message, copyMessage, errorCode);
    else {
      document.body.classList.add("startup-blocked");
      document.body.dataset.startupState = "blocked";
      document.querySelectorAll(".header,.workspace,dialog,.watermark").forEach(element => {
        if (element instanceof HTMLElement) element.inert = true;
      });
      /** @type {NodeListOf<HTMLButtonElement | HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>} */ (document.querySelectorAll("button,input,textarea,select")).forEach(control => { control.disabled = true; });
      const content = document.getElementById("content");
      if (content) content.textContent = `${title}: ${message}`;
    }
  }

  async function initialize() {
    const missingApis = app.files.missingFileSystemApis();
    if (missingApis.length) {
      document.body.classList.add("fonts-ready");
      startupFailure("Unsupported browser", "A Chromium-based browser is required, such as Chrome, Edge, Brave, or Chromium.", `A Chromium-based browser is required. Open MD_Manager in Chrome, Edge, Brave, Chromium, or another Chromium-based browser. The required File System Access API is unavailable, so local Markdown files cannot be opened, created, or saved. Missing browser functions: ${missingApis.join(", ")}.`, "MDM-002");
      return;
    }

    const missingResources = await startup.missingResources({
      document,
      styles: { token: "--bg-primary", file: "styles.css" },
      fonts: [
        { font: '400 14px "Inter"', file: "res/fonts/InterVariable.woff2" },
        { font: '400 14px "JetBrains Mono"', file: "res/fonts/JetBrainsMonoVariable.woff2" }
      ],
      images: [{ image: document.querySelector(".app-logo"), file: "res/logo/icon.svg" }]
    });
    document.body.classList.add("fonts-ready");
    if (missingResources.length) {
      startupFailure("Application resources missing", "Required application resources are missing. Restore the complete release folder and reload MD_Manager.", `Required local resources did not load. Restore the complete release folder and open MD_Manager.html directly from that folder. MD_Manager was blocked to prevent inconsistent layout or behavior. Keep the original directory structure unchanged. Missing resources: ${missingResources.join(", ")}.`, "MDM-003");
      return;
    }

    startApplication();
  }

  function startApplication() {
    /** @type {MDProject | null} */
    let project = null;
    /** @type {MDFileHandle | null} */
    let fileHandle = null;
    /** @type {MDRecentFile[]} */
    let recentFiles = [];
    /** @type {MDHistory | null} */
    let undoSystem = null;
    /** Saving and external-change handling of the open file (MD_Libs platform/session). @type {MDSession | null} */
    let fileSession = null;
    let serializedMarkdown = "";
    /** @type {MDFeatureWidth} */
    let featureWidth = app.render.featureWidths[0];
    /** @type {Required<MDViewOptions>} */
    let viewOptions = { showArchived: false, showDone: false };
    /** The tab the Workspace shows; null without tab headings or without a visible tab. @type {MDTab | null} */
    let activeTab = null;
    /** Shortest time the saving state shows, in milliseconds, so that quick write cycles do not flicker. */
    const savingMinimum = 600;
    /** Saves in flight that show the saving state. */
    let savingCount = 0;
    /** Name of a file written while the saving state shows; its notification waits for the end of the state. */
    let savedNotice = "";

    /** @type {import("@zang3th/md-libs/core").history.MDLControlStrings} */
    const controlStrings = {
      undo: label => label ? `Undo: ${label}` : "Undo",
      redo: label => label ? `Redo: ${label}` : "Redo",
      save: status => status === "conflict" ? "Conflict" : status === "unsaved" ? "Unsaved" : "Saved"
    };

    /**
     * The visible tab to show: the requested one, else one with the same title (after a reload), else the
     * first visible tab.
     * @param {MDTab | null | undefined} requested @returns {MDTab | null}
     */
    function resolvedTab(requested) {
      if (!project) return null;
      /** @type {MDTab[]} */
      const visible = app.domain.visibleTabs(project);
      return visible.find(tab => tab === requested) || visible.find(tab => tab.title === requested?.title) || visible[0] || null;
    }

    /** @param {MDViewState} [viewState] */
    function render(viewState) {
      if (!project || !fileHandle) return;
      const shownTab = activeTab;
      activeTab = resolvedTab(viewState && "tab" in viewState ? viewState.tab : activeTab);
      // The screen still shows the previous tab; its expansion and scroll positions are kept for a return.
      if (shownTab && shownTab !== activeTab && project.tabs.includes(shownTab)) app.interactions.storeTabViewState(shownTab);
      // Rendering shows derived state only; the domain decides which features each part covers.
      app.render.project(project, viewState, fileHandle.name, featureWidth, viewOptions, activeTab, {
        workspace: app.domain.workspaceFeatures(project, viewOptions.showArchived, activeTab),
        archive: app.domain.archiveTimelineFeatures(project, viewOptions.showDone, activeTab),
        statistics: app.domain.workspaceFeatures(project, true, activeTab),
        emptyBacklog: app.domain.emptyBacklog()
      });
      app.interactions.setProject(project, executeAction, activeTab);
      app.searchPalette.setProject(project);
      app.interactions.restoreViewState(viewState);
      updateUndoSystemControls();
      if (shownTab !== activeTab && shownTab) rememberOpenedFile();
    }

    function currentMarkdown() {
      if (!project) throw new Error("No project is open.");
      return app.markdown.serialize(project);
    }

    function updateUndoSystemControls() {
      app.interactions.setUndoSystemState(history.controls({
        history: undoSystem,
        unsaved: fileSession?.unsaved ?? 0,
        conflict: Boolean(fileSession?.hasConflict),
        strings: controlStrings
      }));
    }

    /** @param {MDProject} activeProject */
    function showMarkdownWarnings(activeProject) {
      activeProject.warnings.forEach(warning => {
        app.notifications.show("warning", "Markdown warning", `Line ${warning.lineNumber}: ${warning.message}`);
      });
    }

    /** @param {Error} error */
    function formatErrorBody(error) {
      const lineNumber = /** @type {Error & {lineNumber?: number}} */ (error).lineNumber || 1;
      return `Line ${lineNumber}: ${error.message}`;
    }

    /** @param {number | undefined} width */
    function normalizedFeatureWidth(width) {
      return app.render.featureWidths.find((/** @type {MDFeatureWidth} */ step) => step === width) || app.render.featureWidths[0];
    }

    /**
     * Asks the opened handle, not the remembered one: a broken remembered handle may never answer, while comparing with it rejects.
     * @param {MDFileHandle} handle @returns {Promise<MDRecentFile | undefined>}
     */
    async function rememberedFile(handle) {
      for (const entry of recentFiles) {
        if (await handle.isSameEntry(entry.handle).catch(() => false)) return entry;
      }
      return undefined;
    }

    function rememberOpenedFile() {
      if (!fileHandle || !project) return;
      const activeHandle = fileHandle;
      app.files.remember(activeHandle, project.title, featureWidth, { ...viewOptions, tab: activeTab?.title ?? "" }).then((/** @type {MDRecentFile | undefined} */ record) => {
        if (!record) return;
        recentFiles = recentFiles.filter(entry => entry.id !== record.id).concat(record).sort((left, right) => right.openedAt - left.openedAt).slice(0, app.files.recentLimit);
      }).catch((/** @type {Error} */ error) => {
        app.notifications.show("error", "Recent files", "The recent-files list could not be updated.", undefined, `Recent-files list could not be updated: ${error.message}`, "MDM-101");
      });
    }

    /** @param {MDUndoAction} action @param {{render?: boolean}} [options] @returns {boolean} */
    function executeAction(action, options = {}) {
      if (!undoSystem || !project) return false;
      const activeProject = project;
      let markdown = serializedMarkdown;
      let verified = false;
      /** @type {MDUndoAction} */
      const checkedAction = {
        ...action,
        // The first run proves that the file reads back as written; on failure the history undoes the change.
        redo() {
          const result = action.redo();
          if (!verified && result !== false) {
            markdown = app.markdown.serializeChecked(activeProject);
            verified = true;
          }
          return result;
        }
      };
      let changed = false;
      try {
        changed = undoSystem.execute(checkedAction);
      } catch (error) {
        if (!(error instanceof Error) || error.name !== "MarkdownFormatError") throw error;
        app.notifications.show("error", "Change not applied", `${action.label} was undone because the file could not store it.`, undefined, `${action.label} was undone: ${formatErrorBody(error)}`, "MDM-115");
        render(action.beforeViewState);
        return false;
      }
      if (!changed) {
        updateUndoSystemControls();
        return false;
      }
      app.interactions.invalidateStatistics();
      serializedMarkdown = markdown;
      if (options.render === false) updateUndoSystemControls();
      else render(action.afterViewState);
      return true;
    }

    /**
     * The open file as a storage adapter. It calls app.files at call time, so the file access stays replaceable.
     * @param {MDFileHandle} handle
     * @returns {import("@zang3th/md-libs/platform").storage.MDLStorageAdapter}
     */
    function fileAdapter(handle) {
      return {
        name: handle.name,
        canCheck: typeof handle.getFile === "function",
        list: async () => [handle.name],
        read: () => app.files.inspect(handle),
        stat: () => app.files.stat(handle),
        write: async (_name, markdown, expected) => {
          await app.files.save(handle, markdown, expected);
          return "";
        }
      };
    }

    /** Parses changed Markdown from disk into a new project with a new undo system. @param {string | null} markdown */
    function loadProject(markdown) {
      const reloadedProject = app.markdown.parse(markdown ?? "");
      project = reloadedProject;
      serializedMarkdown = app.markdown.serialize(reloadedProject);
      undoSystem = history.create();
    }

    /** @param {MDFileHandle} handle @param {{text: string, stamp: string}} opened */
    function startSession(handle, opened) {
      fileSession?.destroy();
      const started = session.create({
        adapter: fileAdapter(handle),
        files: { [handle.name]: { serialize: () => serializedMarkdown, load: loadProject } },
        initial: { [handle.name]: opened },
        window
      });
      started.on("change", updateUndoSystemControls);
      started.on("conflict", () => {
        app.notifications.show("warning", "File changed externally", [{ value: handle.name }, " changed on disk. Choose Reload or Overwrite."]);
      });
      started.on("blocked", () => {
        app.notifications.show("warning", "File changed externally", "Choose Reload or Overwrite before saving.");
      });
      started.on("saved", ({ files }) => {
        if (!files.length) return;
        if (savingCount > 0) savedNotice = handle.name;
        else showSaved(handle.name);
      });
      started.on("checkError", ({ error, deleted }) => {
        if (deleted) app.notifications.show("error", "File deleted", [{ value: handle.name }, " was deleted from disk. Your work remains open."], undefined, [{ value: handle.name }, " was deleted from disk. Your work remains open."], "MDM-102");
        else app.notifications.show("error", "File check", "External changes could not be checked.", undefined, `External changes could not be checked: ${/** @type {Error} */ (error).message}`, "MDM-103");
      });
      fileSession = started;
    }

    /** @param {string} name */
    function showSaved(name) {
      app.notifications.show("info", "File saved", [{ value: name }, " saved."]);
    }

    /** @param {boolean} [force] @returns {Promise<void>} */
    async function save(force = false) {
      if (!project || !fileHandle || !undoSystem || !fileSession) return;
      if (!force && fileSession.unsaved === 0) return fileSession.save(force);
      savingCount++;
      app.interactions.setSaving(true);
      try {
        await Promise.all([fileSession.save(force), new Promise(resolve => window.setTimeout(resolve, savingMinimum))]);
      } finally {
        savingCount--;
        if (savingCount === 0) {
          app.interactions.setSaving(false);
          if (savedNotice) showSaved(savedNotice);
          savedNotice = "";
        }
      }
    }

    /** @param {MDOpenedFile | null} opened @param {MDRecentFile} [remembered] */
    async function useOpenedFile(opened, remembered) {
      if (!opened) return;
      const openedProject = app.markdown.parse(opened.markdown);
      fileHandle = opened.handle;
      project = openedProject;
      activeTab = openedProject.tabs.find((/** @type {MDTab} */ tab) => tab.title === remembered?.tab) || null;
      serializedMarkdown = app.markdown.serialize(openedProject);
      undoSystem = history.create();
      startSession(opened.handle, { text: opened.markdown, stamp: opened.stamp || "" });
      featureWidth = normalizedFeatureWidth(remembered?.featureWidth);
      viewOptions = { showArchived: Boolean(remembered?.showArchived), showDone: Boolean(remembered?.showDone) };
      render();
      app.interactions.startClock();
      app.notifications.show("info", "File loaded", [{ value: fileHandle.name }, " is ready."]);
      showMarkdownWarnings(openedProject);
      rememberOpenedFile();
    }

    async function reloadExternal() {
      if (!fileSession?.hasConflict || !fileHandle) return false;
      try {
        const viewState = app.interactions.getViewState();
        const previous = /** @type {MDProject} */ (project);
        fileSession.reload();
        render(app.interactions.transferViewState(viewState, previous, /** @type {MDProject} */ (project)));
        app.notifications.show("info", "File reloaded", [{ value: fileHandle.name }, " reloaded from disk."]);
        showMarkdownWarnings(/** @type {MDProject} */ (project));
        return true;
      } catch (error) {
        if (!(error instanceof Error)) throw error;
        const formatError = error.name === "MarkdownFormatError";
        app.notifications.show("error", "File reload", formatError ? "The changed file has an invalid Markdown format." : "The changed file could not be reloaded.", undefined, formatError ? formatErrorBody(error) : `File reload failed: ${error.message}`, formatError ? "MDM-104" : "MDM-105");
        return false;
      }
    }

    async function overwriteExternal() {
      if (!fileSession?.hasConflict) return false;
      await save(true);
      return true;
    }

    app.interactions.setOpenFile(async () => {
      /** @type {MDOpenedFile | null} */
      let opened = null;
      try {
        opened = await app.files.open();
        await useOpenedFile(opened, opened ? await rememberedFile(opened.handle) : undefined);
      } catch (error) {
        if (!(error instanceof Error)) throw error;
        if (error.name === "AbortError") return;
        const formatError = error.name === "MarkdownFormatError";
        app.notifications.show("error", formatError ? "File format" : "File read", formatError ? "The selected file has an invalid Markdown format." : "The selected file could not be read.", undefined, formatError ? formatErrorBody(error) : `File could not be read: ${error.message}`, formatError ? "MDM-106" : "MDM-107");
      }
    });

    /** Ignores further recent-file clicks while one opens, so repeated clicks on a slow file report once. */
    let openingRecent = false;
    app.interactions.setOpenRecent(async (/** @type {number} */ index) => {
      const entry = recentFiles[index];
      if (!entry || openingRecent) return;
      openingRecent = true;
      try {
        const opened = await app.files.reopen(entry.handle);
        if (opened === "missing") app.notifications.show("warning", "File not found", [{ value: entry.name }, " was moved or deleted."]);
        else await useOpenedFile(opened, entry);
      } catch (error) {
        if (!(error instanceof Error)) throw error;
        const formatError = error.name === "MarkdownFormatError";
        app.notifications.show("error", formatError ? "File format" : "File open", formatError ? "The recent file has an invalid Markdown format." : "The recent file could not be opened.", undefined, formatError ? formatErrorBody(error) : `Recent file could not be opened: ${error.message}`, formatError ? "MDM-108" : "MDM-109");
      } finally {
        openingRecent = false;
      }
    });

    app.interactions.setRemoveRecent(async (/** @type {number} */ index) => {
      const entry = recentFiles[index];
      if (!entry) return;
      try {
        await app.files.forget(entry.id);
        recentFiles.splice(index, 1);
        app.render.start(recentFiles);
      } catch (error) {
        if (!(error instanceof Error)) throw error;
        app.render.start(recentFiles);
        app.notifications.show("error", "Recent files", "The file could not be removed from the recent-files list.", undefined, `File could not be removed from recent-files list: ${error.message}`, "MDM-110");
      }
    });

    app.interactions.setCreateProject(async () => {
      try {
        await useOpenedFile(await app.files.createProject());
      } catch (error) {
        if (!(error instanceof Error)) throw error;
        if (error.name === "AbortError") return;
        app.notifications.show("error", "Project creation", "The project file could not be created.", undefined, `Project could not be created: ${error.message}`, "MDM-111");
      }
    });

    app.interactions.setUndoSystemActions({
      save,
      undo() {
        if (!undoSystem) return;
        const result = undoSystem.undo();
        if (result) {
          serializedMarkdown = currentMarkdown();
          app.interactions.clearClipboard();
          render(result.viewState);
        }
      },
      redo() {
        if (!undoSystem) return;
        const result = undoSystem.redo();
        if (result) {
          serializedMarkdown = currentMarkdown();
          render(result.viewState);
        }
      },
      reloadExternal,
      overwriteExternal
    });

    app.interactions.setFeatureWidthCommitted((/** @type {number} */ width) => {
      featureWidth = normalizedFeatureWidth(width);
      rememberOpenedFile();
    });

    // A tab switch keeps the view, the backlog, and the statistics panel; expansion and scroll start fresh.
    app.interactions.setSelectTab((/** @type {MDTab | null} */ tab) => {
      if (!project) return;
      app.interactions.invalidateStatistics();
      render(app.interactions.viewStateForTab(tab));
    });

    app.interactions.setViewOptionsChanged((/** @type {keyof MDViewOptions} */ option, /** @type {MDViewState} */ viewState) => {
      viewOptions = { ...viewOptions, [option]: !viewOptions[option] };
      render(viewState);
      rememberOpenedFile();
    });

    app.files.recent().then((/** @type {MDRecentFile[]} */ entries) => {
      recentFiles = entries;
      app.render.start(entries);
      document.body.dataset.startupState = "ready";
      updateUndoSystemControls();
    }).catch((/** @type {Error} */ error) => {
      recentFiles = [];
      app.render.start(recentFiles);
      app.notifications.fatal("Recent files unavailable", "Browser storage for recent files is unavailable. Enable storage for local files and reload MD_Manager.", `MD_Manager could not start because browser storage for recent files is unavailable. Reload after enabling storage for local file pages. No project data was changed. Technical details: ${error.message}`, "MDM-112");
      updateUndoSystemControls();
    });
  }

  void initialize().catch((/** @type {unknown} */ error) => {
    document.body.classList.add("fonts-ready");
    const details = error instanceof Error ? error.stack || error.message : String(error);
    startupFailure("Startup failed", "MD_Manager could not start. Restore the complete release folder and reload the application.", `MD_Manager encountered an unexpected error while checking its startup requirements and was blocked to prevent incomplete operation. Restore the complete release folder, then reload the application. Technical details: ${details}`, "MDM-004");
  });
})(window.MDManager);
