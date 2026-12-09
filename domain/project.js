window.MDManager = window.MDManager || /** @type {MDApp} */ ({});

(function (app) {
  const grammar = app.grammar;
  /** @template T @param {T[]} items @param {number} fromIndex @param {number} toIndex */
  function moveItem(items, fromIndex, toIndex) {
    if (fromIndex === toIndex || !items[fromIndex]) return false;
    items.splice(toIndex, 0, items.splice(fromIndex, 1)[0]);
    return true;
  }

  /** @param {MDTask} task @returns {MDTask} */
  function copyTask(task) {
    const checked = new Set(grammar.taskTodos(task.lines).filter(todo => todo.checked).map(todo => todo.lineIndex));
    return { ...task, lines: task.lines.map((line, index) => checked.has(index) ? grammar.writeTodo(line, false) : line) };
  }

  /** @param {MDFeature | undefined} feature */
  function canArchiveFeature(feature) {
    return Boolean(feature && !feature.isBacklog && !feature.isArchived && grammar.featureComplete(feature));
  }

  /** Whether a feature belongs to a tab; null is the implicit tab of a file without tab headings. @param {MDFeature} feature @param {MDTab | null} tab */
  function inTab(feature, tab) {
    return !feature.isBacklog && (feature.tab || null) === tab;
  }

  /** Workspace features of a tab in file order; archived features stay at their position when shown. @param {MDProject} project @param {boolean} showArchived @param {MDTab | null} [tab] */
  function workspaceFeatures(project, showArchived, tab = null) {
    return project.features.filter(feature => inTab(feature, tab) && !feature.ignored && (showArchived || !feature.isArchived));
  }

  /** Done features of a tab in file order, then its archived features sorted for display only. @param {MDProject} project @param {boolean} showDone @param {MDTab | null} [tab] */
  function archiveTimelineFeatures(project, showDone, tab = null) {
    const features = project.features.filter(feature => inTab(feature, tab) && !feature.ignored);
    const done = showDone ? features.filter(canArchiveFeature) : [];
    return [...done, ...features.filter(feature => feature.isArchived).sort(app.archive.compare)];
  }

  /**
   * File range of a tab's features: features are grouped by tab in tab order, so an empty tab starts
   * where the features of the tabs before it end. The implicit tab ends at the backlog.
   * @param {MDProject} project @param {MDTab | null} tab @returns {{start: number, end: number}}
   */
  function tabRange(project, tab) {
    const order = tab ? project.tabs.indexOf(tab) : -1;
    let start = 0;
    if (tab) while (start < project.features.length && !project.features[start].isBacklog && project.tabs.indexOf(/** @type {MDTab} */ (project.features[start].tab)) < order) start++;
    let end = start;
    while (end < project.features.length && inTab(project.features[end], tab)) end++;
    return { start, end };
  }

  /** Tabs that are not ignored, in file order. @param {MDProject} project */
  function visibleTabs(project) {
    return project.tabs.filter(tab => !tab.ignored);
  }

  /** @returns {MDFeature} */
  function emptyBacklog() {
    return { title: "Backlog", headerLines: [], version: "", dates: [], notes: [], tasks: [], isBacklog: true, isArchived: false, isPinned: false, ignored: false };
  }

  /** Whether a name can be used for a tab; ignored tabs count. @param {MDProject} project @param {string} title @param {MDTab | null} [except] @returns {"" | "empty" | "duplicate"} */
  function tabTitleProblem(project, title, except = null) {
    const name = title.trim();
    if (!name) return "empty";
    return project.tabs.some(tab => tab !== except && tab.title === name) ? "duplicate" : "";
  }

  /** Features follow their tabs in tab order; the backlog stays last. @param {MDProject} project */
  function regroupFeatures(project) {
    const order = new Map(project.tabs.map((tab, index) => [tab, index]));
    /** @param {MDFeature} feature */
    const rank = feature => feature.isBacklog ? Number.POSITIVE_INFINITY : order.get(/** @type {MDTab} */ (feature.tab)) ?? -1;
    project.features.sort((left, right) => rank(left) - rank(right));
  }

  app.domain = {
    featureComplete: grammar.featureComplete,
    canArchiveFeature,
    workspaceFeatures,
    archiveTimelineFeatures,
    tabRange,
    visibleTabs,
    tabTitleProblem,
    /**
     * Moves a regular feature to the end of another tab. A pin is dropped when that tab already has one;
     * the result is what returnFeatureToTab needs.
     * @param {MDProject} project @param {MDFeature} feature @param {MDTab} tab
     */
    moveFeatureToTab(project, feature, tab) {
      const fromIndex = project.features.indexOf(feature);
      if (fromIndex < 0 || feature.isBacklog || feature.isArchived || !project.tabs.includes(tab) || feature.tab === tab) return null;
      const from = { tab: feature.tab || null, index: fromIndex, pinned: Boolean(feature.isPinned) };
      project.features.splice(fromIndex, 1);
      if (project.features.some(item => item.isPinned && inTab(item, tab))) feature.isPinned = false;
      const index = tabRange(project, tab).end;
      feature.tab = tab;
      project.features.splice(index, 0, feature);
      return { feature, from, index };
    },
    /** Undoes moveFeatureToTab. @param {MDProject} project @param {{feature: MDFeature, from: {tab: MDTab | null, index: number, pinned: boolean}, index: number}} moved */
    returnFeatureToTab(project, moved) {
      if (project.features[moved.index] !== moved.feature) return false;
      project.features.splice(moved.index, 1);
      moved.feature.tab = moved.from.tab;
      moved.feature.isPinned = moved.from.pinned;
      project.features.splice(moved.from.index, 0, moved.feature);
      return true;
    },
    /** A visible tab must remain, or the file could no longer be worked on. @param {MDProject} project */
    canRemoveTab(project) {
      return visibleTabs(project).length > 1;
    },
    /** @param {string} title @returns {MDTab} */
    createTab(title) {
      return { title: title.trim(), ignored: false };
    },
    /** Appends a tab after the last one. @param {MDProject} project @param {MDTab} tab */
    addTab(project, tab) {
      if (project.tabs.includes(tab)) return false;
      project.tabs.push(tab);
      return true;
    },
    /** Names the implicit tab of a file without tab headings; every feature moves into it. @param {MDProject} project @param {MDTab} tab */
    startTabs(project, tab) {
      if (project.tabs.length) return false;
      project.tabs.push(tab);
      for (const feature of project.features) if (!feature.isBacklog) feature.tab = tab;
      return true;
    },
    /** Reverts startTabs: the only tab becomes the implicit tab again. @param {MDProject} project */
    endTabs(project) {
      if (project.tabs.length !== 1) return false;
      for (const feature of project.features) if (!feature.isBacklog) feature.tab = null;
      project.tabs.splice(0, 1);
      return true;
    },
    /** @param {MDProject} project @param {string} title */
    renameProject(project, title) {
      const name = title.trim();
      if (!name || project.title === name) return false;
      project.title = name;
      return true;
    },
    /** @param {MDProject} project @param {MDTab} tab @param {string} title */
    renameTab(project, tab, title) {
      const name = title.trim();
      if (!project.tabs.includes(tab) || tab.title === name) return false;
      tab.title = name;
      return true;
    },
    /** Moves a tab to a position; its features follow in file order. @param {MDProject} project @param {MDTab} tab @param {number} toIndex */
    moveTab(project, tab, toIndex) {
      if (!moveItem(project.tabs, project.tabs.indexOf(tab), toIndex)) return false;
      regroupFeatures(project);
      return true;
    },
    /** Removes a tab with its features and returns what restoreTab needs. @param {MDProject} project @param {MDTab} tab */
    removeTab(project, tab) {
      const index = project.tabs.indexOf(tab);
      if (index < 0) return null;
      const features = project.features.map((feature, featureIndex) => ({ feature, index: featureIndex })).filter(item => !item.feature.isBacklog && item.feature.tab === tab);
      for (let position = features.length - 1; position >= 0; position -= 1) project.features.splice(features[position].index, 1);
      project.tabs.splice(index, 1);
      return { tab, index, features };
    },
    /** @param {MDProject} project @param {{tab: MDTab, index: number, features: Array<{feature: MDFeature, index: number}>}} removed */
    restoreTab(project, removed) {
      project.tabs.splice(removed.index, 0, removed.tab);
      for (const item of removed.features) project.features.splice(item.index, 0, item.feature);
      return true;
    },
    copyTask,
    /** @param {MDFeature} feature @returns {MDFeature} */
    copyFeature(feature) {
      return {
        ...feature,
        headerLines: feature.headerLines.slice(),
        dates: feature.dates.map(date => ({ ...date })),
        notes: feature.notes.map(note => ({ ...note, items: note.items.map(item => ({ ...item })) })),
        tasks: feature.tasks.map(copyTask),
        isBacklog: false,
        isArchived: false,
        isPinned: false
      };
    },
    /**
     * Inserts a feature inside its tab, before the backlog; a given tab moves the feature there first.
     * @param {MDProject} project @param {number} index @param {MDFeature} feature @param {MDTab | null} [tab]
     */
    insertFeature(project, index, feature, tab) {
      if (tab !== undefined && !feature.isBacklog) feature.tab = tab;
      const range = tabRange(project, feature.tab || null);
      project.features.splice(Math.max(range.start, Math.min(index, range.end)), 0, feature);
      return true;
    },
    /** @param {MDFeature} feature @param {number} index @param {MDTask} task */
    insertTask(feature, index, task) {
      feature.tasks.splice(Math.max(0, Math.min(index, feature.tasks.length)), 0, task);
      return true;
    },
    /** @param {MDFeature} feature @param {string} title @param {MDFeature} metadata */
    updateFeature(feature, title, metadata) {
      const nextHeader = metadata.headerLines;
      if (feature.title === title && feature.headerLines.length === nextHeader.length && feature.headerLines.every((line, index) => line === nextHeader[index])) return false;
      feature.title = title;
      feature.headerLines = metadata.headerLines.slice();
      feature.version = metadata.version;
      feature.dates = metadata.dates.map(date => ({ ...date }));
      feature.notes = metadata.notes.map(note => ({ ...note, items: note.items.map(item => ({ ...item })) }));
      return true;
    },
    /** @param {MDTask} task @param {{title: string, lines: string[]}} draft */
    updateTask(task, draft) {
      if (task.title === draft.title && task.lines.length === draft.lines.length && task.lines.every((line, index) => line === draft.lines[index])) return false;
      task.title = draft.title;
      task.lines = draft.lines.slice();
      return true;
    },
    /** Moves a feature to a position inside its tab. @param {MDProject} project @param {MDFeature} feature @param {number} toIndex */
    moveFeature(project, feature, toIndex) {
      const fromIndex = project.features.indexOf(feature);
      if (fromIndex < 0 || feature.isBacklog || feature.isArchived) return false;
      const range = tabRange(project, feature.tab || null);
      return moveItem(project.features, fromIndex, Math.max(range.start, Math.min(toIndex, range.end - 1)));
    },
    /** @param {MDFeature} feature */
    archiveFeature(feature) {
      if (!canArchiveFeature(feature)) return false;
      feature.isArchived = true;
      feature.isPinned = false;
      return true;
    },
    /** @param {MDFeature} feature */
    unarchiveFeature(feature) {
      if (!feature.isArchived) return false;
      feature.isArchived = false;
      return true;
    },
    /** Undoes an archive, including the pin it removed. @param {MDProject} project @param {MDFeature} feature @param {boolean} pinned */
    restoreArchivedFeature(project, feature, pinned) {
      if (!project.features.includes(feature) || !feature.isArchived) return false;
      feature.isArchived = false;
      feature.isPinned = pinned;
      return true;
    },
    /** The features pinned now, for restorePins. @param {MDProject} project @returns {Set<MDFeature>} */
    pinnedFeatures(project) {
      return new Set(project.features.filter(feature => feature.isPinned));
    },
    /** Pins exactly the given features, as captured before a change. @param {MDProject} project @param {Set<MDFeature>} pinned */
    restorePins(project, pinned) {
      for (const feature of project.features) feature.isPinned = pinned.has(feature);
    },
    /** Replaces the lines of a task, for example with a state captured before a change. @param {MDTask} task @param {string[]} lines */
    setTaskLines(task, lines) {
      if (task.lines.length === lines.length && task.lines.every((line, index) => line === lines[index])) return false;
      task.lines = lines.slice();
      return true;
    },
    /** Pins a feature, unpinning the others of its tab, or unpins it. @param {MDProject} project @param {MDFeature} feature @param {boolean} pinned */
    setFeaturePinned(project, feature, pinned) {
      const sameTab = project.features.filter(item => inTab(item, feature.tab || null));
      if (!project.features.includes(feature) || feature.isBacklog || feature.isArchived || Boolean(feature.isPinned) === pinned && (!pinned || sameTab.filter(item => item.isPinned).length === 1)) return false;
      if (pinned) sameTab.forEach(item => { item.isPinned = item === feature; });
      else feature.isPinned = false;
      return true;
    },
    /** Moves a task from one feature to a position in another, or within the same feature. @param {MDTask} task @param {MDFeature} from @param {MDFeature} to @param {number} toIndex */
    moveTask(task, from, to, toIndex) {
      const fromIndex = from.tasks.indexOf(task);
      if (fromIndex < 0 || to.isArchived || from === to && fromIndex === toIndex) return false;
      from.tasks.splice(fromIndex, 1);
      to.tasks.splice(toIndex, 0, task);
      return true;
    },
    emptyBacklog,
    /** @param {MDProject} project @returns {MDFeature} */
    createBacklog(project) {
      const backlog = emptyBacklog();
      project.features.push(backlog);
      return backlog;
    },
    /** @param {MDProject} project @param {MDFeature | undefined} feature */
    deleteFeature(project, feature) {
      const index = feature ? project.features.indexOf(feature) : -1;
      if (index < 0) return false;
      project.features.splice(index, 1);
      return true;
    },
    /** @param {MDFeature} feature @param {MDTask} task */
    deleteTask(feature, task) {
      const index = feature.tasks.indexOf(task);
      if (index < 0) return false;
      feature.tasks.splice(index, 1);
      return true;
    },
    /** @param {MDTask} task @param {number} lineIndex */
    deleteTodo(task, lineIndex) {
      if (task.lines[lineIndex] === undefined) return false;
      task.lines.splice(lineIndex, 1);
      return true;
    },
    /** @param {MDTask} task @param {number} lineIndex @param {string} line */
    insertTodo(task, lineIndex, line) {
      task.lines.splice(lineIndex, 0, line);
      return true;
    },
    // The drop position is given by the source lines of the neighbouring rendered todos, so the
    // extent of #Info and #Warn blocks stays decided by the grammar alone. Without neighbours the
    // todo follows the anchor; in the unnamed group (anchor -1) it goes before the first #### label,
    // separated by a blank line that ends a preceding note block. A code block without a closing
    // fence would take in what follows it, so the todo goes before such a block instead.
    /**
     * @param {{source: MDTask, fromLine: number, target: MDTask, anchorLine: number, nextLine: number | null, previousLine: number | null}} move
     * The todo at `fromLine` of `source` goes before the line `nextLine`, else after `previousLine`, else after `anchorLine` of `target`.
     */
    moveTodo({ source, fromLine, target, anchorLine, nextLine, previousLine }) {
      const todo = source.lines.splice(fromLine, 1)[0];
      if (todo === undefined) return false;
      /** @param {number} line */
      const shifted = line => source === target && fromLine < line ? line - 1 : line;
      const open = grammar.taskLines(target.lines).findIndex(line => line.kind === "fence" && line.closed === false);
      /** @param {number} index */
      const outsideCode = index => open >= 0 && index > open ? open : index;
      if (nextLine !== null) target.lines.splice(shifted(nextLine), 0, todo);
      else if (previousLine !== null) target.lines.splice(shifted(previousLine) + 1, 0, todo);
      else if (anchorLine >= 0) target.lines.splice(outsideCode(shifted(anchorLine) + 1), 0, todo);
      else {
        const heading = grammar.taskLines(target.lines).findIndex(line => line.kind === "group");
        let end = outsideCode(heading >= 0 ? heading : target.lines.length);
        while (end > 0 && !target.lines[end - 1].trim()) end--;
        if (!end) target.lines.splice(0, 0, todo);
        else if (end < target.lines.length && !target.lines[end].trim()) target.lines.splice(end + 1, 0, todo);
        else target.lines.splice(end, 0, "", todo);
      }
      return true;
    },
    /** @param {MDTask} task @param {number} lineIndex @param {boolean} checked */
    setTodo(task, lineIndex, checked) {
      if (!grammar.taskTodos(task.lines).some(todo => todo.lineIndex === lineIndex)) return false;
      const next = grammar.writeTodo(task.lines[lineIndex], checked);
      if (task.lines[lineIndex] === next) return false;
      task.lines[lineIndex] = next;
      return true;
    }
  };
})(window.MDManager);
