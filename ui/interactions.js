import Sortable from "sortablejs/Sortable.min.js";
import { keymap, modal, popover as floating, segmented, sortable } from "@zang3th/md-libs/ui";

window.MDManager = window.MDManager || {};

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
  const tabDialog = /** @type {HTMLDialogElement} */ (byId("tabDialog"));
  /** @type {((first: string, second: string) => string) | null} */
  let tabDialogSubmit = null;
  /** @typedef {{kind: "task", value: MDTask, source: MDTask, expanded: boolean} | {kind: "feature", value: MDFeature, source: MDFeature, taskExpanded: boolean[], noteExpanded: boolean[]}} ClipboardEntry */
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
  /** @type {((changes: MDViewOptions, viewState: MDViewState) => void) | null} */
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
  /** @type {ClipboardEntry[]} */
  let clipboard = [];
  /** @type {HTMLElement[]} */
  let clipboardIndicators = [];
  /** @type {number | null} */
  let clipboardPositionFrame = null;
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
  /** @type {{anchor: HTMLElement, label: HTMLElement} | null} */
  let archiveObjectLabel = null;
  /** @type {number | null} */
  let archiveCrosshairFrame = null;
  /** @type {{timeline: HTMLElement, scroller: HTMLElement, scrollLeft: number, plotLeft: number, plotWidth: number, plotStartDay: number, spanDays: number, readoutWidth: number, minorWidth: number, day: number | null, clientX: number, line: SVGPathElement, readout: HTMLElement, readoutText: Text} | null} */
  let archiveCrosshairState = null;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const clipboardIndicatorTemplate = /** @type {HTMLTemplateElement} */ (document.getElementById("clipboardIndicatorTemplate"));
  const clipboardResizeObserver = new ResizeObserver(scheduleClipboardPosition);
  const clipboardMutationObserver = new MutationObserver(scheduleClipboardPosition);
  let clipboardTracking = false;
  const statisticsDialog = /** @type {HTMLDialogElement} */ (document.getElementById("statisticsDialog"));
  const chartDetails = document.getElementById("chartDetails");
  /** @type {MDStatisticsCharts | null} */
  let statisticsData = null;
  /** @type {Array<{element: Element, kind: "scatter" | "histogram", width: number, height: number}>} */
  let statisticsPlots = [];
  /** @type {Element | null} */
  let chartMark = null;
  /** @type {number | null} */
  let statisticsFrame = null;
  /** @type {number | null} */
  let chartHideTimer = null;
  const statisticsObserver = new ResizeObserver(scheduleStatisticsLayout);

  function hideChartDetails() {
    if (chartHideTimer !== null) window.clearTimeout(chartHideTimer);
    chartHideTimer = null;
    chartMark?.setAttribute("aria-expanded", "false");
    chartMark?.removeAttribute("aria-describedby");
    chartMark = null;
    chartDetails.hidden = true;
  }

  function layoutStatistics() {
    statisticsFrame = null;
    if (!statisticsDialog.open || !statisticsData) return;
    // Read both plots together, then render only the geometries that actually changed.
    const sizes = statisticsPlots.map(plot => ({ plot, width: Math.floor(plot.element.clientWidth), height: Math.floor(plot.element.clientHeight) }));
    const resized = sizes.filter(size => size.width !== size.plot.width || size.height !== size.plot.height);
    if (resized.length) {
      hideChartDetails();
      for (const { plot, width, height } of resized) {
        plot.width = width;
        plot.height = height;
        app.render.statisticsPlot(statisticsData, plot.kind, width, height, plot.element);
      }
      return;
    }
    if (!chartMark || chartDetails.hidden) return;
    const anchor = chartMark.getBoundingClientRect();
    const popup = chartDetails.getBoundingClientRect();
    const bounds = statisticsDialog.getBoundingClientRect();
    const { left, top } = floating.place(anchor, popup, bounds, { side: "right", gap: 10, margin: 12 });
    chartDetails.style.left = `${Math.round(left)}px`;
    chartDetails.style.top = `${Math.round(top)}px`;
    chartDetails.classList.add("is-positioned");
  }

  function scheduleStatisticsLayout() {
    if (statisticsDialog.open && statisticsFrame === null) statisticsFrame = requestAnimationFrame(layoutStatistics);
  }

  /** @param {Element} mark */
  function showChartDetails(mark) {
    if (!statisticsData || !statisticsDialog.open) return;
    if (mark.hasAttribute("data-chart-bin")) {
      hideChartDetails();
      return;
    }
    if (chartHideTimer !== null) window.clearTimeout(chartHideTimer);
    chartHideTimer = null;
    if (chartMark === mark) return;
    hideChartDetails();
    chartMark = mark;
    app.render.chartDetails(statisticsData, mark);
    mark.setAttribute("aria-expanded", "true");
    mark.setAttribute("aria-describedby", "chartDetails");
    chartDetails.classList.remove("is-positioned");
    chartDetails.hidden = false;
    scheduleStatisticsLayout();
  }

  function scheduleChartHide() {
    if (chartHideTimer !== null) window.clearTimeout(chartHideTimer);
    chartHideTimer = window.setTimeout(() => {
      chartHideTimer = null;
      if (chartDetails.matches(":hover") || chartDetails.contains(document.activeElement)) return;
      const focused = document.activeElement?.closest(".chart-mark");
      if (focused) showChartDetails(focused);
      else hideChartDetails();
    }, 120);
  }

  function openStatistics() {
    if (!project || document.body.classList.contains("start-view") || document.body.classList.contains("archive-view-active") || document.querySelector("dialog[open]")) return;
    closeHelp();
    closeViewMenu();
    closeSaveMenu();
    closeWorkspaceZoom();
    hoveredElement = null;
    if (!statisticsData) {
      statisticsData = app.status.charts(app.domain.workspaceFeatures(project, true, activeTab), (/** @type {MDTask} */ task) => app.render.taskContent(task).todos);
      app.render.statistics(project, statisticsData);
      statisticsPlots = Array.from(document.querySelectorAll("#statisticsContent .statistics-plot"), element => ({ element, kind: /** @type {"scatter" | "histogram"} */ (element.dataset.chart), width: 0, height: 0 }));
    }
    statisticsDialog.showModal();
    statisticsDialog.focus({ preventScroll: true });
    for (const plot of statisticsPlots) statisticsObserver.observe(plot.element);
    scheduleStatisticsLayout();
  }

  function invalidateStatistics() {
    if (statisticsDialog.open) statisticsDialog.close();
    hideChartDetails();
    statisticsObserver.disconnect();
    if (statisticsFrame !== null) cancelAnimationFrame(statisticsFrame);
    statisticsFrame = null;
    statisticsData = null;
    statisticsPlots = [];
    document.getElementById("statisticsContent").replaceChildren();
    chartDetails.replaceChildren();
  }

  statisticsDialog.addEventListener("close", () => {
    hideChartDetails();
    statisticsObserver.disconnect();
    if (statisticsFrame !== null) cancelAnimationFrame(statisticsFrame);
    statisticsFrame = null;
    if (!document.body.classList.contains("start-view")) document.querySelector("#projectStats .stats-menu-button")?.focus({ preventScroll: true });
  });
  document.getElementById("closeStatistics").addEventListener("click", () => statisticsDialog.close());
  modal.closeOnBackdrop({ dialog: statisticsDialog, close: () => statisticsDialog.close(), dismiss: "click" });
  statisticsDialog.addEventListener("pointerover", event => {
    const mark = eventElement(event).closest(".chart-mark");
    if (mark) showChartDetails(mark);
    else if (chartDetails.contains(event.target instanceof Node ? event.target : null) && chartHideTimer !== null) {
      window.clearTimeout(chartHideTimer);
      chartHideTimer = null;
    }
  });
  statisticsDialog.addEventListener("pointerout", event => {
    if (eventElement(event).closest(".chart-mark,.chart-details")) scheduleChartHide();
  });
  statisticsDialog.addEventListener("focusin", event => {
    const mark = eventElement(event).closest(".chart-mark");
    if (mark) showChartDetails(mark);
    else if (!chartDetails.contains(event.target instanceof Node ? event.target : null)) hideChartDetails();
  });
  statisticsDialog.addEventListener("keydown", event => {
    if (event.key === "Tab") {
      const first = document.getElementById("closeStatistics");
      const last = !chartDetails.hidden ? chartDetails : statisticsDialog.querySelector(`[data-chart-bin="${(statisticsData?.bins.length || 0) - 1}"]`) || first;
      if ((event.shiftKey && (document.activeElement === first || document.activeElement === statisticsDialog)) || (!event.shiftKey && document.activeElement === last)) {
        event.preventDefault();
        (/** @type {HTMLElement | SVGElement} */ (event.shiftKey ? last : first)).focus({ preventScroll: true });
        return;
      }
    }
    const mark = eventElement(event).closest(".chart-mark");
    if (mark && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      showChartDetails(mark);
    }
  });
  statisticsDialog.addEventListener("scroll", event => {
    if (chartDetails.contains(event.target instanceof Node ? event.target : null)) return;
    const focused = document.activeElement?.closest(".chart-mark");
    if (focused) { showChartDetails(focused); scheduleStatisticsLayout(); }
    else hideChartDetails();
  }, true);

  /** @param {MDViewState} viewState @returns {MDViewState} */
  function copyViewState(viewState) {
    return {
      ...viewState,
      tasks: viewState.tasks.slice(),
      featureNotes: viewState.featureNotes.slice(),
      featureScrolls: viewState.featureScrolls.map(scroll => ({ ...scroll })),
      archivedTasks: (viewState.archivedTasks || []).slice(),
      archivedNotes: (viewState.archivedNotes || []).slice(),
      archivedScrolls: (viewState.archivedScrolls || []).map(scroll => ({ ...scroll }))
    };
  }

  const viewSelectors = app.render.viewSelectors;

  function archivedShown() {
    return document.getElementById("toggleArchived").getAttribute("aria-pressed") === "true";
  }

  /** @param {Element} element */
  function isArchivedCard(element) {
    return Boolean(element.closest(".release.archived"));
  }

  /**
   * Rendered card and note counts of the features before `feature` in a rendered order, which is
   * where the view state of that feature starts.
   * @param {MDFeature[]} features @param {MDFeature} feature
   */
  function viewOffsets(features, feature) {
    let tasks = 0;
    let notes = 0;
    const position = features.indexOf(feature);
    for (const item of features.slice(0, Math.max(0, position))) {
      tasks += item.tasks.filter(task => !task.ignored).length;
      notes += item.notes.length;
    }
    return { tasks, notes, position };
  }

  /** @param {Element | null} featureElement */
  function featureViewEntries(featureElement) {
    return {
      tasks: featureElement ? [...featureElement.querySelectorAll(".card")].map(task => task.getAttribute("aria-expanded") === "true") : [],
      notes: featureElement ? [...featureElement.querySelectorAll(".feature-note")].map(note => note.getAttribute("aria-expanded") === "true") : []
    };
  }

  /**
   * Removes the view state of a rendered feature from the index space it is rendered in.
   * @param {MDViewState} viewState @param {HTMLElement} featureElement
   */
  function removeFeatureViewState(viewState, featureElement) {
    const archived = featureElement.classList.contains("archived");
    const tasks = /** @type {boolean[]} */ (archived ? viewState.archivedTasks : viewState.tasks);
    const notes = /** @type {boolean[]} */ (archived ? viewState.archivedNotes : viewState.featureNotes);
    const scrolls = /** @type {Array<{left: number, top: number}>} */ (archived ? viewState.archivedScrolls : viewState.featureScrolls);
    const firstTask = [...document.querySelectorAll(archived ? viewSelectors.archivedTasks : viewSelectors.tasks)].indexOf(/** @type {Element} */ (featureElement.querySelector(".card")));
    if (firstTask >= 0) tasks.splice(firstTask, featureElement.querySelectorAll(".card").length);
    const firstNote = [...document.querySelectorAll(archived ? viewSelectors.archivedNotes : viewSelectors.notes)].indexOf(/** @type {Element} */ (featureElement.querySelector(".feature-note")));
    if (firstNote >= 0) notes.splice(firstNote, featureElement.querySelectorAll(".feature-note").length);
    const renderedFeatureIndex = [...document.querySelectorAll(archived ? viewSelectors.archivedReleases : viewSelectors.releases)].indexOf(featureElement);
    if (renderedFeatureIndex >= 0) scrolls.splice(renderedFeatureIndex, 1);
  }

  /**
   * Inserts the view state of a feature at its rendered position after an archive or unarchive.
   * @param {MDViewState} viewState @param {MDProject} activeProject @param {MDFeature} feature @param {{tasks: boolean[], notes: boolean[]}} entries
   */
  function insertFeatureViewState(viewState, activeProject, feature, entries) {
    const archived = Boolean(feature.isArchived);
    if (archived && !archivedShown()) return;
    /** @type {MDFeature[]} */
    const rendered = app.domain.workspaceFeatures(activeProject, archived);
    const features = archived ? rendered.filter(item => item.isArchived) : rendered;
    const offsets = viewOffsets(features, feature);
    if (offsets.position < 0) return;
    const taskCount = feature.tasks.filter(task => !task.ignored).length;
    const tasks = entries.tasks.length === taskCount ? entries.tasks : Array.from({ length: taskCount }, () => false);
    const notes = entries.notes.length === feature.notes.length ? entries.notes : feature.notes.map(() => false);
    /** @type {boolean[]} */ (archived ? viewState.archivedTasks : viewState.tasks).splice(offsets.tasks, 0, ...tasks);
    /** @type {boolean[]} */ (archived ? viewState.archivedNotes : viewState.featureNotes).splice(offsets.notes, 0, ...notes);
    /** @type {Array<{left: number, top: number}>} */ (archived ? viewState.archivedScrolls : viewState.featureScrolls).splice(offsets.position, 0, { left: 0, top: 0 });
  }

  /** @param {string} label @param {() => boolean | void} redo @param {() => void} undo @param {MDViewState} beforeViewState @param {MDViewState} afterViewState @param {{render?: boolean}} [options] @param {number} [size] */
  function perform(label, redo, undo, beforeViewState, afterViewState, options, size) {
    return changed?.({ label, redo, undo, beforeViewState, afterViewState, size }, options) || false;
  }

  /**
   * The backlog placeholder has no feature yet: its first task change creates the backlog, and undo removes it again.
   * @param {MDProject} target @param {Element} featureElement @param {(featureIndex: number) => boolean} redo @param {(featureIndex: number) => void} undo
   */
  function featureTaskChange(target, featureElement, redo, undo) {
    const placeholder = !featureElement.hasAttribute("data-feature");
    let featureIndex = Number(featureElement.getAttribute("data-feature"));
    return {
      redo() {
        if (placeholder) featureIndex = app.domain.createBacklog(target);
        return redo(featureIndex);
      },
      undo() {
        undo(featureIndex);
        if (placeholder) app.domain.deleteFeature(target, featureIndex);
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
    document.getElementById("appClock").hidden = document.getElementById("toggleClock").getAttribute("aria-pressed") !== "true";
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
    const reloadButton = document.getElementById("reloadExternal");
    const overwriteButton = document.getElementById("overwriteExternal");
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

  /** @param {ClipboardEntry} entry @returns {HTMLElement | null} */
  function clipboardSourceElement(entry) {
    if (!project) return null;
    if (entry.kind === "feature") {
      const featureIndex = project.features.indexOf(entry.source);
      return featureIndex >= 0 ? /** @type {HTMLElement | null} */ (document.querySelector(`#content > .release[data-feature="${featureIndex}"]`)) : null;
    }
    const source = entry.source;
    const featureIndex = project.features.findIndex(feature => feature.tasks.includes(source));
    const taskIndex = featureIndex >= 0 ? project.features[featureIndex].tasks.indexOf(source) : -1;
    return taskIndex >= 0 ? /** @type {HTMLElement | null} */ (document.querySelector(`.release[data-feature="${featureIndex}"] .card[data-task="${taskIndex}"]`)) : null;
  }

  function positionClipboardIndicators() {
    clipboardPositionFrame = null;
    clipboard.forEach((entry, index) => {
      const sourceElement = clipboardSourceElement(entry);
      const indicator = clipboardIndicators[index];
      if (!indicator) return;
      if (!sourceElement) {
        indicator.hidden = true;
        return;
      }
      const rect = sourceElement.getBoundingClientRect();
      const clippingElement = entry.kind === "task" ? sourceElement.closest(".release-content,.backlog-content") : document.getElementById("content");
      const clippingRect = clippingElement?.getBoundingClientRect();
      const visible = rect.right > 0 && rect.top < window.innerHeight && (!clippingRect || (rect.right >= clippingRect.left && rect.right <= clippingRect.right && rect.top >= clippingRect.top && rect.top <= clippingRect.bottom));
      indicator.hidden = !visible;
      indicator.style.left = `${rect.right}px`;
      indicator.style.top = `${rect.top}px`;
    });
  }

  function scheduleClipboardPosition() {
    if (clipboardPositionFrame !== null) return;
    clipboardPositionFrame = window.requestAnimationFrame(positionClipboardIndicators);
  }

  function startClipboardTracking() {
    if (clipboardTracking) return;
    clipboardTracking = true;
    window.addEventListener("resize", scheduleClipboardPosition);
    document.addEventListener("scroll", scheduleClipboardPosition, true);
    clipboardMutationObserver.observe(/** @type {HTMLElement} */ (document.querySelector(".workspace")), {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["hidden", "aria-expanded"]
    });
  }

  function stopClipboardTracking() {
    if (!clipboardTracking) return;
    clipboardTracking = false;
    window.removeEventListener("resize", scheduleClipboardPosition);
    document.removeEventListener("scroll", scheduleClipboardPosition, true);
    clipboardMutationObserver.disconnect();
    clipboardResizeObserver.disconnect();
    if (clipboardPositionFrame !== null) window.cancelAnimationFrame(clipboardPositionFrame);
    clipboardPositionFrame = null;
  }

  function placeClipboardIndicators() {
    document.querySelectorAll(".clipboard-source").forEach(element => element.classList.remove("clipboard-source"));
    clipboardIndicators.forEach(indicator => indicator.remove());
    clipboardResizeObserver.disconnect();
    const indicatorTemplate = /** @type {HTMLElement} */ (clipboardIndicatorTemplate.content.firstElementChild);
    clipboardIndicators = clipboard.map(entry => {
      const indicator = /** @type {HTMLElement} */ (indicatorTemplate.cloneNode(true));
      indicator.hidden = true;
      const sourceElement = clipboardSourceElement(entry);
      sourceElement?.classList.add("clipboard-source");
      if (sourceElement) {
        clipboardResizeObserver.observe(sourceElement);
        const layoutContainer = sourceElement.closest(".board,.release-content,.backlog-content");
        if (layoutContainer) clipboardResizeObserver.observe(layoutContainer);
      }
      document.body.append(indicator);
      return indicator;
    });
    positionClipboardIndicators();
  }

  /** @param {ClipboardEntry[]} value */
  function setClipboard(value) {
    clipboard = value;
    if (clipboard.length) startClipboardTracking();
    else stopClipboardTracking();
    placeClipboardIndicators();
    markClipboardTabs();
  }

  /** Marks the title and the switcher entries when copied content comes from another tab. */
  function markClipboardTabs() {
    const activeProject = project;
    const tabs = new Set(activeProject ? clipboard.map(entry => entry.kind === "feature" ? entry.source.tab : activeProject.features.find(feature => feature.tasks.includes(entry.source))?.tab).filter(tab => tab && tab !== activeTab) : []);
    // The markers are SVG elements, which only know hidden as an attribute.
    document.querySelector("#tabSwitcherButton .tab-clipboard-marker")?.toggleAttribute("hidden", !tabs.size);
    tabSwitcher.querySelectorAll(".tab-entry").forEach(entry => {
      entry.querySelector(".tab-clipboard-marker")?.toggleAttribute("hidden", !tabs.has(activeProject?.tabs[Number(/** @type {HTMLElement} */ (entry).dataset.tab)]));
    });
  }

  /** @param {HTMLElement} element */
  function copyFeedback(element) {
    element.classList.remove("copy-feedback");
    void element.offsetWidth;
    element.classList.add("copy-feedback");
    window.setTimeout(() => element.classList.remove("copy-feedback"), 300);
  }

  /** @param {Element} target @returns {HTMLElement | null} */
  function hoveredCopyTarget(target) {
    const taskHeader = target.closest(".card-header");
    if (taskHeader) return requiredClosest(taskHeader, ".card");
    const featureHeader = target.closest("#content > .release > .release-header");
    return featureHeader ? requiredClosest(featureHeader, ".release") : null;
  }

  /** @param {boolean} [additive] */
  function copyHovered(additive = false) {
    if (!project || !hoveredElement?.isConnected) return false;
    const taskElement = hoveredElement.matches(".card") ? hoveredElement : null;
    if (taskElement) {
      const featureElement = requiredClosest(taskElement, ".release");
      const task = project.features[Number(featureElement.dataset.feature)]?.tasks[Number(taskElement.dataset.task)];
      if (!task) return false;
      if (additive && clipboard[0]?.kind === "task") {
        const existing = clipboard.findIndex(entry => entry.source === task);
        if (existing >= 0) {
          setClipboard(clipboard.filter((_, index) => index !== existing));
          app.notifications.show("info", "Task removed", [{ value: task.title }, " removed from clipboard."]);
          return true;
        }
        setClipboard([...clipboard, { kind: "task", value: app.domain.copyTask(task), source: task, expanded: taskElement.getAttribute("aria-expanded") === "true" }]);
      } else setClipboard([{ kind: "task", value: app.domain.copyTask(task), source: task, expanded: taskElement.getAttribute("aria-expanded") === "true" }]);
      copyFeedback(taskElement);
      app.notifications.show("info", "Task copied", [{ value: task.title }, " copied to clipboard."]);
      return true;
    }
    if (!hoveredElement.matches("#content > .release")) return false;
    const feature = project.features[Number(hoveredElement.dataset.feature)];
    if (!feature || feature.isBacklog) return false;
    const taskExpanded = [...hoveredElement.querySelectorAll(".card")].map(task => task.getAttribute("aria-expanded") === "true");
    const noteExpanded = [...hoveredElement.querySelectorAll(".feature-note")].map(note => note.getAttribute("aria-expanded") === "true");
    if (additive && clipboard[0]?.kind === "feature") {
      const existing = clipboard.findIndex(entry => entry.source === feature);
      if (existing >= 0) {
        setClipboard(clipboard.filter((_, index) => index !== existing));
        app.notifications.show("info", "Feature removed", [{ value: feature.title }, " removed from clipboard."]);
        return true;
      }
      setClipboard([...clipboard, { kind: "feature", value: app.domain.copyFeature(feature), source: feature, taskExpanded, noteExpanded }]);
    } else setClipboard([{ kind: "feature", value: app.domain.copyFeature(feature), source: feature, taskExpanded, noteExpanded }]);
    copyFeedback(hoveredElement);
    app.notifications.show("info", "Feature copied", [{ value: feature.title }, " copied to clipboard."]);
    return true;
  }

  /**
   * File index for a pasted feature: directly before its visible right neighbor, otherwise directly after
   * its visible left neighbor, so hidden features in between keep their order. Shown archived cards count
   * as neighbors. Without visible features it goes to the end, before the backlog.
   * @param {{x: number, y: number}} position
   */
  function featureInsertionIndex(position) {
    const features = /** @type {HTMLElement[]} */ ([...document.querySelectorAll("#content > .release")]);
    if (!features.length) return project ? app.domain.tabRange(project, activeTab).end : 0;
    const pointed = document.elementFromPoint(position.x, position.y)?.closest(".release");
    const direct = pointed?.parentElement?.id === "content" ? pointed : null;
    const target = direct || features.reduce((nearest, feature) => {
      const rect = feature.getBoundingClientRect();
      const dx = Math.max(rect.left - position.x, 0, position.x - rect.right);
      const dy = Math.max(rect.top - position.y, 0, position.y - rect.bottom);
      const distance = dx * dx + dy * dy;
      return distance < nearest.distance ? { feature, distance } : nearest;
    }, { feature: features[0], distance: Number.POSITIVE_INFINITY }).feature;
    const rect = target.getBoundingClientRect();
    if (position.x < rect.left + rect.width / 2) return Number(target.dataset.feature);
    const next = features[features.indexOf(/** @type {HTMLElement} */ (target)) + 1];
    return next ? Number(next.dataset.feature) : Number(target.dataset.feature) + 1;
  }

  /** @param {HTMLElement} featureElement @param {HTMLElement | null} beforeCard */
  function taskViewIndex(featureElement, beforeCard) {
    const allCards = [...document.querySelectorAll(viewSelectors.tasks)];
    if (beforeCard) return allCards.indexOf(beforeCard);
    const featureCards = [...featureElement.querySelectorAll(".card")];
    if (featureCards.length) return allCards.indexOf(featureCards[featureCards.length - 1]) + 1;
    const releases = [...document.querySelectorAll(`${viewSelectors.releases}, #backlog.release`)];
    const featurePosition = releases.indexOf(featureElement);
    const nextCard = releases.slice(featurePosition + 1).map(release => release.querySelector(".card")).find(Boolean);
    return nextCard ? allCards.indexOf(nextCard) : allCards.length;
  }

  /** @param {{x: number, y: number}} position */
  function pasteAt(position) {
    if (!project || !clipboard.length || !canAddFeatures()) return false;
    const beforeViewState = captureViewState();
    const viewState = copyViewState(beforeViewState);
    if (clipboard[0].kind === "feature") {
      const entries = /** @type {Array<Extract<ClipboardEntry, {kind: "feature"}>>} */ (clipboard);
      const index = featureInsertionIndex(position);
      const taskIndex = document.querySelectorAll(`${viewSelectors.releases} .card`).length;
      const targetFeature = [...document.querySelectorAll(viewSelectors.releases)].find(feature => Number(feature.dataset.feature) >= index);
      const firstTargetTask = targetFeature?.querySelector(".card");
      const viewIndex = firstTargetTask ? [...document.querySelectorAll(viewSelectors.tasks)].indexOf(firstTargetTask) : taskIndex;
      viewState.tasks.splice(viewIndex, 0, ...entries.flatMap(entry => entry.taskExpanded));
      const regularFeatures = [...document.querySelectorAll(viewSelectors.releases)];
      const targetPosition = targetFeature ? regularFeatures.indexOf(targetFeature) : regularFeatures.length;
      const firstTargetNote = regularFeatures.slice(targetPosition).map(feature => feature.querySelector(".feature-note")).find(Boolean);
      const noteIndex = firstTargetNote ? [...document.querySelectorAll(viewSelectors.notes)].indexOf(firstTargetNote) : document.querySelectorAll(`${viewSelectors.releases} .feature-note`).length;
      viewState.featureNotes.splice(noteIndex, 0, ...entries.flatMap(entry => entry.noteExpanded));
      viewState.featureScrolls.splice(targetPosition, 0, ...entries.map(() => ({ left: 0, top: 0 })));
      const tab = activeTab;
      const redo = () => {
        entries.forEach((entry, offset) => {
          entry.value.tab = tab;
          app.domain.insertFeature(project, index + offset, entry.value);
        });
        return true;
      };
      const undoAction = () => {
        for (let offset = entries.length - 1; offset >= 0; offset -= 1) app.domain.deleteFeature(project, index + offset);
      };
      const size = entries.reduce((total, entry) => total + entry.value.title.length + entry.value.headerLines.join("\n").length + entry.value.tasks.reduce((sum, task) => sum + task.title.length + task.lines.join("\n").length, 0), 0);
      if (!perform(entries.length === 1 ? "Feature pasted" : "Features pasted", redo, undoAction, beforeViewState, viewState, undefined, size)) return false;
      setClipboard([]);
      hoveredElement = null;
      window.requestAnimationFrame(() => {
        for (let offset = 0; offset < entries.length; offset += 1) {
          const inserted = document.querySelector(`#content > .release[data-feature="${index + offset}"]`);
          if (inserted) animate(/** @type {HTMLElement} */ (inserted), [{ opacity: 0, transform: "scale(.98)" }, { opacity: 1, transform: "scale(1)" }], { duration: 180, easing: "cubic-bezier(.2,.8,.2,1)" });
        }
      });
      return true;
    }

    const entries = /** @type {Array<Extract<ClipboardEntry, {kind: "task"}>>} */ (clipboard);
    const pointed = document.elementFromPoint(position.x, position.y);
    const featureElement = pointed?.closest(".release");
    if (!featureElement || featureElement.classList.contains("archived")) return false;
    const featureIndex = Number(featureElement.dataset.feature);
    const board = featureElement.querySelector(".board");
    if (!board || featureElement.hasAttribute("data-feature") && !project.features[featureIndex]) return false;
    const cards = [...board.querySelectorAll(":scope > .card")];
    const beforeCard = /** @type {HTMLElement | null} */ (cards.find(card => {
      const rect = card.getBoundingClientRect();
      return position.y < rect.top + rect.height / 2;
    }) || null);
    const taskIndex = beforeCard ? Number(beforeCard.dataset.task) : project.features[featureIndex]?.tasks.length || 0;
    viewState.tasks.splice(taskViewIndex(/** @type {HTMLElement} */ (featureElement), beforeCard), 0, ...entries.map(entry => entry.expanded));
    const activeProject = project;
    const change = featureTaskChange(activeProject, featureElement, targetFeature => {
      entries.forEach((entry, offset) => app.domain.insertTask(activeProject, targetFeature, taskIndex + offset, entry.value));
      return true;
    }, targetFeature => {
      for (let offset = entries.length - 1; offset >= 0; offset -= 1) app.domain.deleteTask(activeProject, targetFeature, taskIndex + offset);
    });
    const size = entries.reduce((total, entry) => total + entry.value.title.length + entry.value.lines.join("\n").length, 0);
    if (!perform(entries.length === 1 ? "Task pasted" : "Tasks pasted", change.redo, change.undo, beforeViewState, viewState, undefined, size)) return false;
    setClipboard([]);
    hoveredElement = null;
    window.requestAnimationFrame(() => {
      for (let offset = 0; offset < entries.length; offset += 1) {
        const inserted = document.querySelector(`.release[data-feature="${featureIndex}"] .card[data-task="${taskIndex + offset}"]`);
        if (inserted) animate(/** @type {HTMLElement} */ (inserted), [{ opacity: 0, transform: "translateY(5px) scale(.98)" }, { opacity: 1, transform: "none" }], { duration: 180, easing: "cubic-bezier(.2,.8,.2,1)" });
      }
    });
    return true;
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
    hideArchiveCrosshair();
    hideArchiveObjectLabel();
    const archiveActive = view === "archive";
    const content = document.getElementById("content");
    const archive = document.getElementById("archive");
    document.body.classList.toggle("archive-view-active", archiveActive);
    content.hidden = archiveActive;
    archive.hidden = !archiveActive;
    segmented.select({ buttons: [byId("showWorkspaceView"), byId("showArchiveView")], selected: archiveActive ? 1 : 0 });
    document.getElementById("addFeature").hidden = archiveActive;
    document.getElementById("workspaceZoom").hidden = archiveActive;
    const backlogButton = document.getElementById("toggleBacklog");
    const metadataButton = document.getElementById("toggleMetadata");
    const statsButton = document.getElementById("toggleStats");
    backlogButton.hidden = archiveActive;
    metadataButton.hidden = archiveActive;
    statsButton.hidden = archiveActive;
    document.getElementById("toggleArchived").hidden = archiveActive;
    document.getElementById("toggleDone").hidden = !archiveActive;
    if (archiveActive) {
      closeWorkspaceZoom();
      const backlog = document.getElementById("backlog");
      backlog.hidden = true;
      document.body.classList.add("hide-stats");
    } else {
      closeArchiveFeaturePopover();
      const backlog = document.getElementById("backlog");
      backlog.hidden = backlogButton.disabled || backlogButton.getAttribute("aria-pressed") !== "true";
      document.body.classList.toggle("hide-stats", statsButton.getAttribute("aria-pressed") !== "true");
    }
    closeViewMenu();
    connectSortable();
    app.layout.layout();
  }

  function positionArchivePopover() {
    archivePopoverFrame = null;
    positionArchiveObjectLabel();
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

  function hideArchiveObjectLabel() {
    if (archiveObjectLabel) {
      const label = archiveObjectLabel.label;
      label.classList.remove("is-positioned");
      label.style.removeProperty("--archive-object-left");
      label.style.removeProperty("--archive-object-top");
      label.style.removeProperty("--archive-object-width");
      label.style.removeProperty("--archive-object-height");
    }
    archiveObjectLabel = null;
  }

  function positionArchiveObjectLabel() {
    const current = archiveObjectLabel;
    if (!current) return;
    if (!current.anchor.isConnected || !current.anchor.matches(":hover")) { hideArchiveObjectLabel(); return; }
    const anchor = current.anchor.getBoundingClientRect();
    const plot = current.anchor.closest(".archive-swimlane-plot").getBoundingClientRect();
    const frozen = current.anchor.closest(".archive-swimlane-row").querySelector(".archive-swimlane-label").getBoundingClientRect();
    const axisBottom = document.querySelector("#archive .archive-date-axis").getBoundingClientRect().bottom;
    const grouped = current.anchor.classList.contains("archive-collision-group");
    const left = Math.max(plot.left, frozen.right + 4);
    const right = Math.min(plot.right + 8, window.innerWidth - 12);
    if (right <= left || anchor.bottom <= axisBottom || anchor.top >= window.innerHeight - 12) { hideArchiveObjectLabel(); return; }
    const available = right - left;
    const label = current.label.getBoundingClientRect();
    const width = Math.min(label.width, available);
    const center = Math.max(left + width / 2, Math.min(right - width / 2, anchor.left + anchor.width / 2));
    const height = Math.min(label.height, window.innerHeight - axisBottom - 24);
    let top = anchor.top - height - 8;
    if (frozen.top <= axisBottom + .01 || top < axisBottom + 6) top = anchor.bottom + 8;
    if (grouped) top = Math.max(axisBottom + 6, Math.min(top, window.innerHeight - height - 12));
    current.label.style.setProperty("--archive-object-left", `${grouped ? center : center - anchor.left}px`);
    current.label.style.setProperty("--archive-object-top", `${grouped ? top : top - anchor.top}px`);
    current.label.style.setProperty("--archive-object-width", `${available}px`);
    current.label.style.setProperty("--archive-object-height", `${Math.max(0, window.innerHeight - top - 12)}px`);
    current.label.classList.add("is-positioned");
  }

  /** @param {PointerEvent} event */
  function moveArchiveObjectLabel(event) {
    const anchor = /** @type {HTMLElement | null} */ (eventElement(event).closest(".archive-active-segment,.archive-pause-segment,.archive-date-point"));
    if (archiveObjectLabel?.anchor === anchor) return;
    hideArchiveObjectLabel();
    if (anchor?.matches(".archive-date-point:not(.archive-collision-group)")) return;
    const label = /** @type {HTMLElement | null} */ (anchor?.querySelector(".archive-object-label"));
    if (!anchor || !label) return;
    archiveObjectLabel = { anchor, label };
    scheduleArchivePopoverPosition();
  }

  function hideArchiveCrosshair() {
    if (archiveCrosshairFrame !== null) cancelAnimationFrame(archiveCrosshairFrame);
    archiveCrosshairFrame = null;
    archiveCrosshairState?.timeline.classList.remove("archive-crosshair-active");
    archiveCrosshairState = null;
  }

  function updateArchiveCrosshair() {
    archiveCrosshairFrame = null;
    const state = archiveCrosshairState;
    if (!state?.timeline.isConnected || !state.plotWidth || !state.spanDays) {
      hideArchiveCrosshair();
      return;
    }
    const position = Math.max(0, Math.min(state.plotWidth, state.clientX - state.plotLeft));
    const lastDay = state.plotStartDay + state.spanDays - 1;
    const day = Math.max(state.plotStartDay, Math.min(lastDay, Math.round(state.plotStartDay + position / state.plotWidth * state.spanDays)));
    if (state.day === day) return;
    state.day = day;
    const gridLine = app.layout.archiveGridLine(state.timeline, day);
    const lineX = gridLine?.x ?? (day - state.plotStartDay) / state.spanDays * state.plotWidth;
    const lineWidth = gridLine?.width ?? state.minorWidth;
    const badgeInset = state.readoutWidth / 2 + 4;
    const badgeX = Math.max(badgeInset, Math.min(lineX, state.plotWidth - badgeInset));
    state.line.setAttribute("d", `M${lineX} 0V100`);
    const strokeWidth = `${lineWidth}px`;
    if (state.line.style.strokeWidth !== strokeWidth) state.line.style.strokeWidth = strokeWidth;
    state.readout.style.transform = `translate3d(${badgeX}px,0,0) translateX(-50%)`;
    state.readoutText.data = app.archive.dayLabel(day);
    if (!state.timeline.classList.contains("archive-crosshair-active")) state.timeline.classList.add("archive-crosshair-active");
  }

  /** @param {PointerEvent} event */
  function moveArchiveCrosshair(event) {
    if (event.pointerType !== "mouse") {
      hideArchiveCrosshair();
      return;
    }
    const plot = /** @type {HTMLElement | null} */ (eventElement(event).closest(".archive-swimlane-plot"));
    const rows = /** @type {HTMLElement | null} */ (plot?.closest(".archive-swimlane-rows"));
    const timeline = /** @type {HTMLElement | null} */ (rows?.closest(".archive-date-timeline"));
    const scroller = /** @type {HTMLElement | null} */ (timeline?.closest(".archive-content"));
    if (!plot || !rows || !timeline || !scroller) {
      hideArchiveCrosshair();
      return;
    }
    if (archiveCrosshairState?.timeline !== timeline) {
      const axis = /** @type {HTMLElement | null} */ (timeline.querySelector(".archive-date-axis"));
      const line = /** @type {SVGPathElement | null} */ (rows.querySelector(".archive-crosshair-line"));
      const readout = /** @type {HTMLElement | null} */ (axis?.querySelector(".archive-crosshair-readout"));
      const plotStartDay = Number(axis?.dataset.archivePlotStart);
      const spanDays = Number(axis?.dataset.archivePlotSpan);
      const bounds = plot.getBoundingClientRect();
      if (!line || !readout || !Number.isFinite(plotStartDay) || !(spanDays > 0) || !bounds.width) {
        hideArchiveCrosshair();
        return;
      }
      // Replacing the badge's child nodes invalidates relational styles throughout the archive.
      // Keep one text node and update its data when the selected day changes.
      const readoutText = readout.firstChild instanceof Text ? readout.firstChild : document.createTextNode("");
      if (!readoutText.parentNode) readout.append(readoutText);
      archiveCrosshairState = {
        timeline,
        scroller,
        scrollLeft: scroller.scrollLeft,
        plotLeft: bounds.left,
        plotWidth: bounds.width,
        plotStartDay,
        spanDays,
        readoutWidth: readout.offsetWidth,
        minorWidth: parseFloat(getComputedStyle(timeline).getPropertyValue("--archive-grid-minor-width")),
        day: null,
        clientX: event.clientX,
        line,
        readout,
        readoutText
      };
    } else archiveCrosshairState.clientX = event.clientX;
    if (archiveCrosshairFrame === null) archiveCrosshairFrame = requestAnimationFrame(updateArchiveCrosshair);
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

  /** @returns {MDViewState} */
  function captureViewState() {
    const content = document.getElementById("content");
    const archive = document.getElementById("archive");
    const archiveContent = archive.querySelector(".archive-content");
    const archivePopover = /** @type {HTMLElement | null} */ (archive.querySelector(".archive-feature-popover:not([hidden])"));
    const archiveOpenFeature = archivePopover ? Number(archivePopover.dataset.feature) : null;
    const backlog = document.getElementById("backlog");
    const backlogContent = backlog.querySelector(".backlog-content");
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const feature = active?.closest(".release");
    const task = active?.closest(".card");
    const todo = active?.closest(".todo-item");
    const controlClass = active?.matches(".checkbox") ? ".checkbox" : active?.matches(".edit-btn") ? ".edit-btn" : active?.matches(".delete-btn") ? ".delete-btn" : active?.matches(".add-task-btn") ? ".add-task-btn" : "";
    const focusSelector = feature ? `.release[data-feature="${feature.dataset.feature}"]${task ? ` .card[data-task="${task.dataset.task}"]` : ""}${todo ? ` .todo-item[data-line="${todo.dataset.line}"]` : ""}${controlClass}` : undefined;
    return {
      tasks: [...document.querySelectorAll(viewSelectors.tasks)].map(task => task.getAttribute("aria-expanded") === "true"),
      featureNotes: [...document.querySelectorAll(viewSelectors.notes)].map(note => note.getAttribute("aria-expanded") === "true"),
      archivedTasks: [...document.querySelectorAll(viewSelectors.archivedTasks)].map(task => task.getAttribute("aria-expanded") === "true"),
      archivedNotes: [...document.querySelectorAll(viewSelectors.archivedNotes)].map(note => note.getAttribute("aria-expanded") === "true"),
      view: document.body.classList.contains("archive-view-active") ? "archive" : "workspace",
      archiveOpenFeature: Number.isFinite(archiveOpenFeature) ? archiveOpenFeature : null,
      backlogOpen: document.getElementById("toggleBacklog").getAttribute("aria-pressed") === "true",
      statsOpen: document.getElementById("toggleStats").getAttribute("aria-pressed") === "true",
      contentScrollLeft: content.scrollLeft,
      contentScrollTop: content.scrollTop,
      featureScrolls: [...document.querySelectorAll(`${viewSelectors.releases} > .release-content`)].map(featureContent => ({ left: featureContent.scrollLeft, top: featureContent.scrollTop })),
      archivedScrolls: [...document.querySelectorAll(`${viewSelectors.archivedReleases} > .release-content`)].map(featureContent => ({ left: featureContent.scrollLeft, top: featureContent.scrollTop })),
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
    document.querySelectorAll(`${viewSelectors.releases} > .release-content`).forEach((featureContent, index) => {
      featureContent.scrollLeft = viewState.featureScrolls[index]?.left || 0;
      featureContent.scrollTop = viewState.featureScrolls[index]?.top || 0;
    });
    document.querySelectorAll(`${viewSelectors.archivedReleases} > .release-content`).forEach((featureContent, index) => {
      featureContent.scrollLeft = viewState.archivedScrolls?.[index]?.left || 0;
      featureContent.scrollTop = viewState.archivedScrolls?.[index]?.top || 0;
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
      if (viewState.archiveOpenFeature === null) {
        // The render replaced the node the popover was anchored to. Clearing it here keeps the
        // module from holding a detached element until the next time the popover is used.
        closeArchiveFeaturePopover();
      } else {
        const anchor = document.querySelector(`#archive .archive-feature[data-feature="${viewState.archiveOpenFeature}"] .archive-feature-toggle`);
        if (anchor instanceof HTMLElement) openArchiveFeaturePopover(anchor, false);
      }
      if (viewState.focusSelector) {
        const target = document.querySelector(viewState.focusSelector);
        if (target instanceof HTMLElement) target.focus({ preventScroll: true });
      }
    });
  }

  function toggleBacklog() {
    if (document.body.classList.contains("archive-view-active")) return;
    const backlog = document.getElementById("backlog");
    const button = document.getElementById("toggleBacklog");
    if (button.disabled) return;
    closeViewMenu();
    const open = backlog.hidden;
    backlog.hidden = !open;
    button.setAttribute("aria-pressed", String(open));
    if (open) app.layout.fitTitles(backlog.querySelectorAll(".backlog-title, .card-title"));
    app.layout.contentOverflowChanged();
  }

  function toggleStats() {
    if (document.body.classList.contains("archive-view-active")) return;
    const active = document.body.classList.toggle("hide-stats") === false;
    document.getElementById("toggleStats").setAttribute("aria-pressed", String(active));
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
    if (!project || document.body.classList.contains("archive-view-active")) return;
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
        if (!project) return;
        if (event.oldIndex === event.newIndex) { dragViewState = null; return; }
        const fromIndex = Number(event.item.dataset.feature);
        const next = event.item.nextElementSibling;
        const previous = event.item.previousElementSibling;
        const toIndex = sortable.dropIndex({ fromIndex, next: next ? Number(next.dataset.feature) : null, previous: previous ? Number(previous.dataset.feature) : null, fallback: fromIndex, sameList: true });
        const beforeViewState = dragViewState || captureViewState();
        const afterViewState = captureViewState();
        dragViewState = null;
        perform("Feature moved", () => app.domain.moveFeature(project, fromIndex, toIndex), () => { app.domain.moveFeature(project, toIndex, fromIndex); }, beforeViewState, afterViewState);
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
          const change = featureTaskChange(activeProject, event.to.closest(".release"), targetFeature => app.domain.moveTask(activeProject, fromFeature, fromIndex, targetFeature, toIndex), targetFeature => { app.domain.moveTask(activeProject, targetFeature, toIndex, fromFeature, fromIndex); });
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
              source.lines = sourceAfter.slice();
              if (target !== source) target.lines = targetAfter.slice();
              return true;
            }
            app.domain.moveTodo(project, fromFeatureIndex, fromTaskIndex, Number(event.item.dataset.line), toFeatureIndex, toTaskIndex, Number(event.to.dataset.anchorLine), nextLine, previousLine);
            sourceAfter = source.lines.slice();
            targetAfter = target === source ? sourceAfter : target.lines.slice();
            return sourceBefore.join("\n") !== sourceAfter.join("\n") || targetBefore.join("\n") !== targetAfter.join("\n");
          };
          const undoAction = () => {
            source.lines = sourceBefore.slice();
            if (target !== source) target.lines = targetBefore.slice();
          };
          const beforeViewState = dragViewState || captureViewState();
          const afterViewState = captureViewState();
          if (toTask.classList.contains("bodyless-task") && toTask.getAttribute("aria-expanded") !== "true") {
            const targetViewIndex = [...document.querySelectorAll(viewSelectors.tasks)].indexOf(toTask);
            if (targetViewIndex >= 0) afterViewState.tasks[targetViewIndex] = true;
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
    invalidateStatistics();
    hoveredElement = null;
    hideArchiveCrosshair();
    hideArchiveObjectLabel();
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
    placeClipboardIndicators();
    markClipboardTabs();
  }

  /** @param {Event} event @returns {Element} */
  function eventElement(event) {
    return /** @type {Element} */ (event.target);
  }

  /** @param {Element} element @param {string} selector @returns {HTMLElement} */
  function requiredClosest(element, selector) {
    return /** @type {HTMLElement} */ (element.closest(selector));
  }

  /** @param {MDProject} activeProject @param {number} featureIndex @param {boolean} animated */
  async function archiveFeatureWithViewState(activeProject, featureIndex, animated) {
    const feature = activeProject.features[featureIndex];
    if (!app.domain.canArchiveFeature(feature)) {
      app.notifications.show("warning", "Feature not archived", [{ value: feature.title }, " is not 100% complete."]);
      return;
    }
    const pinned = Boolean(feature.isPinned);
    const featureElement = /** @type {HTMLElement | null} */ (document.querySelector(`${viewSelectors.releases}[data-feature="${featureIndex}"]`));
    const beforeViewState = captureViewState();
    const afterViewState = copyViewState(beforeViewState);
    const openArchiveFeature = beforeViewState.archiveOpenFeature === null ? null : activeProject.features[beforeViewState.archiveOpenFeature] || null;
    const entries = featureViewEntries(featureElement);
    if (featureElement) removeFeatureViewState(afterViewState, featureElement);
    const base = copyViewState(afterViewState);
    if (animated && featureElement) await animateRemoval(featureElement);
    const archived = perform("Feature archived", () => {
      const result = app.domain.archiveFeature(activeProject, activeProject.features.indexOf(feature));
      const openFeatureIndex = openArchiveFeature ? activeProject.features.indexOf(openArchiveFeature) : -1;
      afterViewState.archiveOpenFeature = openFeatureIndex >= 0 ? openFeatureIndex : null;
      afterViewState.archivedTasks = (base.archivedTasks || []).slice();
      afterViewState.archivedNotes = (base.archivedNotes || []).slice();
      afterViewState.archivedScrolls = (base.archivedScrolls || []).map(scroll => ({ ...scroll }));
      if (result) insertFeatureViewState(afterViewState, activeProject, feature, entries);
      return result;
    }, () => {
      app.domain.restoreArchivedFeature(activeProject, feature, pinned);
    }, beforeViewState, afterViewState, undefined, 1);
    if (archived) app.notifications.show("info", "Feature archived", [{ value: feature.title }, " archived."]);
  }

  /** @param {MDProject} activeProject @param {number} featureIndex @param {boolean} animated */
  async function unarchiveFeatureWithViewState(activeProject, featureIndex, animated) {
    const feature = activeProject.features[featureIndex];
    if (!feature?.isArchived) return;
    const featureElement = /** @type {HTMLElement | null} */ (document.querySelector(`${viewSelectors.archivedReleases}[data-feature="${featureIndex}"]`));
    const beforeViewState = captureViewState();
    const afterViewState = copyViewState(beforeViewState);
    afterViewState.archiveOpenFeature = null;
    const entries = featureViewEntries(featureElement);
    if (featureElement) removeFeatureViewState(afterViewState, featureElement);
    const base = copyViewState(afterViewState);
    if (animated && featureElement) await animateRemoval(featureElement);
    const unarchived = perform("Feature unarchived", () => {
      const result = app.domain.unarchiveFeature(activeProject, activeProject.features.indexOf(feature));
      afterViewState.tasks = base.tasks.slice();
      afterViewState.featureNotes = base.featureNotes.slice();
      afterViewState.featureScrolls = base.featureScrolls.map(scroll => ({ ...scroll }));
      if (result) insertFeatureViewState(afterViewState, activeProject, feature, entries);
      return result;
    }, () => {
      app.domain.archiveFeature(activeProject, activeProject.features.indexOf(feature));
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

    const removeRecentButton = eventElement(event).closest(".recent-delete");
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
      const featureIndex = Number(featureElement.dataset.feature);
      if (pendingFeatureAction.dataset.featureAction === "archive") {
        await archiveFeatureWithViewState(activeProject, featureIndex, true);
      } else if (pendingFeatureAction.dataset.featureAction === "unarchive") {
        await unarchiveFeatureWithViewState(activeProject, featureIndex, true);
      } else if (pendingFeatureAction.dataset.featureAction === "pin") {
        const pinned = Boolean(activeProject.features[featureIndex].isPinned);
        const pinnedBefore = activeProject.features.map(feature => Boolean(feature.isPinned));
        const viewState = captureViewState();
        perform(pinned ? "Feature unpinned" : "Feature pinned", () => app.domain.setFeaturePinned(activeProject, featureIndex, !pinned), () => {
          activeProject.features.forEach((feature, index) => { feature.isPinned = pinnedBefore[index]; });
        }, viewState, viewState, undefined, 1);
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
        const taskIndex = feature.tasks.length;
        const afterViewState = copyViewState(beforeViewState);
        const featureCards = [...featureElement.querySelectorAll(".card")];
        const viewIndex = featureCards.length ? [...document.querySelectorAll(viewSelectors.tasks)].indexOf(/** @type {Element} */ (featureCards.at(-1))) + 1 : taskViewIndex(featureElement, null);
        // A new task with ToDos opens right away.
        afterViewState.tasks.splice(viewIndex, 0, app.markdown.taskContent(task).todos.length > 0);
        const change = featureTaskChange(activeProject, featureElement, featureIndex => app.domain.insertTask(activeProject, featureIndex, taskIndex, task), featureIndex => { app.domain.deleteTask(activeProject, featureIndex, taskIndex); });
        perform("Task added", change.redo, change.undo, beforeViewState, afterViewState, undefined, task.title.length + task.lines.join("\n").length);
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
          if (project !== activeProject || activeProject.features[featureIndex] !== feature) return;
          const after = app.markdown.composeFeatureMetadata(draft);
          perform("Feature edited", () => app.domain.updateFeature(activeProject, featureIndex, draft.title, after), () => { app.domain.updateFeature(activeProject, featureIndex, before.title, before); }, viewState, viewState, undefined, before.headerLines.join("\n").length + draft.metadata.length);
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
          if (project !== activeProject || activeProject.features[featureIndex]?.tasks[taskIndex] !== task) return;
          const after = { title: draft.title, lines: draft.lines.slice() };
          perform("Task edited", () => app.domain.updateTask(activeProject, featureIndex, taskIndex, after), () => { app.domain.updateTask(activeProject, featureIndex, taskIndex, before); }, viewState, viewState, undefined, before.title.length + before.lines.join("\n").length + after.title.length + after.lines.join("\n").length);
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

    const deleteButton = eventElement(event).closest("[data-delete]");
    if (deleteButton) {
      event.stopPropagation();
      closeFeatureMenus();
      const featureElement = requiredClosest(deleteButton, ".release");
      const featureIndex = Number(featureElement.dataset.feature);
      const beforeViewState = captureViewState();
      const viewState = copyViewState(beforeViewState);
      const removedElement = requiredClosest(deleteButton, ".todo-item, .card, .release");
      deleteButton.disabled = true;
      await animateRemoval(removedElement);
      if (deleteButton.dataset.delete === "feature") {
        removeFeatureViewState(viewState, featureElement);
        const feature = project.features[featureIndex];
        const deleted = perform("Feature deleted", () => app.domain.deleteFeature(project, featureIndex), () => { app.domain.insertFeature(project, featureIndex, feature); }, beforeViewState, viewState, undefined, feature.title.length + feature.headerLines.join("\n").length + feature.tasks.reduce((size, task) => size + task.title.length + task.lines.join("\n").length, 0));
        if (deleted) app.notifications.show("info", "Feature deleted", [{ value: feature.title }, " deleted."]);
      } else if (deleteButton.dataset.delete === "task") {
        const taskElement = requiredClosest(deleteButton, ".card");
        viewState.tasks.splice([...document.querySelectorAll(viewSelectors.tasks)].indexOf(taskElement), 1);
        const taskIndex = Number(taskElement.dataset.task);
        const task = project.features[featureIndex].tasks[taskIndex];
        const deleted = perform("Task deleted", () => app.domain.deleteTask(project, featureIndex, taskIndex), () => { app.domain.insertTask(project, featureIndex, taskIndex, task); }, beforeViewState, viewState, undefined, task.title.length + task.lines.join("\n").length);
        if (deleted) app.notifications.show("info", "Task deleted", [{ value: task.title }, " deleted."]);
      } else {
        const taskElement = requiredClosest(deleteButton, ".card");
        const task = project.features[featureIndex].tasks[Number(taskElement.dataset.task)];
        const lineIndex = Number(requiredClosest(deleteButton, ".todo-item").dataset.line);
        const line = task.lines[lineIndex];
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
      const beforeLine = task.lines[lineIndex];
      const viewState = captureViewState();
      const didChange = perform(completingTodo ? "Todo completed" : "Todo reopened", () => app.domain.setTodo(task, lineIndex, completingTodo), () => { task.lines[lineIndex] = beforeLine; }, viewState, viewState, { render: false }, beforeLine.length);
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
      if (copyHovered(event.ctrlKey || event.metaKey)) event.preventDefault();
      return;
    }
    if (clipboard.length) {
      if (pasteAt(lastPointer)) event.preventDefault();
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
  archive.addEventListener("pointerover", moveArchiveObjectLabel);
  archive.addEventListener("pointerenter", () => archive.classList.remove("archive-pointer-outside"));
  archive.addEventListener("pointermove", event => {
    if (archive.classList.contains("archive-pointer-outside")) archive.classList.remove("archive-pointer-outside");
    moveArchiveObjectLabel(event);
    moveArchiveCrosshair(event);
  });
  archive.addEventListener("pointerleave", () => {
    archive.classList.add("archive-pointer-outside");
    hideArchiveCrosshair();
    hideArchiveObjectLabel();
  });
  window.addEventListener("blur", () => {
    archive.classList.add("archive-pointer-outside");
    hideArchiveCrosshair();
    hideArchiveObjectLabel();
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
      void unarchiveFeatureWithViewState(project, Number(unarchiveButton.dataset.unarchiveFeature), false);
      return;
    }
    const archiveButton = /** @type {HTMLElement | null} */ (target.closest("[data-archive-feature]"));
    if (archiveButton && project) {
      void archiveFeatureWithViewState(project, Number(archiveButton.dataset.archiveFeature), false);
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
    if (archiveCrosshairState && event.target === archiveCrosshairState.scroller && archiveCrosshairState.scroller.scrollLeft !== archiveCrosshairState.scrollLeft) hideArchiveCrosshair();
    scheduleArchivePopoverPosition();
  }, true);
  window.addEventListener("resize", () => {
    hideArchiveCrosshair();
    if (archiveObjectLabel) {
      archiveObjectLabel.label.style.removeProperty("--archive-object-width");
      archiveObjectLabel.label.style.removeProperty("--archive-object-height");
    }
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
    return { ...current, ...shared, tasks: [], featureNotes: [], featureScrolls: [], archivedTasks: [], archivedNotes: [], archivedScrolls: [], contentScrollLeft: 0, contentScrollTop: 0, archiveScrollLeft: 0, archiveScrollTop: 0 };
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
    removeFeatureViewState(afterViewState, featureElement);
    /** @type {ReturnType<typeof app.domain.moveFeatureToTab>} */
    let moved = null;
    const done = perform("Feature moved to tab", () => {
      moved = app.domain.moveFeatureToTab(activeProject, featureIndex, tab);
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
    markClipboardTabs();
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
        perform("Tab moved", () => app.domain.moveTab(activeProject, fromIndex, toIndex), () => { app.domain.moveTab(activeProject, toIndex, fromIndex); }, viewState, copyViewState(viewState));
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

  /**
   * Opens the tab dialog. `submit` returns a problem to show, or "" when the dialog may close.
   * @param {{title: string, text?: string, first?: {label: string, value: string} | null, second?: {label: string, value: string} | null, confirm: string, submit: (first: string, second: string) => string}} options
   */
  function openTabDialog({ title, text = "", first = null, second = null, confirm, submit }) {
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

  /** @param {string} name @param {MDTab | null} [except] @param {string} [other] */
  function tabNameProblem(name, except = null, other) {
    if (!project) return "";
    const problem = app.domain.tabTitleProblem(project, name, except);
    if (problem === "empty") return "Enter a name.";
    if (problem === "duplicate") return `A tab named "${name.trim()}" already exists.`;
    if (other !== undefined && name.trim() === other.trim()) return "Use two different names.";
    return "";
  }

  function newTab() {
    if (!project) return;
    const activeProject = project;
    // The first tab of a file with features but without tab headings names the existing features too.
    const implicit = !activeProject.tabs.length && activeProject.features.some(feature => !feature.isBacklog);
    openTabDialog({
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
    openTabDialog({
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
    openTabDialog({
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
      const taskIndex = document.querySelectorAll(`${viewSelectors.releases} .card`).length;
      afterViewState.tasks.splice(taskIndex, 0, ...tasks.map(() => false));
      const noteIndex = document.querySelectorAll(`${viewSelectors.releases} .feature-note`).length;
      afterViewState.featureNotes.splice(noteIndex, 0, ...feature.notes.map(() => false));
      afterViewState.featureScrolls.push({ left: 0, top: 0 });
      const size = feature.title.length + feature.headerLines.join("\n").length + tasks.reduce((/** @type {number} */ total, /** @type {MDTask} */ task) => total + task.title.length + task.lines.join("\n").length, 0);
      const added = perform("Feature added", () => app.domain.insertFeature(activeProject, featureIndex, feature), () => { app.domain.deleteFeature(activeProject, featureIndex); }, beforeViewState, afterViewState, undefined, size);
      if (added) requestAnimationFrame(() => {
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
    const muted = button.getAttribute("aria-pressed") !== "true";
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
  workspaceZoomButton.addEventListener("click", event => {
    event.stopPropagation();
    workspaceZoomPinned = !workspaceZoomPinned;
    setWorkspaceZoomOpen(workspaceZoomPinned);
    if (workspaceZoomPinned) featureWidth.focus();
  });
  featureWidth.addEventListener("input", () => {
    const width = [380, 460, 540][Number(featureWidth.value)] || 380;
    if (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--feature-width")) !== width) startWorkspaceZoomAnchor();
    app.render.featureWidth(width);
    app.layout.layout();
  });
  featureWidth.addEventListener("change", () => {
    const width = [380, 460, 540][Number(featureWidth.value)] || 380;
    featureWidthCommitted?.(width);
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
    if (!document.body.classList.contains("archive-view-active") || document.querySelector("dialog[open]") || tabSwitcher.contains(eventElement(event)) || eventElement(event).id === "projectTitleInput") return;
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
      if (tabDialog.open) return false;
      if (!statisticsDialog.open) return true;
      if ((event.ctrlKey || event.metaKey) && !event.altKey && ["s", "o", "v", "z", "y"].includes(event.key.toLowerCase())) event.preventDefault();
      return false;
    },
    // Focus can linger on a control inside a dialog that has already closed. Such a control is not an
    // active text field, and treating it as one would swallow every letter shortcut afterwards.
    editable: target => keymap.isEditable(target, { selector: "input,textarea,[contenteditable='true']", ignoreClosedDialogs: true })
  });
  const noDialog = () => !document.querySelector("dialog[open]");
  const inWorkspace = () => noDialog() && !document.body.classList.contains("archive-view-active");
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
  shortcuts.bind("mod+c", () => copyHovered(), { when: () => window.getSelection()?.isCollapsed !== false });
  shortcuts.bind("mod+v", () => pasteAt(/** @type {{x: number, y: number}} */ (lastPointer)), { when: () => Boolean(clipboard.length && lastPointer) });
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
    const active = document.body.classList.toggle("show-metadata");
    (/** @type {HTMLElement} */ (event.currentTarget)).setAttribute("aria-pressed", String(active));
    app.layout.equalizeReleaseHeaders();
    app.layout.layout();
  });

  document.getElementById("toggleStats").addEventListener("click", toggleStats);

  /** @param {MDViewOptions} changes */
  function changeViewOptions(changes) {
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
    viewOptionsChanged(changes, viewState);
    const moved = anchor ? /** @type {HTMLElement | null} */ (document.querySelector(`${viewSelectors.releases}[data-feature="${anchor.dataset.feature}"]`)) : null;
    if (moved) viewState.contentScrollLeft = Math.max(0, viewState.contentScrollLeft + moved.offsetLeft - anchorLeft);
  }

  document.getElementById("toggleArchived").addEventListener("click", () => changeViewOptions({ showArchived: !archivedShown() }));
  document.getElementById("toggleDone").addEventListener("click", event => {
    changeViewOptions({ showDone: (/** @type {HTMLElement} */ (event.currentTarget)).getAttribute("aria-pressed") !== "true" });
  });
  document.getElementById("toggleClock").addEventListener("click", event => {
    const clock = document.getElementById("appClock");
    const active = clock.hidden;
    clock.hidden = !active;
    (/** @type {HTMLElement} */ (event.currentTarget)).setAttribute("aria-pressed", String(active));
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
    if (action === "expand") { event.stopPropagation(); openStatistics(); return; }
    document.body.classList.add("hide-stats");
    document.getElementById("toggleStats").setAttribute("aria-pressed", "false");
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
    invalidateStatistics,
    clearClipboard() { setClipboard([]); },
    startClock,
    getViewState: captureViewState,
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
    /** @param {(changes: MDViewOptions, viewState: MDViewState) => void} callback */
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
      const undoButton = document.getElementById("undoChange");
      const redoButton = document.getElementById("redoChange");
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
