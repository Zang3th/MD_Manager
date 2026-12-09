import Sortable from "sortablejs/Sortable.min.js";
import { keymap, popover as floating, sortable } from "@zang3th/md-libs/ui";

window.MDManager = window.MDManager || /** @type {MDApp} */ ({});

(function (app) {
  /** @param {string} id */
  const byId = id => /** @type {HTMLElement} */ (document.getElementById(id));
  /** @param {string} selector */
  const container = selector => /** @type {HTMLElement} */ (document.querySelector(selector));
  // Header menus close on a click outside their container; Escape stays in the keymap below, so the
  // statistics guard applies to it.
  const viewMenu = floating.create({ window, element: byId("viewOptions"), button: byId("toggleViewMenu"), inside: [container(".view-menu")], escape: false });
  const saveMenu = floating.create({ window, element: byId("externalActions"), button: byId("saveFile"), inside: [container(".save-menu")], escape: false });
  const helpMenu = floating.create({ window, element: byId("helpPopover"), button: byId("toggleHelp"), inside: [container(".help-menu")], escape: false });
  const addMenu = floating.create({ window, element: byId("addOptions"), button: byId("addFeature"), inside: [container(".add-menu")], escape: false });
  const tabSwitcher = byId("tabSwitcher");
  // The title button is rendered anew with every render, so its aria-expanded is kept here, not by the popover.
  const tabMenu = floating.create({ window, element: tabSwitcher, inside: [container(".title-menu")], escape: false, onClose() {
    document.getElementById("tabSwitcherButton")?.setAttribute("aria-expanded", "false");
    tabSortable?.destroy();
    tabSortable = null;
  } });
  /** @type {{destroy(): void} | null} */
  let tabSortable = null;
  /** View state of each tab when it was left, while the file is open. @type {WeakMap<MDTab, MDViewState>} */
  const tabViewStates = new WeakMap();
  /** A drag in the switcher ends with a click on its entry, which must not select that tab. */
  let tabDragged = false;
  /** @type {MDProject | null} */
  let project = null;
  /** @type {((action: MDUndoAction, options?: {render?: boolean}) => boolean) | null} */
  let changed = null;
  /** @type {Array<{destroy(): void}>} */
  let sortables = [];
  /** @type {((index: number) => void) | null} */
  let openRecent = null;
  /** @type {((index: number) => void) | null} */
  let removeRecent = null;
  /** @type {(() => Promise<void>) | null} */
  let openFile = null;
  /** @type {(() => Promise<void>) | null} */
  let createProject = null;
  /** @type {(() => Promise<void>) | null} */
  let save = null;
  /** Last undo, redo and save state; the save control shows it again when the saving state ends. @type {import("@zang3th/md-libs/core").history.MDLControlState | null} */
  let controlState = null;
  let saving = false;
  /** @type {((width: number) => void) | null} */
  let featureWidthCommitted = null;
  /** The tab the Workspace shows; null for a file without tab headings or without a visible tab. @type {MDTab | null} */
  let activeTab = null;
  /** @type {((tab: MDTab | null) => void) | null} */
  let selectTab = null;
  /** @type {((option: keyof MDViewOptions, viewState: MDViewState) => void) | null} */
  let viewOptionsChanged = null;
  /** @type {(() => void) | null} */
  let undo = null;
  /** @type {(() => void) | null} */
  let redo = null;
  /** @type {(() => Promise<boolean>) | null} */
  let reloadExternal = null;
  /** @type {(() => Promise<boolean>) | null} */
  let overwriteExternal = null;
  let resolvingExternal = false;
  /** @type {number | null} */
  let clockInterval = null;
  /** @type {HTMLElement | null} */
  let hoveredElement = null;
  /** @type {{x: number, y: number} | null} */
  let lastPointer = null;
  /** @type {number | null} */
  let featureHoldTimer = null;
  /** @type {HTMLElement | null} */
  let heldFeatureHeader = null;
  /** @type {MDViewState | null} */
  let dragViewState = null;
  /** @type {HTMLElement | null} */
  let todoDropPreview = null;
  let workspaceZoomPinned = false;
  /** @type {{release: HTMLElement, fraction: number, screenX: number, startedAt: number} | null} */
  let workspaceZoomAnchor = null;
  /** @type {number | null} */
  let workspaceZoomAnchorFrame = null;
  /** @type {HTMLElement | null} */
  let archivePopoverAnchor = null;
  /** @type {number | null} */
  let archivePopoverFrame = null;
  const archivePointer = app.archivePointer.create({ schedulePosition: () => scheduleArchivePopoverPosition() });
  const clipboard = app.clipboard.create({
    project: () => project,
    activeTab: () => activeTab,
    canAddFeatures,
    perform,
    captureViewState,
    renderedViewState,
    copyViewState,
    featureTaskChange,
    animate,
    pasted() { hoveredElement = null; }
  });
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const statistics = app.statistics.create({
    prepare() {
      if (!project || document.body.classList.contains("start-view") || app.render.viewControls().view === "archive" || document.querySelector("dialog[open]")) return null;
      closeHelp();
      closeViewMenu();
      closeSaveMenu();
      closeWorkspaceZoom();
      hoveredElement = null;
      return { project, features: app.domain.workspaceFeatures(project, true, activeTab) };
    }
  });

  /** @param {MDViewState} viewState @returns {MDViewState} */
  function copyViewState(viewState) {
    return {
      ...viewState,
      expandedTasks: new Set(viewState.expandedTasks),
      openNotes: new Map([...viewState.openNotes].map(([feature, types]) => [feature, new Set(types)])),
      featureScrolls: new Map(viewState.featureScrolls)
    };
  }

  /**
   * The view state of a project carried over to a reread of the same file: objects are matched by position.
   * @param {MDViewState} viewState @param {MDProject} from @param {MDProject} to @returns {MDViewState}
   */
  function transferViewState(viewState, from, to) {
    /** @param {MDFeature} feature */
    const featureIn = feature => to.features[from.features.indexOf(feature)] || null;
    /** @type {Set<MDTask>} */
    const expandedTasks = new Set();
    from.features.forEach((feature, featureIndex) => feature.tasks.forEach((task, taskIndex) => {
      const target = to.features[featureIndex]?.tasks[taskIndex];
      if (target && viewState.expandedTasks.has(task)) expandedTasks.add(target);
    }));
    /** @type {Map<MDFeature, Set<string>>} */
    const openNotes = new Map();
    viewState.openNotes.forEach((types, feature) => { const target = featureIn(feature); if (target) openNotes.set(target, new Set(types)); });
    /** @type {Map<MDFeature, MDScroll>} */
    const featureScrolls = new Map();
    viewState.featureScrolls.forEach((scroll, feature) => { const target = featureIn(feature); if (target) featureScrolls.set(target, scroll); });
    return { ...viewState, expandedTasks, openNotes, featureScrolls, archiveOpenFeature: viewState.archiveOpenFeature && featureIn(viewState.archiveOpenFeature) };
  }

  const viewSelectors = app.render.viewSelectors;

  /** Clock and feature metadata are shown for the session; the buttons show this state and are not read back. */
  const shown = { clock: true, metadata: true };

  /** @param {Element} element */
  function isArchivedCard(element) {
    return Boolean(element.closest(".release.archived"));
  }

  /** @param {string} label @param {() => boolean | void} redo @param {() => void} undo @param {MDViewState} beforeViewState @param {MDViewState} afterViewState @param {{render?: boolean}} [options] @param {number} [size] */
  function perform(label, redo, undo, beforeViewState, afterViewState, options, size) {
    return changed?.({ label, redo, undo, beforeViewState, afterViewState, size }, options) || false;
  }

  /**
   * The backlog placeholder has no feature yet: its first task change creates the backlog, and undo removes it again.
   * @param {MDProject} target @param {Element} featureElement @param {(feature: MDFeature) => boolean} redo @param {(feature: MDFeature) => void} undo
   */
  function featureTaskChange(target, featureElement, redo, undo) {
    const placeholder = !featureElement.hasAttribute("data-feature");
    let feature = target.features[Number(featureElement.getAttribute("data-feature"))];
    return {
      redo() {
        if (placeholder) feature = app.domain.createBacklog(target);
        return redo(feature);
      },
      undo() {
        undo(feature);
        if (placeholder) app.domain.deleteFeature(target, feature);
      }
    };
  }

  /** @param {MDTask} task */
  function taskComplete(task) {
    return app.status.progress(app.markdown.taskContent(task).todos).complete;
  }

  /** @param {MDFeature} feature */
  function featureComplete(feature) {
    return app.domain.featureComplete(feature);
  }

  /** @param {number} seconds */
  function clockValue(seconds) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor(seconds % 3600 / 60);
    const remainingSeconds = seconds % 60;
    return [hours, minutes, remainingSeconds].map(value => String(value).padStart(2, "0")).join(":");
  }

  function updateClock() {
    const now = new Date();
    const current = clockValue(now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds());
    const currentTime = document.getElementById("clockCurrent");
    document.getElementById("clockHours").textContent = current.slice(0, 2);
    document.getElementById("clockMinutes").textContent = current.slice(3, 5);
    document.getElementById("clockSeconds").textContent = current.slice(6, 8);
    currentTime.setAttribute("datetime", current);
  }

  function startClock() {
    if (clockInterval !== null) window.clearInterval(clockInterval);
    document.getElementById("appClock").hidden = !shown.clock;
    updateClock();
    clockInterval = window.setInterval(updateClock, 1000);
  }

  /** @param {unknown} error */
  function showSaveFailure(error) {
    const missing = typeof error === "object" && error !== null && /** @type {{name?: unknown}} */ (error).name === "NotFoundError";
    const detail = error instanceof Error ? error.message : "Unknown error occurred.";
    const message = missing ? "The open file no longer exists on disk. Your work remains open." : "The open file could not be saved.";
    app.render.saveError(missing ? message : detail);
    app.notifications.show("error", missing ? "File deleted" : "File save", message, undefined, missing ? message : `File could not be saved: ${detail}`, missing ? "MDM-113" : "MDM-114");
  }

  function showSaveState() {
    if (!controlState) return;
    const saveButton = document.getElementById("saveFile");
    const label = saving ? "Saving" : controlState.save.label;
    const icon = saving ? "#icon-spinner" : { conflict: "#icon-close", unsaved: "#icon-progress", saved: "#icon-check" }[controlState.save.status];
    saveButton.querySelector("use").setAttribute("href", icon);
    saveButton.setAttribute("aria-label", label);
    saveButton.setAttribute("aria-busy", String(saving));
    saveButton.dataset.tooltip = label;
    saveButton.classList.toggle("saving", saving);
    saveButton.classList.toggle("dirty", controlState.save.count > 0);
    saveButton.classList.toggle("conflict", controlState.save.status === "conflict");
    saveButton.classList.remove("save-error");
  }

  async function saveFile() {
    try {
      await save?.();
    } catch (error) {
      showSaveFailure(error);
    }
  }

  /** @param {"reload" | "overwrite"} selection */
  async function resolveExternalFile(selection) {
    if (resolvingExternal) return;
    resolvingExternal = true;
    const reloadButton = /** @type {HTMLButtonElement} */ (document.getElementById("reloadExternal"));
    const overwriteButton = /** @type {HTMLButtonElement} */ (document.getElementById("overwriteExternal"));
    reloadButton.disabled = true;
    overwriteButton.disabled = true;
    reloadButton.setAttribute("aria-pressed", String(selection === "reload"));
    overwriteButton.setAttribute("aria-pressed", String(selection === "overwrite"));
    try {
      if (selection === "reload") await reloadExternal?.();
      else await overwriteExternal?.();
    } catch (error) {
      showSaveFailure(error);
    } finally {
      resolvingExternal = false;
      reloadButton.disabled = false;
      overwriteButton.disabled = false;
      reloadButton.setAttribute("aria-pressed", "false");
      overwriteButton.setAttribute("aria-pressed", "false");
    }
  }

  /** @param {HTMLElement} element @param {Keyframe[]} keyframes @param {KeyframeAnimationOptions} options */
  function animate(element, keyframes, options) {
    if (reducedMotion.matches) return Promise.resolve();
    return element.animate(keyframes, options).finished.catch(() => {});
  }

  /** @param {HTMLElement} element */
  function animateRemoval(element) {
    return animate(element, [
      { opacity: 1, transform: "scale(1)" },
      { opacity: 0, transform: "scale(.98)" }
    ], { duration: 120, easing: "cubic-bezier(.4,0,1,1)", fill: "forwards" });
  }

  /** @param {Element} target @returns {HTMLElement | null} */
  function hoveredCopyTarget(target) {
    const taskHeader = target.closest(".card-header");
    if (taskHeader) return requiredClosest(taskHeader, ".card");
    const featureHeader = target.closest("#content > .release > .release-header");
    return featureHeader ? requiredClosest(featureHeader, ".release") : null;
  }

  /** @param {number} featureIndex @param {number} taskIndex @param {number} lineIndex */
  function animateTodoToggle(featureIndex, taskIndex, lineIndex) {
    const checkbox = document.querySelector(`.release[data-feature="${featureIndex}"] .card[data-task="${taskIndex}"] .todo-item[data-line="${lineIndex}"] .checkbox`);
    if (!checkbox) return;
    animate(/** @type {HTMLElement} */ (checkbox), [
      { transform: "scale(.82)" },
      { transform: "scale(1.08)", offset: .65 },
      { transform: "scale(1)" }
    ], { duration: 180, easing: "cubic-bezier(.2,.8,.2,1)" });
  }

  function closeViewMenu() {
    viewMenu.close();
  }

  /** @param {HTMLElement | null} [except] */
  function closeFeatureMenus(except = null) {
    document.querySelectorAll(".feature-menu,.stats-menu").forEach(menu => {
      if (menu === except) return;
      const options = /** @type {HTMLElement} */ (menu.querySelector(".feature-options"));
      options.hidden = true;
      options.classList.remove("is-moving");
      menu.querySelector(".feature-menu-button,.stats-menu-button")?.setAttribute("aria-expanded", "false");
    });
  }

  function closeSaveMenu() {
    saveMenu.close();
  }

  function closeHelp() {
    helpMenu.close();
  }

  /** @param {boolean} open */
  function setWorkspaceZoomOpen(open) {
    document.getElementById("workspaceZoomSlider").hidden = !open;
    document.getElementById("toggleWorkspaceZoom").setAttribute("aria-expanded", String(open));
  }

  function closeWorkspaceZoom() {
    workspaceZoomPinned = false;
    setWorkspaceZoomOpen(false);
  }

  function stopWorkspaceZoomAnchor() {
    if (workspaceZoomAnchorFrame !== null) cancelAnimationFrame(workspaceZoomAnchorFrame);
    workspaceZoomAnchorFrame = null;
    workspaceZoomAnchor = null;
  }

  /** @returns {boolean} */
  function alignWorkspaceZoomAnchor() {
    if (!workspaceZoomAnchor || !workspaceZoomAnchor.release.isConnected) return false;
    const content = document.getElementById("content");
    if (content.hidden) return false;
    const bounds = workspaceZoomAnchor.release.getBoundingClientRect();
    content.scrollLeft += bounds.left + workspaceZoomAnchor.fraction * bounds.width - workspaceZoomAnchor.screenX;
    return true;
  }

  /** @param {number} timestamp */
  function maintainWorkspaceZoomAnchor(timestamp) {
    workspaceZoomAnchorFrame = null;
    if (!workspaceZoomAnchor || !alignWorkspaceZoomAnchor()) {
      stopWorkspaceZoomAnchor();
      return;
    }
    if (timestamp - workspaceZoomAnchor.startedAt >= 500) {
      stopWorkspaceZoomAnchor();
      app.layout.layout();
      return;
    }
    workspaceZoomAnchorFrame = requestAnimationFrame(maintainWorkspaceZoomAnchor);
  }

  function startWorkspaceZoomAnchor() {
    stopWorkspaceZoomAnchor();
    const content = document.getElementById("content");
    const contentBounds = content.getBoundingClientRect();
    const backlog = document.getElementById("backlog");
    const visibleRight = backlog.hidden ? contentBounds.right : Math.min(contentBounds.right, backlog.getBoundingClientRect().left);
    const viewportCenter = (contentBounds.left + visibleRight) / 2;
    const releases = /** @type {HTMLElement[]} */ ([...content.querySelectorAll(":scope > .release")]);
    // Only card widths change, so a card keeps whatever fraction of itself sits under the viewport
    // centre. Holding that fraction keeps the exact spot the user is looking at in place; holding a
    // card centre instead only lands for an exactly centred card and misses every other position by
    // up to half the width change. The centre falling into a gap clamps onto the nearer card edge,
    // which holds the whole gap because gaps keep their width.
    const anchor = releases.reduce((nearest, release) => {
      const bounds = release.getBoundingClientRect();
      const held = Math.min(Math.max(viewportCenter, bounds.left), bounds.right);
      const distance = Math.abs(held - viewportCenter);
      if (nearest && nearest.distance <= distance) return nearest;
      return { release, distance, screenX: held, fraction: bounds.width ? (held - bounds.left) / bounds.width : 0 };
    }, /** @type {{release: HTMLElement, distance: number, screenX: number, fraction: number} | null} */ (null));
    if (!anchor) return;
    workspaceZoomAnchor = { release: anchor.release, fraction: anchor.fraction, screenX: anchor.screenX, startedAt: performance.now() };
    workspaceZoomAnchorFrame = requestAnimationFrame(maintainWorkspaceZoomAnchor);
  }

  /** @param {HTMLElement} selectedTab */
  function selectHelpTab(selectedTab) {
    document.querySelectorAll("#helpPopover [role='tab']").forEach(tab => {
      const selected = tab === selectedTab;
      tab.setAttribute("aria-selected", String(selected));
      tab.setAttribute("tabindex", selected ? "0" : "-1");
      const panelId = tab.getAttribute("aria-controls");
      if (panelId) document.getElementById(panelId).hidden = !selected;
    });
  }

  /** @param {"workspace" | "archive"} view */
  function setView(view) {
    if (!project) return;
    archivePointer.hide();
    const archiveActive = view === "archive";
    app.render.showViewControls({ view });
    document.getElementById("addFeature").hidden = archiveActive;
    if (archiveActive) closeWorkspaceZoom();
    else closeArchiveFeaturePopover();
    closeViewMenu();
    connectSortable();
    app.layout.layout();
  }

  function positionArchivePopover() {
    archivePopoverFrame = null;
    archivePointer.positionLabel();
    const archiveContent = /** @type {HTMLElement | null} */ (document.querySelector("#archive > .archive-content"));
    if (archiveContent?.querySelector(".archive-date-timeline")) {
      const maximum = Math.max(0, archiveContent.scrollWidth - archiveContent.offsetWidth);
      archiveContent.classList.toggle("archive-can-scroll-right", archiveContent.scrollLeft < maximum - 1);
    }
    const popover = /** @type {HTMLElement | null} */ (document.getElementById("archiveFeaturePopover"));
    if (!popover || popover.hidden || !archivePopoverAnchor?.isConnected) return;
    const headerBottom = document.querySelector(".header")?.getBoundingClientRect().bottom || 0;
    const axisBottom = document.querySelector("#archive .archive-date-axis")?.getBoundingClientRect().bottom || 0;
    const anchorBounds = archivePopoverAnchor.getBoundingClientRect();
    const viewport = archiveContent?.getBoundingClientRect();
    const visibleTop = Math.max(headerBottom, axisBottom, viewport?.top || 0);
    const visibleBottom = Math.min(window.innerHeight, (viewport?.top || 0) + (archiveContent?.clientHeight || window.innerHeight));
    if (anchorBounds.bottom <= visibleTop || anchorBounds.top >= visibleBottom) {
      closeArchiveFeaturePopover();
      return;
    }
    const popoverBounds = popover.getBoundingClientRect();
    const popoverContent = popover.querySelector(".archive-feature-popover-content");
    const naturalHeight = popoverBounds.height + (popoverContent ? popoverContent.scrollHeight - popoverContent.clientHeight : 0);
    const margin = 12;
    // A lane near the bottom has little room below it, so the popover moves up as far as its
    // complete content needs instead of shrinking into a scroll area.
    const fittedHeight = Math.min(naturalHeight, visibleBottom - visibleTop - margin);
    const { left, top } = floating.place(anchorBounds, { width: popoverBounds.width, height: fittedHeight },
      { left: 0, right: window.innerWidth, top: visibleTop, bottom: visibleBottom },
      { side: "right", gap: 10, flip: true, margin: { left: margin, right: margin, bottom: margin } });
    const maximumHeight = Math.max(0, visibleBottom - top - margin);
    popover.style.setProperty("--archive-popover-left", `${Math.round(left)}px`);
    popover.style.setProperty("--archive-popover-top", `${top}px`);
    popover.style.setProperty("--archive-popover-max-height", `${maximumHeight}px`);
  }

  function scheduleArchivePopoverPosition() {
    if (archivePopoverFrame !== null) return;
    archivePopoverFrame = requestAnimationFrame(positionArchivePopover);
  }

  /** @param {boolean} [restoreFocus] */
  function closeArchiveFeaturePopover(restoreFocus = false) {
    const popover = /** @type {HTMLElement | null} */ (document.getElementById("archiveFeaturePopover"));
    if (popover) {
      popover.hidden = true;
      popover.removeAttribute("data-feature");
    }
    archivePopoverAnchor?.setAttribute("aria-expanded", "false");
    archivePopoverAnchor?.classList.remove("is-popover-anchor");
    if (restoreFocus && archivePopoverAnchor?.isConnected) archivePopoverAnchor.focus({ preventScroll: true });
    archivePopoverAnchor = null;
  }

  /** @param {HTMLElement} anchor @param {boolean} [focus] */
  function openArchiveFeaturePopover(anchor, focus = true) {
    if (!project) return;
    const featureIndex = Number(anchor.closest(".archive-feature")?.getAttribute("data-feature"));
    if (!Number.isFinite(featureIndex)) return;
    const current = document.getElementById("archiveFeaturePopover");
    if (!current?.hasAttribute("hidden") && current?.getAttribute("data-feature") === String(featureIndex) && archivePopoverAnchor === anchor) {
      closeArchiveFeaturePopover(true);
      return;
    }
    closeArchiveFeaturePopover();
    const popover = app.render.archiveFeaturePopover(project, featureIndex, app.domain.canArchiveFeature(project.features[featureIndex]));
    if (!popover) return;
    archivePopoverAnchor = anchor;
    anchor.setAttribute("aria-expanded", "true");
    anchor.classList.add("is-popover-anchor");
    positionArchivePopover();
    app.layout.fitTitles([popover.querySelector(".archive-popover-title")]);
    if (focus) popover.focus({ preventScroll: true });
  }

  /** Expanded cards, open notes, and feature scroll positions as rendered now, within `scope`. @param {ParentNode} [scope] */
  function renderedViewState(scope = document) {
    /** @type {Set<MDTask>} */
    const expandedTasks = new Set();
    /** @type {Map<MDFeature, Set<string>>} */
    const openNotes = new Map();
    /** @type {Map<MDFeature, MDScroll>} */
    const featureScrolls = new Map();
    const rendered = project;
    if (!rendered) return { expandedTasks, openNotes, featureScrolls };
    scope.querySelectorAll(viewSelectors.cards).forEach(card => {
      const task = app.render.cardTask(rendered, card);
      if (task && card.getAttribute("aria-expanded") === "true") expandedTasks.add(task);
    });
    scope.querySelectorAll(viewSelectors.notes).forEach(note => {
      const feature = app.render.elementFeature(rendered, note);
      if (!feature || note.getAttribute("aria-expanded") !== "true") return;
      openNotes.set(feature, (openNotes.get(feature) || new Set()).add(note.getAttribute("data-note") || ""));
    });
    scope.querySelectorAll(`${viewSelectors.releases} > .release-content`).forEach(featureContent => {
      const feature = app.render.elementFeature(rendered, featureContent);
      if (feature) featureScrolls.set(feature, { left: featureContent.scrollLeft, top: featureContent.scrollTop });
    });
    return { expandedTasks, openNotes, featureScrolls };
  }

  /** @returns {MDViewState} */
  function captureViewState() {
    const content = document.getElementById("content");
    const archive = document.getElementById("archive");
    const archiveContent = archive.querySelector(".archive-content");
    const archivePopover = /** @type {HTMLElement | null} */ (archive.querySelector(".archive-feature-popover:not([hidden])"));
    const archiveOpenFeature = archivePopover && project ? project.features[Number(archivePopover.dataset.feature)] || null : null;
    const backlog = document.getElementById("backlog");
    const backlogContent = backlog.querySelector(".backlog-content");
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const feature = active?.closest(".release");
    const task = active?.closest(".card");
    const todo = active?.closest(".todo-item");
    const controlClass = active?.matches(".checkbox") ? ".checkbox" : active?.matches(".edit-btn") ? ".edit-btn" : active?.matches(".delete-btn") ? ".delete-btn" : active?.matches(".add-task-btn") ? ".add-task-btn" : "";
    const focusSelector = feature ? `.release[data-feature="${feature.dataset.feature}"]${task ? ` .card[data-task="${task.dataset.task}"]` : ""}${todo ? ` .todo-item[data-line="${todo.dataset.line}"]` : ""}${controlClass}` : undefined;
    return {
      ...renderedViewState(),
      ...app.render.viewControls(),
      archiveOpenFeature,
      contentScrollLeft: content.scrollLeft,
      contentScrollTop: content.scrollTop,
      archiveScrollLeft: archiveContent?.scrollLeft || 0,
      archiveScrollTop: archiveContent?.scrollTop || 0,
      backlogScrollLeft: backlogContent?.scrollLeft || 0,
      backlogScrollTop: backlogContent?.scrollTop || 0,
      focusSelector,
      tab: activeTab
    };
  }

  /** @param {MDViewState} viewState */
  function restoreScrollState(viewState) {
    const content = document.getElementById("content");
    const archiveContent = document.querySelector("#archive > .archive-content");
    const backlog = document.getElementById("backlog");
    const backlogContent = backlog.querySelector(".backlog-content");
    content.scrollLeft = viewState.contentScrollLeft;
    content.scrollTop = viewState.contentScrollTop;
    document.querySelectorAll(`${viewSelectors.releases} > .release-content`).forEach(featureContent => {
      const feature = project ? app.render.elementFeature(project, featureContent) : null;
      const scroll = feature ? viewState.featureScrolls.get(feature) : undefined;
      featureContent.scrollLeft = scroll?.left || 0;
      featureContent.scrollTop = scroll?.top || 0;
    });
    if (archiveContent) {
      archiveContent.scrollLeft = viewState.archiveScrollLeft || 0;
      archiveContent.scrollTop = viewState.archiveScrollTop || 0;
    }
    if (backlogContent) {
      backlogContent.scrollLeft = viewState.backlogScrollLeft;
      backlogContent.scrollTop = viewState.backlogScrollTop;
    }
  }

  /** @param {MDViewState | undefined} viewState */
  function restoreInteractionState(viewState) {
    if (!viewState) return;
    requestAnimationFrame(() => {
      restoreScrollState(viewState);
      const openFeatureIndex = viewState.archiveOpenFeature && project ? project.features.indexOf(viewState.archiveOpenFeature) : -1;
      if (openFeatureIndex < 0) {
        // The render replaced the node the popover was anchored to. Clearing it here keeps the
        // module from holding a detached element until the next time the popover is used.
        closeArchiveFeaturePopover();
      } else {
        const anchor = document.querySelector(`#archive .archive-feature[data-feature="${openFeatureIndex}"] .archive-feature-toggle`);
        if (anchor instanceof HTMLElement) openArchiveFeaturePopover(anchor, false);
      }
      if (viewState.focusSelector) {
        const target = document.querySelector(viewState.focusSelector);
        if (target instanceof HTMLElement) target.focus({ preventScroll: true });
      }
    });
  }

  function toggleBacklog() {
    const controls = app.render.viewControls();
    if (controls.view === "archive" || /** @type {HTMLButtonElement} */ (document.getElementById("toggleBacklog")).disabled) return;
    closeViewMenu();
    const open = !controls.backlogOpen;
    app.render.showViewControls({ backlogOpen: open });
    const backlog = document.getElementById("backlog");
    if (open) app.layout.fitTitles(backlog.querySelectorAll(".backlog-title, .card-title"));
    app.layout.contentOverflowChanged();
  }

  function toggleStats() {
    const controls = app.render.viewControls();
    if (project && controls.view !== "archive") app.render.showViewControls({ statsOpen: !controls.statsOpen });
  }

  /** @param {Element} release */
  function centerFeature(release) {
    const behavior = reducedMotion.matches ? "auto" : "smooth";
    const content = document.getElementById("content");
    const clock = document.getElementById("appClock");
    const bounds = release.getBoundingClientRect();
    const clockBounds = clock.getBoundingClientRect();
    const center = bounds.left + bounds.width / 2;
    const clockCenter = clock.hidden ? window.innerWidth / 2 : clockBounds.left + clockBounds.width / 2;
    const maximum = Math.max(0, content.scrollWidth - content.offsetWidth);
    const target = Math.max(0, Math.min(maximum, content.scrollLeft + center - clockCenter));
    content.scrollTo({ left: target, behavior });
  }

  function jumpToPinnedFeature() {
    const pinned = document.querySelector("#content > .release.pinned");
    if (!pinned) return;
    pinned.querySelectorAll(".card:not(.bodyless-task)").forEach(task => {
      task.setAttribute("aria-expanded", "true");
      task.querySelector(".card-body").hidden = false;
    });
    pinned.querySelectorAll(".feature-note").forEach(note => {
      note.classList.remove("collapsed");
      note.setAttribute("aria-expanded", "true");
    });
    app.layout.contentOverflowChanged();
    centerFeature(pinned);
  }

  function resetSortables() {
    setTodoDropPreview(null);
    sortables.forEach(sortable => sortable.destroy());
    sortables = [];
  }

  /** @param {HTMLElement | null} task */
  function setTodoDropPreview(task) {
    if (todoDropPreview === task) return;
    todoDropPreview?.classList.remove("todo-drop-preview");
    todoDropPreview = task?.classList.contains("bodyless-task") ? task : null;
    todoDropPreview?.classList.add("todo-drop-preview");
  }

  function clearFeatureHold() {
    if (featureHoldTimer !== null) window.clearTimeout(featureHoldTimer);
    featureHoldTimer = null;
    heldFeatureHeader?.classList.remove("feature-header-held");
    heldFeatureHeader = null;
  }

  /** @param {PointerEvent} event */
  function startFeatureHold(event) {
    if (event.button !== 0) return;
    const header = eventElement(event).closest(".release-header");
    if (!(header instanceof HTMLElement) || isArchivedCard(header)) return;
    clearFeatureHold();
    featureHoldTimer = window.setTimeout(() => {
      featureHoldTimer = null;
      heldFeatureHeader = header;
      header.classList.add("feature-header-held");
    }, 150);
  }

  /** A sortable list with the shared defaults of MD_Libs. @param {Element} element @param {object} options */
  function createSortable(element, options) {
    return sortable.create({ Sortable, window, element, options });
  }

  function connectSortable() {
    resetSortables();
    if (!project || app.render.viewControls().view === "archive") return;
    const content = document.getElementById("content");

    sortables.push(createSortable(content, {
      group: "features",
      draggable: "> .release:not(.archived)",
      handle: ".release-header",
      filter: ".action-btn",
      forceFallback: true,
      fallbackOnBody: true,
      /** @param {any} event */
      onStart(event) {
        clearFeatureHold();
        heldFeatureHeader = event.item.querySelector(".release-header");
        heldFeatureHeader?.classList.add("feature-header-held");
        dragViewState = captureViewState();
      },
      /** @param {any} event */
      onEnd(event) {
        clearFeatureHold();
        const activeProject = project;
        if (!activeProject) return;
        if (event.oldIndex === event.newIndex) { dragViewState = null; return; }
        const fromIndex = Number(event.item.dataset.feature);
        const next = event.item.nextElementSibling;
        const previous = event.item.previousElementSibling;
        const toIndex = sortable.dropIndex({ fromIndex, next: next ? Number(next.dataset.feature) : null, previous: previous ? Number(previous.dataset.feature) : null, fallback: fromIndex, sameList: true });
        const beforeViewState = dragViewState || captureViewState();
        const afterViewState = captureViewState();
        dragViewState = null;
        const feature = activeProject.features[fromIndex];
        perform("Feature moved", () => app.domain.moveFeature(activeProject, feature, toIndex), () => { app.domain.moveFeature(activeProject, feature, fromIndex); }, beforeViewState, afterViewState);
      }
    }));

    document.querySelectorAll(`${viewSelectors.releases} .board, #backlog .board`).forEach(board => {
      sortables.push(createSortable(board, {
        group: "tasks",
        draggable: "> .card",
        handle: ".card-header",
        filter: ".action-btn",
        emptyInsertThreshold: 30,
        onStart() { dragViewState = captureViewState(); },
        /** @param {any} event */
        onEnd(event) {
          if (!project) return;
          const fromFeature = Number(event.from.closest(".release").dataset.feature);
          const toFeature = Number(event.to.closest(".release").dataset.feature);
          if (project.features[toFeature]?.isArchived) {
            event.from.insertBefore(event.item, event.from.children[event.oldIndex] || null);
            dragViewState = null;
            app.notifications.show("warning", "Task not archived", "Individual tasks cannot be moved to the archive. Archive the complete feature instead.");
            return;
          }
          if (fromFeature === toFeature && event.oldIndex === event.newIndex) { dragViewState = null; return; }
          const fromIndex = Number(event.item.dataset.task);
          const next = event.item.nextElementSibling;
          const previous = event.item.previousElementSibling;
          const toIndex = sortable.dropIndex({ fromIndex, next: next ? Number(next.dataset.task) : null, previous: previous ? Number(previous.dataset.task) : null, fallback: project.features[toFeature]?.tasks.length || 0, sameList: fromFeature === toFeature });
          const beforeViewState = dragViewState || captureViewState();
          const afterViewState = captureViewState();
          dragViewState = null;
          const activeProject = project;
          const source = activeProject.features[fromFeature];
          const task = source.tasks[fromIndex];
          const change = featureTaskChange(activeProject, event.to.closest(".release"), target => app.domain.moveTask(task, source, target, toIndex), target => { app.domain.moveTask(task, target, source, fromIndex); });
          perform("Task moved", change.redo, change.undo, beforeViewState, afterViewState);
        }
      }));
    });

    document.querySelectorAll(`${viewSelectors.releases} .todo-list, #backlog .todo-list`).forEach(list => {
      sortables.push(createSortable(list, {
        group: "todos",
        draggable: "> .todo-item",
        handle: ".todo-text",
        filter: ".action-btn",
        emptyInsertThreshold: 30,
        onStart() {
          setTodoDropPreview(null);
          dragViewState = captureViewState();
        },
        /** @param {any} event */
        onMove(event) {
          setTodoDropPreview(event.to.closest(".card"));
          return true;
        },
        /** @param {any} event */
        onEnd(event) {
          setTodoDropPreview(null);
          if (!project) return;
          const fromTask = event.from.closest(".card");
          const toTask = event.to.closest(".card");
          const fromFeature = event.from.closest(".release");
          const toFeature = event.to.closest(".release");
          const fromFeatureIndex = Number(fromFeature.dataset.feature);
          const fromTaskIndex = Number(fromTask.dataset.task);
          const toFeatureIndex = Number(toFeature.dataset.feature);
          const toTaskIndex = Number(toTask.dataset.task);
          const source = project.features[fromFeatureIndex].tasks[fromTaskIndex];
          const target = project.features[toFeatureIndex].tasks[toTaskIndex];
          const sourceBefore = source.lines.slice();
          const targetBefore = target === source ? sourceBefore : target.lines.slice();
          const nextTodo = event.item.nextElementSibling;
          const previousTodo = event.item.previousElementSibling;
          const nextLine = nextTodo ? Number(nextTodo.dataset.line) : null;
          const previousLine = previousTodo ? Number(previousTodo.dataset.line) : null;
          /** @type {string[] | null} */
          let sourceAfter = null;
          /** @type {string[] | null} */
          let targetAfter = null;
          const redo = () => {
            if (sourceAfter && targetAfter) {
              app.domain.setTaskLines(source, sourceAfter);
              if (target !== source) app.domain.setTaskLines(target, targetAfter);
              return true;
            }
            app.domain.moveTodo({ source, fromLine: Number(event.item.dataset.line), target, anchorLine: Number(event.to.dataset.anchorLine), nextLine, previousLine });
            sourceAfter = source.lines.slice();
            targetAfter = target === source ? sourceAfter : target.lines.slice();
            return sourceBefore.join("\n") !== sourceAfter.join("\n") || targetBefore.join("\n") !== targetAfter.join("\n");
          };
          const undoAction = () => {
            app.domain.setTaskLines(source, sourceBefore);
            if (target !== source) app.domain.setTaskLines(target, targetBefore);
          };
          const beforeViewState = dragViewState || captureViewState();
          const afterViewState = captureViewState();
          if (toTask.classList.contains("bodyless-task") && toTask.getAttribute("aria-expanded") !== "true") {
            afterViewState.expandedTasks.add(target);
          }
          dragViewState = null;
          perform("Todo moved", redo, undoAction, beforeViewState, afterViewState, undefined, sourceBefore.join("\n").length + targetBefore.join("\n").length);
        }
      }));
    });

  }

  /** Whether features can be added: a file with tabs needs a visible active tab. */
  function canAddFeatures() {
    return Boolean(project && (activeTab || !project.tabs.length));
  }

  /** @param {MDProject} nextProject @param {(action: MDUndoAction, options?: {render?: boolean}) => boolean} onChanged @param {MDTab | null} tab */
  function setProject(nextProject, onChanged, tab) {
    activeTab = tab;
    if (project !== nextProject) app.editor.close();
    statistics.invalidate();
    hoveredElement = null;
    archivePointer.hide();
    closeArchiveFeaturePopover();
    closeWorkspaceZoom();
    stopWorkspaceZoomAnchor();
    project = nextProject;
    changed = onChanged;
    if (tabMenu.isOpen) {
      if (nextProject.tabs.length) {
        renderTabSwitcher();
        fitTabSwitcher();
      }
      else tabMenu.close();
    }
    connectSortable();
    clipboard.refresh();
  }

  /** @param {Event} event @returns {Element} */
  function eventElement(event) {
    return /** @type {Element} */ (event.target);
  }

  /** @param {Element} element @param {string} selector @returns {HTMLElement} */
  function requiredClosest(element, selector) {
    return /** @type {HTMLElement} */ (element.closest(selector));
  }

  /** @param {MDProject} activeProject @param {MDFeature | undefined} feature @param {boolean} animated */
  async function archiveFeatureWithViewState(activeProject, feature, animated) {
    if (!feature) return;
    if (!app.domain.canArchiveFeature(feature)) {
      app.notifications.show("warning", "Feature not archived", [{ value: feature.title }, " is not 100% complete."]);
      return;
    }
    const pinned = Boolean(feature.isPinned);
    const featureElement = /** @type {HTMLElement | null} */ (document.querySelector(`${viewSelectors.releases}[data-feature="${activeProject.features.indexOf(feature)}"]`));
    const beforeViewState = captureViewState();
    const afterViewState = copyViewState(beforeViewState);
    if (animated && featureElement) await animateRemoval(featureElement);
    const archived = perform("Feature archived", () => app.domain.archiveFeature(feature), () => {
      app.domain.restoreArchivedFeature(activeProject, feature, pinned);
    }, beforeViewState, afterViewState, undefined, 1);
    if (archived) app.notifications.show("info", "Feature archived", [{ value: feature.title }, " archived."]);
  }

  /** @param {MDProject} activeProject @param {MDFeature | undefined} feature @param {boolean} animated */
  async function unarchiveFeatureWithViewState(activeProject, feature, animated) {
    if (!feature?.isArchived) return;
    const featureElement = /** @type {HTMLElement | null} */ (document.querySelector(`${viewSelectors.releases}.archived[data-feature="${activeProject.features.indexOf(feature)}"]`));
    const beforeViewState = captureViewState();
    const afterViewState = copyViewState(beforeViewState);
    afterViewState.archiveOpenFeature = null;
    if (animated && featureElement) await animateRemoval(featureElement);
    const unarchived = perform("Feature unarchived", () => app.domain.unarchiveFeature(feature), () => {
      app.domain.archiveFeature(feature);
    }, beforeViewState, afterViewState, undefined, 1);
    if (unarchived) app.notifications.show("info", "Feature unarchived", [{ value: feature.title }, " moved to Workspace."]);
  }

  /** @param {MouseEvent} event */
  async function handleContentClick(event) {
    if (eventElement(event).closest("#openFile")) {
      await openFile?.();
      return;
    }
    if (eventElement(event).closest("#newProject")) {
      await createProject?.();
      return;
    }
    if (!project && !eventElement(event).closest(".recent-file")) return;
    if (eventElement(event).closest(".backlog-close")) {
      toggleBacklog();
      return;
    }

    const removeRecentButton = /** @type {HTMLButtonElement | null} */ (eventElement(event).closest(".recent-delete"));
    if (removeRecentButton) {
      removeRecentButton.disabled = true;
      await animateRemoval(requiredClosest(removeRecentButton, ".recent-file"));
      removeRecent?.(Number(removeRecentButton.dataset.removeRecent));
      return;
    }

    const recentFile = eventElement(event).closest(".recent-file-open");
    if (recentFile) {
      openRecent?.(Number(recentFile.dataset.recent));
      return;
    }

    if (!project) return;

    const featureMenuButton = eventElement(event).closest(".feature-menu-button");
    if (featureMenuButton) {
      event.stopPropagation();
      const menu = requiredClosest(featureMenuButton, ".feature-menu");
      const options = /** @type {HTMLElement} */ (menu.querySelector(".feature-options"));
      const open = options.hidden;
      closeFeatureMenus(menu);
      options.hidden = !open;
      featureMenuButton.setAttribute("aria-expanded", String(open));
      return;
    }

    const moveTarget = /** @type {HTMLElement | null} */ (eventElement(event).closest("[data-move-tab]"));
    if (moveTarget) {
      event.stopPropagation();
      closeFeatureMenus();
      moveFeatureToTab(requiredClosest(moveTarget, ".release"), project.tabs[Number(moveTarget.dataset.moveTab)]);
      return;
    }

    const pendingFeatureAction = eventElement(event).closest("[data-feature-action]");
    if (pendingFeatureAction?.dataset.featureAction === "move-menu") {
      event.stopPropagation();
      const options = requiredClosest(pendingFeatureAction, ".feature-options");
      options.classList.add("is-moving");
      // The menu shows while its heading has focus; the list replaces the focused entry, so focus moves into it.
      /** @type {HTMLElement | null} */ (options.querySelector("[data-move-tab]"))?.focus({ preventScroll: true });
      return;
    }
    if (pendingFeatureAction) {
      event.stopPropagation();
      closeFeatureMenus();
      const activeProject = project;
      const featureElement = requiredClosest(pendingFeatureAction, ".release");
      const feature = activeProject.features[Number(featureElement.dataset.feature)];
      if (pendingFeatureAction.dataset.featureAction === "archive") {
        await archiveFeatureWithViewState(activeProject, feature, true);
      } else if (pendingFeatureAction.dataset.featureAction === "unarchive") {
        await unarchiveFeatureWithViewState(activeProject, feature, true);
      } else if (pendingFeatureAction.dataset.featureAction === "pin" && feature) {
        const pinned = Boolean(feature.isPinned);
        const pinnedBefore = app.domain.pinnedFeatures(activeProject);
        const viewState = captureViewState();
        perform(pinned ? "Feature unpinned" : "Feature pinned", () => app.domain.setFeaturePinned(activeProject, feature, !pinned), () => app.domain.restorePins(activeProject, pinnedBefore), viewState, viewState, undefined, 1);
      }
      return;
    }

    const addTaskButton = eventElement(event).closest("[data-add-task]");
    if (addTaskButton) {
      event.stopPropagation();
      const activeProject = project;
      const featureElement = requiredClosest(addTaskButton, ".release");
      const feature = activeProject.features[Number(featureElement.dataset.feature)] || app.domain.emptyBacklog();
      const beforeViewState = captureViewState();
      const seed = app.templates.task();
      app.editor.open(seed, { project: activeProject.title, feature: feature.title }, (/** @type {{title: string, lines: string[]}} */ draft) => {
        if (project !== activeProject) return;
        const task = { title: draft.title, lines: draft.lines.slice() };
        const afterViewState = copyViewState(beforeViewState);
        // A new task with ToDos opens right away.
        if (app.markdown.taskContent(task).todos.length > 0) afterViewState.expandedTasks.add(task);
        const change = featureTaskChange(activeProject, featureElement, target => app.domain.insertTask(target, target.tasks.length, task), target => { app.domain.deleteTask(target, task); });
        if (!perform("Task added", change.redo, change.undo, beforeViewState, afterViewState, undefined, task.title.length + task.lines.join("\n").length)) return;
        app.notifications.show("info", "Task added", [{ value: draft.title }, " added to ", { value: feature.title }, "."]);
      }, true);
      return;
    }

    const editButton = eventElement(event).closest("[data-edit]");
    if (editButton) {
      event.stopPropagation();
      closeFeatureMenus();
      const activeProject = project;
      if (editButton.dataset.edit === "feature") {
        const featureElement = requiredClosest(editButton, ".release");
        const featureIndex = Number(featureElement.dataset.feature);
        const viewState = captureViewState();
        const feature = project.features[featureIndex];
        const before = app.domain.copyFeature(feature);
        app.editor.openFeature(activeProject, feature, (/** @type {{title: string, metadata: string, info: string, warn: string}} */ draft) => {
          if (project !== activeProject || !activeProject.features.includes(feature)) return;
          const after = app.markdown.composeFeatureMetadata(draft);
          perform("Feature edited", () => app.domain.updateFeature(feature, draft.title, after), () => { app.domain.updateFeature(feature, before.title, before); }, viewState, viewState, undefined, before.headerLines.join("\n").length + draft.metadata.length);
        });
      } else {
        const taskElement = requiredClosest(editButton, ".card");
        const featureElement = requiredClosest(editButton, ".release");
        const featureIndex = Number(featureElement.dataset.feature);
        const taskIndex = Number(taskElement.dataset.task);
        const viewState = captureViewState();
        const task = project.features[featureIndex].tasks[taskIndex];
        const before = { title: task.title, lines: task.lines.slice() };
        app.editor.open(project.features[featureIndex].tasks[taskIndex], { project: project.title, feature: project.features[featureIndex].title }, (/** @type {{title: string, lines: string[]}} */ draft) => {
          if (project !== activeProject || !activeProject.features.some(item => item.tasks.includes(task))) return;
          const after = { title: draft.title, lines: draft.lines.slice() };
          perform("Task edited", () => app.domain.updateTask(task, after), () => { app.domain.updateTask(task, before); }, viewState, viewState, undefined, before.title.length + before.lines.join("\n").length + after.title.length + after.lines.join("\n").length);
        });
      }
      return;
    }

    const noteToggle = eventElement(event).closest(".note-toggle");
    if (noteToggle) {
      const note = requiredClosest(noteToggle, ".feature-note");
      const expanded = note.classList.toggle("collapsed") === false;
      note.setAttribute("aria-expanded", String(expanded));
      return;
    }

    const deleteButton = /** @type {HTMLButtonElement | null} */ (eventElement(event).closest("[data-delete]"));
    if (deleteButton) {
      event.stopPropagation();
      closeFeatureMenus();
      const kind = deleteButton.dataset.delete;
      const activeProject = project;
      const feature = activeProject.features[Number(requiredClosest(deleteButton, ".release").dataset.feature)];
      const task = kind === "feature" ? null : feature.tasks[Number(requiredClosest(deleteButton, ".card").dataset.task)];
      const clickedLine = kind === "todo" ? Number(requiredClosest(deleteButton, ".todo-item").dataset.line) : -1;
      const line = task && clickedLine >= 0 ? task.lines[clickedLine] : "";
      deleteButton.disabled = true;
      await animateRemoval(requiredClosest(deleteButton, ".todo-item, .card, .release"));
      // Another change may have shifted the positions during the animation, so the target is found again by identity.
      const featureIndex = activeProject.features.indexOf(feature);
      const taskIndex = task ? feature.tasks.indexOf(task) : -1;
      const lineIndex = !task ? -1 : task.lines[clickedLine] === line ? clickedLine : task.lines.indexOf(line);
      if (project !== activeProject || featureIndex < 0 || (task && taskIndex < 0) || (kind === "todo" && lineIndex < 0)) return;
      const beforeViewState = captureViewState();
      const viewState = copyViewState(beforeViewState);
      if (kind === "feature") {
        const deleted = perform("Feature deleted", () => app.domain.deleteFeature(activeProject, feature), () => { app.domain.insertFeature(activeProject, featureIndex, feature); }, beforeViewState, viewState, undefined, feature.title.length + feature.headerLines.join("\n").length + feature.tasks.reduce((size, item) => size + item.title.length + item.lines.join("\n").length, 0));
        if (deleted) app.notifications.show("info", "Feature deleted", [{ value: feature.title }, " deleted."]);
      } else if (kind === "task" && task) {
        const deleted = perform("Task deleted", () => app.domain.deleteTask(feature, task), () => { app.domain.insertTask(feature, taskIndex, task); }, beforeViewState, viewState, undefined, task.title.length + task.lines.join("\n").length);
        if (deleted) app.notifications.show("info", "Task deleted", [{ value: task.title }, " deleted."]);
      } else if (task) {
        perform("Todo deleted", () => app.domain.deleteTodo(task, lineIndex), () => { app.domain.insertTodo(task, lineIndex, line); }, beforeViewState, viewState, undefined, line.length);
      }
      return;
    }

    const checkbox = eventElement(event).closest(".checkbox");
    if (checkbox) {
      event.stopPropagation();
      if (isArchivedCard(checkbox)) return;
      const todo = requiredClosest(checkbox, ".todo-item");
      const taskElement = requiredClosest(checkbox, ".card");
      const featureElement = requiredClosest(checkbox, ".release");
      const featureIndex = Number(featureElement.dataset.feature);
      const taskIndex = Number(taskElement.dataset.task);
      const lineIndex = Number(todo.dataset.line);
      const feature = project.features[featureIndex];
      const task = feature.tasks[taskIndex];
      const wasTaskComplete = taskComplete(task);
      const wasFeatureComplete = featureComplete(feature);
      const completingTodo = checkbox.dataset.checked !== "true";
      const beforeLines = task.lines.slice();
      const viewState = captureViewState();
      const didChange = perform(completingTodo ? "Todo completed" : "Todo reopened", () => app.domain.setTodo(task, lineIndex, completingTodo), () => app.domain.setTaskLines(task, beforeLines), viewState, viewState, { render: false }, beforeLines[lineIndex].length);
      if (!didChange) return;
      app.render.updateTodo(project, featureIndex, taskIndex, lineIndex);
      app.searchPalette.invalidate();
      animateTodoToggle(featureIndex, taskIndex, lineIndex);
      const taskFinished = !wasTaskComplete && taskComplete(task);
      if (taskFinished) {
        void app.sounds.play();
        app.notifications.show("info", "Task finished", [{ value: task.title }, " completed."], "rocket");
      }
      if (!feature.isBacklog && !wasFeatureComplete && featureComplete(feature)) app.notifications.show("info", "Feature finished", [{ value: feature.title }, " completed."], "confetti");
      return;
    }

    const taskHeader = eventElement(event).closest(".card-header");
    if (taskHeader) {
      const task = requiredClosest(taskHeader, ".card");
      if (task.classList.contains("bodyless-task")) return;
      const body = task.querySelector(".card-body");
      body.hidden = !body.hidden;
      task.setAttribute("aria-expanded", String(!body.hidden));
      app.layout.contentOverflowChanged();
      return;
    }

    const featureHeader = eventElement(event).closest(".release-header");
    if (featureHeader) {
      const feature = requiredClosest(featureHeader, ".release");
      const tasks = [...feature.querySelectorAll(".card:not(.bodyless-task)")];
      const notes = [...feature.querySelectorAll(".feature-note")];
      const expand = tasks.some(task => task.getAttribute("aria-expanded") !== "true") || notes.some(note => note.getAttribute("aria-expanded") !== "true");
      tasks.forEach(task => {
        task.setAttribute("aria-expanded", String(expand));
        task.querySelector(".card-body").hidden = !expand;
      });
      notes.forEach(note => {
        note.classList.toggle("collapsed", !expand);
        note.setAttribute("aria-expanded", String(expand));
      });
      app.layout.contentOverflowChanged();
    }
  }

  // Hovering one of these areas lets its cut title scroll.
  const titleHeaders = ".card-header, .release-heading, .backlog-header, .archive-feature-toggle, .archive-feature-popover-header, .tab-entry";
  const scrollingTitles = ".card-title, .release-title, .backlog-title, .archive-feature-title, .archive-popover-title, .tab-entry-title";

  /** @param {MouseEvent} event */
  function handleTitleEnter(event) {
    const header = eventElement(event).closest(titleHeaders);
    if (!header || header.contains(/** @type {Node | null} */ (event.relatedTarget))) return;
    const title = header.querySelector(scrollingTitles);
    if (title?.classList.contains("is-editing")) return;
    if (title) app.layout.startTitleScroll(title);
  }

  /** @param {MouseEvent} event */
  function handleTitleLeave(event) {
    const header = eventElement(event).closest(titleHeaders);
    if (!header || header.contains(/** @type {Node | null} */ (event.relatedTarget))) return;
    const title = header.querySelector(scrollingTitles);
    if (title?.classList.contains("is-editing")) return;
    if (title) app.layout.stopTitleScroll(title);
  }

  /** @param {MouseEvent} event */
  function handleContextMenu(event) {
    if (!project) return;
    lastPointer = { x: event.clientX, y: event.clientY };
    const target = eventElement(event);
    const copyTarget = hoveredCopyTarget(target);
    if (copyTarget) {
      hoveredElement = copyTarget;
      if (clipboard.copy(hoveredElement, event.ctrlKey || event.metaKey)) event.preventDefault();
      return;
    }
    if (clipboard.hasContent()) {
      if (clipboard.pasteAt(lastPointer)) event.preventDefault();
      return;
    }
    hoveredElement = null;
  }

  /** @param {PointerEvent} event */
  function rememberPointer(event) {
    lastPointer = { x: event.clientX, y: event.clientY };
    hoveredElement = hoveredCopyTarget(eventElement(event));
  }

  [document.getElementById("content"), document.getElementById("backlog")].forEach(container => {
    container.addEventListener("click", handleContentClick);
    container.addEventListener("contextmenu", handleContextMenu);
    container.addEventListener("pointermove", rememberPointer);
    container.addEventListener("pointerleave", () => { hoveredElement = null; });
    container.addEventListener("mouseover", handleTitleEnter);
    container.addEventListener("mouseout", handleTitleLeave);
  });
  document.getElementById("content").addEventListener("pointerdown", startFeatureHold);
  document.addEventListener("pointerup", clearFeatureHold);
  document.addEventListener("pointercancel", clearFeatureHold);
  const archive = document.getElementById("archive");
  archive.addEventListener("mouseover", handleTitleEnter);
  archive.addEventListener("mouseout", handleTitleLeave);
  tabSwitcher.addEventListener("mouseover", handleTitleEnter);
  tabSwitcher.addEventListener("mouseout", handleTitleLeave);
  archive.addEventListener("pointerover", archivePointer.moveLabel);
  archive.addEventListener("pointerenter", () => archive.classList.remove("archive-pointer-outside"));
  archive.addEventListener("pointermove", event => {
    if (archive.classList.contains("archive-pointer-outside")) archive.classList.remove("archive-pointer-outside");
    archivePointer.move(event);
  });
  archive.addEventListener("pointerleave", () => {
    archive.classList.add("archive-pointer-outside");
    archivePointer.hide();
  });
  window.addEventListener("blur", () => {
    archive.classList.add("archive-pointer-outside");
    archivePointer.hide();
  });
  window.addEventListener("focus", () => archive.classList.remove("archive-pointer-outside"));
  archive.addEventListener("click", event => {
    const target = eventElement(event);
    if (target.closest(".archive-feature-popover-close")) {
      closeArchiveFeaturePopover(true);
      return;
    }
    const unarchiveButton = /** @type {HTMLElement | null} */ (target.closest("[data-unarchive-feature]"));
    if (unarchiveButton && project) {
      void unarchiveFeatureWithViewState(project, project.features[Number(unarchiveButton.dataset.unarchiveFeature)], false);
      return;
    }
    const archiveButton = /** @type {HTMLElement | null} */ (target.closest("[data-archive-feature]"));
    if (archiveButton && project) {
      void archiveFeatureWithViewState(project, project.features[Number(archiveButton.dataset.archiveFeature)], false);
      return;
    }
    const button = /** @type {HTMLElement | null} */ (target.closest(".archive-feature-toggle"));
    if (button) {
      openArchiveFeaturePopover(button);
      return;
    }
  });
  document.addEventListener("click", event => {
    if (!archivePopoverAnchor) return;
    const target = eventElement(event);
    if (!target.closest(".archive-feature-popover,.archive-feature-toggle")) closeArchiveFeaturePopover();
  });
  archive.addEventListener("scroll", event => {
    if (event.target instanceof Element && event.target.matches(".archive-object-label")) return;
    archivePointer.scrolled(event.target);
    scheduleArchivePopoverPosition();
  }, true);
  window.addEventListener("resize", () => {
    archivePointer.resized();
    scheduleArchivePopoverPosition();
  });
  document.getElementById("toggleBacklog").addEventListener("click", toggleBacklog);
  /**
   * A view state for showing another tab. The view, the backlog, and the statistics panel stay as they are;
   * expansion and scroll positions are the ones the tab had when it was left, or start fresh.
   * @param {MDTab | null} tab @returns {MDViewState}
   */
  function viewStateForTab(tab) {
    const current = captureViewState();
    const stored = tab ? tabViewStates.get(tab) : undefined;
    const shared = { view: current.view, backlogOpen: current.backlogOpen, statsOpen: current.statsOpen, backlogScrollLeft: current.backlogScrollLeft, backlogScrollTop: current.backlogScrollTop, archiveOpenFeature: null, focusSelector: undefined, tab };
    if (stored) return { ...copyViewState(stored), ...shared };
    return { ...current, ...shared, expandedTasks: new Set(), openNotes: new Map(), featureScrolls: new Map(), contentScrollLeft: 0, contentScrollTop: 0, archiveScrollLeft: 0, archiveScrollTop: 0 };
  }

  /** Keeps the view state of the tab on screen before another tab replaces it. @param {MDTab} tab */
  function storeTabViewState(tab) {
    tabViewStates.set(tab, captureViewState());
  }

  /** @param {HTMLElement} featureElement @param {MDTab | undefined} tab */
  function moveFeatureToTab(featureElement, tab) {
    if (!project || !tab) return;
    const activeProject = project;
    const featureIndex = Number(featureElement.dataset.feature);
    const feature = activeProject.features[featureIndex];
    const beforeViewState = captureViewState();
    const afterViewState = copyViewState(beforeViewState);
    /** @type {ReturnType<typeof app.domain.moveFeatureToTab>} */
    let moved = null;
    const done = perform("Feature moved to tab", () => {
      moved = app.domain.moveFeatureToTab(activeProject, feature, tab);
      return Boolean(moved);
    }, () => {
      if (moved) app.domain.returnFeatureToTab(activeProject, moved);
    }, beforeViewState, afterViewState);
    if (!done) return;
    // The target tab gained a card, so the positions it kept would no longer match.
    tabViewStates.delete(tab);
    app.notifications.show("info", "Feature moved", [{ value: feature.title }, " moved to ", { value: tab.title }, "."]);
  }

  /** @returns {MDTabEntry[]} */
  function tabEntries() {
    if (!project) return [];
    const activeProject = project;
    /** @type {MDTab[]} */
    const visible = app.domain.visibleTabs(activeProject);
    const todos = (/** @type {MDTask} */ task) => app.render.taskContent(task).todos;
    return visible.map((tab, position) => {
      const overview = app.status.overview(app.status.statistics(app.domain.workspaceFeatures(activeProject, true, tab), todos));
      return { index: activeProject.tabs.indexOf(tab), title: tab.title, digit: position < 9 ? position + 1 : 0, active: tab === activeTab, segments: overview.entries, percentage: overview.todoPercentage };
    });
  }

  function renderTabSwitcher() {
    if (!project) return;
    tabSortable?.destroy();
    app.render.tabSwitcher(tabEntries(), app.domain.canRemoveTab(project));
    clipboard.markTabs();
    document.getElementById("tabSwitcherButton")?.setAttribute("aria-expanded", "true");
    tabSortable = createSortable(/** @type {HTMLElement} */ (tabSwitcher.querySelector(".tab-switcher-list")), {
      draggable: ".tab-entry",
      filter: ".tab-entry-menu",
      forceFallback: true,
      onStart() { tabDragged = true; },
      /** @param {any} event */
      onEnd(event) {
        if (!project || event.oldIndex === event.newIndex) return;
        const fromIndex = Number(event.item.dataset.tab);
        const next = event.item.nextElementSibling;
        const previous = event.item.previousElementSibling;
        // Hidden ignored tabs keep their order: the tab lands before its visible right neighbor.
        const toIndex = sortable.dropIndex({ fromIndex, next: next ? Number(next.dataset.tab) : null, previous: previous ? Number(previous.dataset.tab) : null, fallback: fromIndex, sameList: true });
        const activeProject = project;
        const viewState = captureViewState();
        const tab = activeProject.tabs[fromIndex];
        perform("Tab moved", () => app.domain.moveTab(activeProject, tab, toIndex), () => { app.domain.moveTab(activeProject, tab, fromIndex); }, viewState, copyViewState(viewState));
      }
    });
  }

  /**
   * Sizes the open switcher to its longest full name within its CSS bounds, then cuts the names that are
   * still too long. The width is fixed first, so cutting a name cannot shrink the switcher again; the
   * extra pixel keeps a name that fits exactly from being cut by rounding.
   */
  function fitTabSwitcher() {
    tabSwitcher.style.width = "";
    tabSwitcher.style.width = `${Math.ceil(tabSwitcher.getBoundingClientRect().width) + 1}px`;
    app.layout.fitTitles(tabSwitcher.querySelectorAll(".tab-entry-title"));
  }

  function openTabSwitcher() {
    if (!project?.tabs.length) return;
    closeViewMenu();
    closeHelp();
    closeSaveMenu();
    addMenu.close();
    renderTabSwitcher();
    tabMenu.open();
    fitTabSwitcher();
    /** @type {HTMLElement | null} */ (tabSwitcher.querySelector(".tab-entry.is-active") || tabSwitcher.querySelector(".tab-entry"))?.focus({ preventScroll: true });
  }

  /** @param {HTMLElement | null} except */
  function closeTabEntryMenus(except = null) {
    tabSwitcher.querySelectorAll(".tab-entry-menu").forEach(menu => {
      if (menu === except) return;
      /** @type {HTMLElement} */ (menu.querySelector(".tab-entry-options")).hidden = true;
      menu.querySelector(".tab-entry-menu-button")?.setAttribute("aria-expanded", "false");
    });
  }

  /** @param {string} name @param {MDTab | null} [except] @param {string} [other] */
  function tabNameProblem(name, except = null, other) {
    if (!project) return "";
    const problem = app.domain.tabTitleProblem(project, name, except);
    if (problem === "empty") return "Enter a name.";
    if (problem === "duplicate") return `A tab named "${name.trim()}" already exists.`;
    const titleProblem = app.markdown.titleProblem(name.trim());
    if (titleProblem) return titleProblem;
    if (other !== undefined && name.trim() === other.trim()) return "Use two different names.";
    return "";
  }

  function newTab() {
    if (!project) return;
    const activeProject = project;
    // The first tab of a file with features but without tab headings names the existing features too.
    const implicit = !activeProject.tabs.length && activeProject.features.some(feature => !feature.isBacklog);
    app.tabDialog.open({
      title: "New tab",
      first: { label: implicit ? "Name for the existing tab" : "Name for the new tab", value: "" },
      second: implicit ? { label: "Name for the new tab", value: "" } : null,
      confirm: "Create",
      submit(firstName, secondName) {
        if (project !== activeProject) return "";
        const problem = implicit ? tabNameProblem(firstName) || tabNameProblem(secondName, null, firstName) : tabNameProblem(firstName);
        if (problem) return problem;
        /** @type {MDTab | null} */
        const existing = implicit ? app.domain.createTab(firstName) : null;
        /** @type {MDTab} */
        const tab = app.domain.createTab(implicit ? secondName : firstName);
        const created = perform("Tab created", () => {
          if (existing) app.domain.startTabs(activeProject, existing);
          return app.domain.addTab(activeProject, tab);
        }, () => {
          app.domain.removeTab(activeProject, tab);
          if (existing) app.domain.endTabs(activeProject);
        }, captureViewState(), viewStateForTab(tab));
        if (created) app.notifications.show("info", "Tab created", [{ value: tab.title }, " created."]);
        return "";
      }
    });
  }

  /** @param {MDTab} tab */
  function renameTab(tab) {
    if (!project) return;
    const activeProject = project;
    app.tabDialog.open({
      title: "Rename tab",
      first: { label: "Name", value: tab.title },
      confirm: "Rename",
      submit(name) {
        if (project !== activeProject) return "";
        const problem = tabNameProblem(name, tab);
        if (problem) return problem;
        const previous = tab.title;
        const viewState = captureViewState();
        perform("Tab renamed", () => app.domain.renameTab(activeProject, tab, name), () => { app.domain.renameTab(activeProject, tab, previous); }, viewState, copyViewState(viewState));
        return "";
      }
    });
  }

  /** @param {MDTab} tab */
  function deleteTab(tab) {
    if (!project || !app.domain.canRemoveTab(project)) return;
    const activeProject = project;
    const count = activeProject.features.filter(feature => !feature.isBacklog && feature.tab === tab).length;
    const remove = () => {
      if (project !== activeProject) return;
      /** @type {MDTab[]} */
      const visible = app.domain.visibleTabs(activeProject);
      const position = visible.indexOf(tab);
      const shown = tab === activeTab ? visible[position + 1] || visible[position - 1] || null : activeTab;
      const viewState = captureViewState();
      /** @type {ReturnType<typeof app.domain.removeTab>} */
      let removed = null;
      const deleted = perform("Tab deleted", () => {
        removed = app.domain.removeTab(activeProject, tab);
        return Boolean(removed);
      }, () => {
        if (removed) app.domain.restoreTab(activeProject, removed);
      }, viewState, shown === activeTab ? copyViewState(viewState) : viewStateForTab(shown));
      if (deleted) app.notifications.show("info", "Tab deleted", [{ value: tab.title }, " deleted."]);
    };
    if (!count) {
      remove();
      return;
    }
    app.tabDialog.open({
      title: "Delete tab",
      text: `"${tab.title}" and its ${count === 1 ? "feature" : `${count} features`} will be deleted.`,
      confirm: "Delete",
      submit() {
        remove();
        return "";
      }
    });
  }

  /** Turns the project name into a text field: Enter or leaving it commits, Escape cancels. */
  function renameProject() {
    if (!project) return;
    const activeProject = project;
    tabMenu.close();
    const name = byId("projectTitleName");
    const input = document.createElement("input");
    input.className = "project-title-input";
    input.id = "projectTitleInput";
    input.value = activeProject.title;
    input.spellcheck = false;
    input.setAttribute("aria-label", "Project name");
    let finished = false;
    /** @param {boolean} commit */
    const finish = commit => {
      if (finished) return;
      finished = true;
      const previous = activeProject.title;
      if (commit && project === activeProject && input.value.trim() && input.value.trim() !== previous) {
        const viewState = captureViewState();
        perform("Project renamed", () => app.domain.renameProject(activeProject, input.value), () => { app.domain.renameProject(activeProject, previous); }, viewState, copyViewState(viewState));
      } else {
        input.remove();
        name.hidden = false;
      }
    };
    input.addEventListener("keydown", event => {
      if (event.key !== "Enter" && event.key !== "Escape") return;
      event.preventDefault();
      finish(event.key === "Enter");
    });
    input.addEventListener("blur", () => finish(true));
    // The name stays in the document, hidden, so later click handlers still find where the click landed.
    name.hidden = true;
    name.after(input);
    input.focus();
    input.select();
  }

  document.getElementById("projectTitle").addEventListener("click", event => {
    if (eventElement(event).closest("#projectTitleName")) {
      renameProject();
      return;
    }
    if (!eventElement(event).closest("#tabSwitcherButton")) return;
    if (tabMenu.isOpen) tabMenu.close();
    else openTabSwitcher();
  });
  tabSwitcher.addEventListener("pointerdown", () => { tabDragged = false; }, true);
  tabSwitcher.addEventListener("click", event => {
    if (!project || tabDragged) return;
    const target = eventElement(event);
    const entry = /** @type {HTMLElement | null} */ (target.closest(".tab-entry"));
    const tab = entry ? project.tabs[Number(entry.dataset.tab)] : null;
    const action = /** @type {HTMLElement | null} */ (target.closest("[data-tab-action]"));
    const menuButton = target.closest(".tab-entry-menu-button");
    if (menuButton) {
      const menu = /** @type {HTMLElement} */ (menuButton.closest(".tab-entry-menu"));
      const options = /** @type {HTMLElement} */ (menu.querySelector(".tab-entry-options"));
      closeTabEntryMenus(menu);
      options.hidden = !options.hidden;
      menuButton.setAttribute("aria-expanded", String(!options.hidden));
      return;
    }
    if (!tab) return;
    if (action?.dataset.tabAction === "rename") {
      tabMenu.close();
      renameTab(tab);
      return;
    }
    if (action?.dataset.tabAction === "delete") {
      closeTabEntryMenus();
      if (project.features.some(feature => !feature.isBacklog && feature.tab === tab)) tabMenu.close();
      deleteTab(tab);
      return;
    }
    if (target.closest(".tab-entry-menu")) return;
    tabMenu.close();
    if (tab !== activeTab) selectTab?.(tab);
  });
  tabSwitcher.addEventListener("keydown", event => {
    const items = /** @type {HTMLElement[]} */ ([...tabSwitcher.querySelectorAll(".tab-entry")]);
    const current = items.indexOf(/** @type {HTMLElement} */ (document.activeElement));
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      items[(current + step + items.length) % items.length]?.focus({ preventScroll: true });
    } else if (event.key === "Enter" && current >= 0) {
      event.preventDefault();
      event.stopPropagation();
      items[current].click();
    }
  });

  document.getElementById("addFeature").addEventListener("click", () => {
    closeHelp();
    closeSaveMenu();
    closeViewMenu();
    tabMenu.close();
    /** @type {HTMLButtonElement} */ (byId("newFeature")).disabled = !canAddFeatures();
    addMenu.toggle();
  });
  document.getElementById("newTab").addEventListener("click", () => {
    addMenu.close();
    newTab();
  });
  document.getElementById("newFeature").addEventListener("click", () => {
    addMenu.close();
    if (!project || !canAddFeatures()) return;
    const activeProject = project;
    const projectTitle = activeProject.title;
    const beforeViewState = captureViewState();
    const seed = app.templates.feature();
    app.editor.openFeature(activeProject, seed, (/** @type {{title: string, metadata: string, info: string, warn: string}} */ draft) => {
      if (project !== activeProject) return;
      const metadata = app.markdown.composeFeatureMetadata(draft);
      const tasks = seed.tasks.map((/** @type {MDTask} */ task) => app.domain.copyTask(task));
      const feature = { ...metadata, title: draft.title, tasks, isBacklog: false, tab: activeTab };
      const featureIndex = app.domain.tabRange(activeProject, activeTab).end;
      const afterViewState = copyViewState(beforeViewState);
      const size = feature.title.length + feature.headerLines.join("\n").length + tasks.reduce((/** @type {number} */ total, /** @type {MDTask} */ task) => total + task.title.length + task.lines.join("\n").length, 0);
      const added = perform("Feature added", () => app.domain.insertFeature(activeProject, featureIndex, feature), () => { app.domain.deleteFeature(activeProject, feature); }, beforeViewState, afterViewState, undefined, size);
      if (!added) return;
      requestAnimationFrame(() => {
        document.querySelector(`#content > .release[data-feature="${featureIndex}"]`)?.scrollIntoView({ behavior: reducedMotion.matches ? "auto" : "smooth", block: "nearest", inline: "nearest" });
      });
      app.notifications.show("info", "Feature added", [{ value: draft.title }, " added to ", { value: projectTitle }, "."]);
    }, true);
  });
  document.getElementById("toggleViewMenu").addEventListener("click", () => {
    closeHelp();
    closeSaveMenu();
    addMenu.close();
    tabMenu.close();
    viewMenu.toggle();
  });
  document.getElementById("toggleSounds").addEventListener("click", event => {
    const button = /** @type {HTMLButtonElement} */ (event.currentTarget);
    const muted = !app.sounds.isMuted();
    button.setAttribute("aria-pressed", String(muted));
    button.setAttribute("aria-label", muted ? "Unmute sounds" : "Mute sounds");
    button.dataset.tooltip = muted ? "Unmute sounds" : "Mute sounds";
    app.sounds.setMuted(muted);
  });
  document.getElementById("toggleHelp").addEventListener("click", () => {
    closeViewMenu();
    closeSaveMenu();
    helpMenu.toggle();
  });
  document.getElementById("closeHelp").addEventListener("click", closeHelp);
  const helpTabs = Array.from(document.querySelectorAll("#helpPopover [role='tab']"));
  helpTabs.forEach(tab => tab.addEventListener("click", () => selectHelpTab(/** @type {HTMLElement} */ (tab))));
  document.querySelector("#helpPopover [role='tablist']").addEventListener("keydown", event => {
    const currentIndex = helpTabs.indexOf(eventElement(event));
    if (currentIndex < 0) return;
    let nextIndex;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % helpTabs.length;
    else if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + helpTabs.length) % helpTabs.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = helpTabs.length - 1;
    else return;
    event.preventDefault();
    const nextTab = /** @type {HTMLElement} */ (helpTabs[nextIndex]);
    selectHelpTab(nextTab);
    nextTab.focus();
  });
  document.getElementById("showWorkspaceView").addEventListener("click", () => setView("workspace"));
  document.getElementById("showArchiveView").addEventListener("click", () => setView("archive"));
  const workspaceZoomButton = document.getElementById("toggleWorkspaceZoom");
  const featureWidth = /** @type {HTMLInputElement} */ (document.getElementById("featureWidth"));
  /** @returns {MDFeatureWidth} */
  const selectedFeatureWidth = () => app.render.featureWidths[Number(featureWidth.value)] || app.render.featureWidths[0];
  workspaceZoomButton.addEventListener("click", event => {
    event.stopPropagation();
    workspaceZoomPinned = !workspaceZoomPinned;
    setWorkspaceZoomOpen(workspaceZoomPinned);
    if (workspaceZoomPinned) featureWidth.focus();
  });
  featureWidth.addEventListener("input", () => {
    const width = selectedFeatureWidth();
    if (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--feature-width")) !== width) startWorkspaceZoomAnchor();
    app.render.featureWidth(width);
    app.layout.layout();
  });
  featureWidth.addEventListener("change", () => {
    featureWidthCommitted?.(selectedFeatureWidth());
  });
  document.getElementById("content").addEventListener("transitionend", event => {
    if (event.propertyName !== "flex-basis" || !eventElement(event).matches("#content > .release")) return;
    if (workspaceZoomAnchor?.release === event.target) {
      alignWorkspaceZoomAnchor();
      stopWorkspaceZoomAnchor();
    }
    app.layout.layout();
  });
  // The views have no browser focus navigation; only open dialogs keep Tab.
  document.addEventListener("keydown", event => {
    if (event.key === "Tab" && !document.querySelector("dialog[open]")) event.preventDefault();
  });
  document.addEventListener("keydown", event => {
    if (app.render.viewControls().view !== "archive" || document.querySelector("dialog[open]") || tabSwitcher.contains(eventElement(event)) || eventElement(event).id === "projectTitleInput") return;
    const key = event.key.toLowerCase();
    const applicationKey = ["tab", "enter", " ", "escape", "arrowup", "arrowdown", "arrowleft", "arrowright", "home", "end", "pageup", "pagedown"].includes(key);
    const shortcut = (event.ctrlKey || event.metaKey) && !event.altKey && ["s", "o", "c", "v", "z", "y"].includes(key);
    const letter = !event.ctrlKey && !event.metaKey && !event.altKey && ["a", "w", "b", "p", "s", "f"].includes(key);
    if (applicationKey || shortcut || letter) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);
  const shortcuts = keymap.create({
    target: document,
    // The statistics dialog blocks every shortcut and keeps the browser from acting on the application ones.
    guard(event) {
      if (app.tabDialog.isOpen()) return false;
      if (!statistics.isOpen()) return true;
      if ((event.ctrlKey || event.metaKey) && !event.altKey && ["s", "o", "v", "z", "y"].includes(event.key.toLowerCase())) event.preventDefault();
      return false;
    },
    // Focus can linger on a control inside a dialog that has already closed. Such a control is not an
    // active text field, and treating it as one would swallow every letter shortcut afterwards.
    editable: target => keymap.isEditable(target, { selector: "input,textarea,[contenteditable='true']", ignoreClosedDialogs: true })
  });
  const noDialog = () => !document.querySelector("dialog[open]");
  const inWorkspace = () => noDialog() && app.render.viewControls().view !== "archive";
  shortcuts.bind("any+escape", () => {
    addMenu.close();
    tabMenu.close();
    closeArchiveFeaturePopover(true);
    closeFeatureMenus();
    closeViewMenu();
    closeSaveMenu();
    closeHelp();
    closeWorkspaceZoom();
  }, { inEditable: true, prevent: false });
  shortcuts.bind("mod+s", () => { void saveFile(); }, { inEditable: true });
  shortcuts.bind("mod+o", () => {
    if (!document.querySelector("#taskEditor[open],#featureEditor[open]")) void openFile?.();
  }, { inEditable: true });
  shortcuts.bind("mod+c", () => clipboard.copy(hoveredElement), { when: () => window.getSelection()?.isCollapsed !== false });
  shortcuts.bind("mod+v", () => clipboard.pasteAt(/** @type {{x: number, y: number}} */ (lastPointer)), { when: () => Boolean(clipboard.hasContent() && lastPointer) });
  shortcuts.bind("mod+z", () => { undo?.(); });
  shortcuts.bind(["mod+shift+z", "ctrl+y"], () => { redo?.(); });
  shortcuts.bind("shift?+a", () => { setView("archive"); }, { when: noDialog });
  shortcuts.bind("shift?+w", () => { setView("workspace"); }, { when: noDialog });
  shortcuts.bind("shift?+b", () => { toggleBacklog(); }, { when: () => inWorkspace() && !(/** @type {HTMLButtonElement} */ (document.getElementById("toggleBacklog"))).disabled });
  shortcuts.bind("shift?+p", () => { jumpToPinnedFeature(); }, { when: inWorkspace });
  shortcuts.bind("shift?+s", () => { toggleStats(); }, { when: inWorkspace });
  shortcuts.bind("shift?+f", () => { app.searchPalette?.open(); }, { when: noDialog });
  for (let digit = 1; digit <= 9; digit++) {
    shortcuts.bind(String(digit), () => {
      const tab = project ? app.domain.visibleTabs(project)[digit - 1] : undefined;
      if (tab) selectTab?.(tab);
    }, { when: noDialog });
  }

  document.getElementById("toggleMetadata").addEventListener("click", event => {
    shown.metadata = !shown.metadata;
    document.body.classList.toggle("show-metadata", shown.metadata);
    (/** @type {HTMLElement} */ (event.currentTarget)).setAttribute("aria-pressed", String(shown.metadata));
    app.layout.equalizeReleaseHeaders();
    app.layout.layout();
  });

  document.getElementById("toggleStats").addEventListener("click", toggleStats);

  /** Shows or hides archived features in the workspace or finished ones in the archive. @param {keyof MDViewOptions} option */
  function toggleViewOption(option) {
    if (!project || !viewOptionsChanged) return;
    closeViewMenu();
    const viewState = captureViewState();
    // Archived cards are added or removed between the regular features. Correcting the scroll offset
    // by how far the first regular feature that starts in view moved keeps the regular features where
    // the user is looking. A card cut off at the left edge only anchors when no card starts in view.
    const visibleLeft = document.getElementById("content").getBoundingClientRect().left;
    const releases = [...document.querySelectorAll(viewSelectors.releases)].map(release => ({ release: /** @type {HTMLElement} */ (release), rect: release.getBoundingClientRect() }));
    const anchor = (releases.find(item => item.rect.left >= visibleLeft - 1) || releases.find(item => item.rect.right > visibleLeft))?.release;
    const anchorLeft = anchor ? anchor.offsetLeft : 0;
    viewOptionsChanged(option, viewState);
    const moved = anchor ? /** @type {HTMLElement | null} */ (document.querySelector(`${viewSelectors.releases}[data-feature="${anchor.dataset.feature}"]`)) : null;
    if (moved) viewState.contentScrollLeft = Math.max(0, viewState.contentScrollLeft + moved.offsetLeft - anchorLeft);
  }

  document.getElementById("toggleArchived").addEventListener("click", () => toggleViewOption("showArchived"));
  document.getElementById("toggleDone").addEventListener("click", () => toggleViewOption("showDone"));
  document.getElementById("toggleClock").addEventListener("click", event => {
    shown.clock = !shown.clock;
    document.getElementById("appClock").hidden = !shown.clock;
    (/** @type {HTMLElement} */ (event.currentTarget)).setAttribute("aria-pressed", String(shown.clock));
  });
  document.getElementById("projectStats").addEventListener("click", event => {
    const menuButton = eventElement(event).closest(".stats-menu-button");
    if (menuButton) {
      event.stopPropagation();
      const menu = requiredClosest(menuButton, ".stats-menu");
      const options = /** @type {HTMLElement} */ (menu.querySelector(".feature-options"));
      const open = options.hidden;
      closeFeatureMenus(menu);
      options.hidden = !open;
      menuButton.setAttribute("aria-expanded", String(open));
      return;
    }
    const action = eventElement(event).closest("[data-stats-action]")?.getAttribute("data-stats-action");
    if (!action) return;
    closeFeatureMenus();
    if (action === "expand") { event.stopPropagation(); statistics.open(); return; }
    app.render.showViewControls({ statsOpen: false });
  });

  document.getElementById("reloadApp").addEventListener("click", () => window.location.reload());
  document.getElementById("saveFile").addEventListener("click", event => {
    const button = /** @type {HTMLButtonElement} */ (event.currentTarget);
    if (!button.classList.contains("conflict")) {
      closeSaveMenu();
      void saveFile();
      return;
    }
    closeViewMenu();
    closeHelp();
    saveMenu.toggle();
  });
  document.getElementById("undoChange").addEventListener("click", () => undo?.());
  document.getElementById("redoChange").addEventListener("click", () => redo?.());
  document.getElementById("reloadExternal").addEventListener("click", () => { void resolveExternalFile("reload"); });
  document.getElementById("overwriteExternal").addEventListener("click", () => { void resolveExternalFile("overwrite"); });
  document.addEventListener("click", event => {
    const target = eventElement(event);
    if (!target.closest(".feature-menu,.stats-menu")) closeFeatureMenus();
    if (!target.closest(".workspace-zoom")) closeWorkspaceZoom();
    if (!target.closest(".release,.card,.archive-feature,.archive-feature-popover,.task-editor-dialog,.feature-editor-dialog,.statistics-dialog,.title-menu,.tab-dialog")) {
      hoveredElement = null;
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    }
  });

  app.interactions = {
    // Reveal helpers the search palette drives. They stay here because this module owns
    // view state, the backlog, and the horizontal scroll arithmetic already.
    navigation: {
      setView,
      centerFeature,
      openBacklog() {
        const backlog = document.getElementById("backlog");
        if (backlog.hidden) toggleBacklog();
      },
      reducedMotion: () => reducedMotion.matches,
      /** @param {MDTab | null} tab */
      selectTab(tab) { if (tab !== activeTab) selectTab?.(tab); }
    },
    setProject,
    invalidateStatistics: statistics.invalidate,
    clearClipboard: clipboard.clear,
    startClock,
    getViewState: captureViewState,
    transferViewState,
    restoreViewState: restoreInteractionState,
    /** @param {(index: number) => void} callback */
    setOpenRecent(callback) { openRecent = callback; },
    /** @param {(index: number) => void} callback */
    setRemoveRecent(callback) { removeRecent = callback; },
    /** @param {() => Promise<void>} callback */
    setOpenFile(callback) { openFile = callback; },
    /** @param {() => Promise<void>} callback */
    setCreateProject(callback) { createProject = callback; },
    /** @param {(width: number) => void} callback */
    setFeatureWidthCommitted(callback) { featureWidthCommitted = callback; },
    /** @param {(option: keyof MDViewOptions, viewState: MDViewState) => void} callback */
    setViewOptionsChanged(callback) { viewOptionsChanged = callback; },
    /** @param {(tab: MDTab | null) => void} callback */
    setSelectTab(callback) { selectTab = callback; },
    viewStateForTab,
    storeTabViewState,
    /** @param {{save: () => Promise<void>, undo: () => void, redo: () => void, reloadExternal: () => Promise<boolean>, overwriteExternal: () => Promise<boolean>}} actions */
    setUndoSystemActions(actions) {
      save = actions.save;
      undo = actions.undo;
      redo = actions.redo;
      reloadExternal = actions.reloadExternal;
      overwriteExternal = actions.overwriteExternal;
    },
    /** @param {import("@zang3th/md-libs/core").history.MDLControlState} state */
    setUndoSystemState(state) {
      controlState = state;
      showSaveState();
      const undoButton = /** @type {HTMLButtonElement} */ (document.getElementById("undoChange"));
      const redoButton = /** @type {HTMLButtonElement} */ (document.getElementById("redoChange"));
      undoButton.disabled = state.undo.disabled;
      redoButton.disabled = state.redo.disabled;
      undoButton.dataset.tooltip = state.undo.label;
      redoButton.dataset.tooltip = state.redo.label;
      if (state.save.status !== "conflict") closeSaveMenu();
    },
    /** Starts or ends the saving state of the save control; it lies over the save status. @param {boolean} active */
    setSaving(active) {
      saving = active;
      showSaveState();
    }
  };
})(window.MDManager);
