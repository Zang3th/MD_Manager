window.MDManager = window.MDManager || /** @type {MDApp} */ ({});

// Copying task cards and features, pasting them at the pointer, and the markers of what is copied.
(function (app) {
  /** @param {MDClipboardContext} context What the clipboard needs from the workspace; `pasted` runs after a paste. */
  function create(context) {
    /** @type {MDClipboardEntry[]} */
    let clipboard = [];
    /** @type {HTMLElement[]} */
    let clipboardIndicators = [];
    /** @type {number | null} */
    let clipboardPositionFrame = null;
    const clipboardIndicatorTemplate = /** @type {HTMLTemplateElement} */ (document.getElementById("clipboardIndicatorTemplate"));
    const clipboardResizeObserver = new ResizeObserver(scheduleClipboardPosition);
    const clipboardMutationObserver = new MutationObserver(scheduleClipboardPosition);
    let clipboardTracking = false;

    /** @param {MDClipboardEntry} entry @returns {HTMLElement | null} */
    function clipboardSourceElement(entry) {
      const project = context.project();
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

    /** @param {MDClipboardEntry[]} value */
    function setClipboard(value) {
      clipboard = value;
      if (clipboard.length) startClipboardTracking();
      else stopClipboardTracking();
      placeClipboardIndicators();
      markClipboardTabs();
    }

    /** Marks the title and the switcher entries when copied content comes from another tab. */
    function markClipboardTabs() {
      const activeProject = context.project();
      const activeTab = context.activeTab();
      const tabs = new Set(activeProject ? clipboard.map(entry => entry.kind === "feature" ? entry.source.tab : activeProject.features.find(feature => feature.tasks.includes(entry.source))?.tab).filter(tab => tab && tab !== activeTab) : []);
      // The markers are SVG elements, which only know hidden as an attribute.
      document.querySelector("#tabSwitcherButton .tab-clipboard-marker")?.toggleAttribute("hidden", !tabs.size);
      document.getElementById("tabSwitcher").querySelectorAll(".tab-entry").forEach(entry => {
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

    /** Copies the task card or feature element, or with `additive` adds it to or removes it from the copied ones. @param {HTMLElement | null} element @param {boolean} [additive] */
    function copy(element, additive = false) {
      const project = context.project();
      if (!project || !element?.isConnected) return false;
      const taskElement = element.matches(".card") ? element : null;
      if (taskElement) {
        const featureElement = /** @type {HTMLElement} */ (taskElement.closest(".release"));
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
      if (!element.matches("#content > .release")) return false;
      const feature = project.features[Number(element.dataset.feature)];
      if (!feature || feature.isBacklog) return false;
      const current = context.renderedViewState(element);
      /** @returns {MDClipboardEntry} */
      const entry = () => {
        const value = app.domain.copyFeature(feature);
        return { kind: "feature", value, source: feature, expandedTasks: value.tasks.filter((/** @type {MDTask} */ _, /** @type {number} */ index) => current.expandedTasks.has(feature.tasks[index])), openNotes: new Set(current.openNotes.get(feature)) };
      };
      if (additive && clipboard[0]?.kind === "feature") {
        const existing = clipboard.findIndex(entry => entry.source === feature);
        if (existing >= 0) {
          setClipboard(clipboard.filter((_, index) => index !== existing));
          app.notifications.show("info", "Feature removed", [{ value: feature.title }, " removed from clipboard."]);
          return true;
        }
        setClipboard([...clipboard, entry()]);
      } else setClipboard([entry()]);
      copyFeedback(element);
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
      const project = context.project();
      const activeTab = context.activeTab();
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

    /** @param {{x: number, y: number}} position */
    function pasteAt(position) {
      const project = context.project();
      if (!project || !clipboard.length || !context.canAddFeatures()) return false;
      const activeTab = context.activeTab();
      const beforeViewState = context.captureViewState();
      const viewState = context.copyViewState(beforeViewState);
      if (clipboard[0].kind === "feature") {
        const entries = /** @type {Array<Extract<MDClipboardEntry, {kind: "feature"}>>} */ (clipboard);
        const index = featureInsertionIndex(position);
        for (const entry of entries) {
          entry.expandedTasks.forEach(task => viewState.expandedTasks.add(task));
          if (entry.openNotes.size) viewState.openNotes.set(entry.value, new Set(entry.openNotes));
        }
        const tab = activeTab;
        const redo = () => {
          entries.forEach((entry, offset) => app.domain.insertFeature(project, index + offset, entry.value, tab));
          return true;
        };
        const undoAction = () => {
          for (const entry of entries) app.domain.deleteFeature(project, entry.value);
        };
        const size = entries.reduce((total, entry) => total + entry.value.title.length + entry.value.headerLines.join("\n").length + entry.value.tasks.reduce((sum, task) => sum + task.title.length + task.lines.join("\n").length, 0), 0);
        if (!context.perform(entries.length === 1 ? "Feature pasted" : "Features pasted", redo, undoAction, beforeViewState, viewState, undefined, size)) return false;
        setClipboard([]);
        context.pasted();
        window.requestAnimationFrame(() => {
          for (let offset = 0; offset < entries.length; offset += 1) {
            const inserted = document.querySelector(`#content > .release[data-feature="${index + offset}"]`);
            if (inserted) context.animate(/** @type {HTMLElement} */ (inserted), [{ opacity: 0, transform: "scale(.98)" }, { opacity: 1, transform: "scale(1)" }], { duration: 180, easing: "cubic-bezier(.2,.8,.2,1)" });
          }
        });
        return true;
      }

      const entries = /** @type {Array<Extract<MDClipboardEntry, {kind: "task"}>>} */ (clipboard);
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
      for (const entry of entries) if (entry.expanded) viewState.expandedTasks.add(entry.value);
      const activeProject = project;
      const change = context.featureTaskChange(activeProject, featureElement, target => {
        entries.forEach((entry, offset) => app.domain.insertTask(target, taskIndex + offset, entry.value));
        return true;
      }, target => {
        for (const entry of entries) app.domain.deleteTask(target, entry.value);
      });
      const size = entries.reduce((total, entry) => total + entry.value.title.length + entry.value.lines.join("\n").length, 0);
      if (!context.perform(entries.length === 1 ? "Task pasted" : "Tasks pasted", change.redo, change.undo, beforeViewState, viewState, undefined, size)) return false;
      setClipboard([]);
      context.pasted();
      window.requestAnimationFrame(() => {
        for (let offset = 0; offset < entries.length; offset += 1) {
          const inserted = document.querySelector(`.release[data-feature="${featureIndex}"] .card[data-task="${taskIndex + offset}"]`);
          if (inserted) context.animate(/** @type {HTMLElement} */ (inserted), [{ opacity: 0, transform: "translateY(5px) scale(.98)" }, { opacity: 1, transform: "none" }], { duration: 180, easing: "cubic-bezier(.2,.8,.2,1)" });
        }
      });
      return true;
    }

    /** Places the markers anew after the workspace rendered. */
    function refresh() {
      placeClipboardIndicators();
      markClipboardTabs();
    }

    return { copy, pasteAt, clear: () => setClipboard([]), refresh, markTabs: markClipboardTabs, hasContent: () => clipboard.length > 0 };
  }

  app.clipboard = { create };
})(window.MDManager);
