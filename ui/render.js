import { dates, markdown } from "@zang3th/md-libs/core";
import { segmented } from "@zang3th/md-libs/ui";

window.MDManager = window.MDManager || /** @type {MDApp} */ ({});

(function (app) {
  const deleteIcon = '<svg class="ui-icon" aria-hidden="true" viewBox="0 0 32 32"><use href="#icon-close"></use></svg>';
  const checkIcon = '<svg class="ui-icon" aria-hidden="true" viewBox="0 0 32 32"><use href="#icon-check"></use></svg>';
  const editIcon = '<svg class="ui-icon" aria-hidden="true" viewBox="0 0 32 32"><use href="#icon-edit"></use></svg>';
  const addIcon = '<svg class="ui-icon" aria-hidden="true" viewBox="0 0 32 32"><use href="#icon-plus"></use></svg>';
  const archiveIcon = '<svg class="ui-icon" aria-hidden="true" viewBox="0 0 32 32"><use href="#icon-archive"></use></svg>';
  const unarchiveIcon = '<svg class="ui-icon" aria-hidden="true" viewBox="0 0 32 32"><use href="#icon-undo"></use></svg>';
  const moveIcon = '<svg class="ui-icon move-icon" aria-hidden="true" viewBox="0 0 32 32"><use href="#icon-chevron"></use></svg>';
  const dotsIcon = '<svg class="ui-icon" aria-hidden="true" viewBox="0 0 32 32"><use href="#icon-dots"></use></svg>';
  const expandIcon = '<svg class="ui-icon" aria-hidden="true" viewBox="0 0 32 32"><use href="#icon-expand"></use></svg>';
  const pinIcon = '<svg class="ui-icon" aria-hidden="true" viewBox="0 0 32 32"><use href="#icon-pin"></use></svg>';
  /** The zoom steps of the feature cards, in pixels; the first is the default. @type {MDFeatureWidth[]} */
  const featureWidths = [380, 460, 540];
  let taskContentCache = new WeakMap();
  /** @type {MDStatisticsCounts | null} */
  let statisticsCounts = null;
  /** Features the statistics cover, from the last render; targeted todo updates keep the same list. @type {MDFeature[]} */
  let statisticsFeatures = [];
  /** @type {WeakMap<MDFeature, MDArchiveTimelineLane>} */
  let archiveLaneByFeature = new WeakMap();

  /** @param {number} width @returns {number} */
  function setFeatureWidth(width) {
    const index = featureWidths.indexOf(/** @type {MDFeatureWidth} */ (width));
    const selectedIndex = index < 0 ? 0 : index;
    const selectedWidth = featureWidths[selectedIndex];
    const percentage = 100 + selectedIndex * 20;
    const slider = /** @type {HTMLInputElement} */ (document.getElementById("featureWidth"));
    document.documentElement.style.setProperty("--feature-width", `${selectedWidth}px`);
    slider.value = String(selectedIndex);
    slider.style.setProperty("--zoom-progress", `${selectedIndex * 50}%`);
    document.querySelectorAll(".workspace-zoom-stops > span").forEach((stop, stopIndex) => stop.classList.toggle("is-reached", stopIndex <= selectedIndex));
    slider.setAttribute("aria-valuetext", `${percentage}%, ${selectedWidth} pixels`);
    document.getElementById("featureZoomValue").textContent = `${percentage}%`;
    document.getElementById("toggleWorkspaceZoom").setAttribute("aria-label", `Feature card zoom: ${percentage}%`);
    return selectedWidth;
  }

  const escapeHtml = markdown.escapeHtml;

  /** @param {string} value */
  function inlineCode(value) {
    let markup = "";
    for (let index = 0; index < value.length;) {
      const operator = value.slice(index, index + 2);
      if (operator === "=>" || operator === "->" || operator === "::") {
        markup += `${escapeHtml(operator)}${index + 2 < value.length ? "<wbr>" : ""}`;
        index += 2;
        continue;
      }
      const previous = value[index - 1] || "";
      const character = value[index];
      const next = value[index + 1] || "";
      if ((/[a-z0-9]/.test(previous) && /[A-Z]/.test(character)) || (/[A-Z]/.test(previous) && /[A-Z]/.test(character) && /[a-z]/.test(next))) markup += "<wbr>";
      markup += escapeHtml(character);
      if (index + 1 < value.length && /[.,_/\\:;=+\-*<>()[\]{}|&]/.test(character)) markup += "<wbr>";
      index += 1;
    }
    return markup;
  }

  /** @param {string} value */
  function inlineMarkdown(value) {
    return markdown.inline(value).map(token => {
      if (token.type === "code") return `<code>${inlineCode(token.text)}</code>`;
      if (token.type === "link") return `<a href="${escapeHtml(token.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(token.text)}</a>`;
      const content = escapeHtml(token.text);
      return token.type === "strong" ? `<strong>${content}</strong>` : token.type === "strike" ? `<s>${content}</s>` : token.type === "em" ? `<em>${content}</em>` : content;
    }).join("");
  }

  /** A list nested by the indentation of its items. @param {{text: string, indent: number}[]} items @param {string} [className] */
  function nestedList(items, className = "") {
    /** @type {{text: string, indent: number, children: Array<*>}[]} */
    const roots = [];
    /** @type {{text: string, indent: number, children: Array<*>}[]} */
    const stack = [];
    for (const item of items) {
      while (stack.length && item.indent <= stack[stack.length - 1].indent) stack.pop();
      const node = { ...item, children: [] };
      (stack.length ? stack[stack.length - 1].children : roots).push(node);
      stack.push(node);
    }
    /** @param {typeof roots} nodes @param {string} [attributes] @returns {string} */
    const render = (nodes, attributes = "") => `<ul${attributes}>${nodes.map(node => `<li><span>${inlineMarkdown(node.text)}</span>${node.children.length ? render(node.children) : ""}</li>`).join("")}</ul>`;
    return render(roots, className ? ` class="${className}"` : "");
  }

  /** @param {string} text */
  function codeBlock(text) {
    return `<pre><code>${escapeHtml(text)}</code></pre>`;
  }

  /** A paragraph, list, or code block of task text. @param {MDTextBlock} block @param {string} [paragraphClass] */
  function textBlock(block, paragraphClass = "") {
    if (block.type === "code") return codeBlock(block.text);
    if (block.type === "list") return nestedList(block.items, "text-list");
    return `<p${paragraphClass ? ` class="${paragraphClass}"` : ""}>${inlineMarkdown(block.text)}</p>`;
  }

  /** @param {MDTask} task @returns {MDTaskContent} */
  function taskContent(task) {
    if (!taskContentCache.has(task)) taskContentCache.set(task, app.markdown.taskContent(task));
    return taskContentCache.get(task);
  }

  /** @param {MDTask} task */
  function todos(task) {
    return taskContent(task).todos;
  }

  /** @param {MDNote[]} notes @param {boolean} [collapsible] */
  function notesMarkup(notes, collapsible = false) {
    return notes.map(note => {
      const noteType = note.noteType || note.type;
      const title = noteType === "warn" ? "Warn" : "Info";
      let content = "";
      /** @type {{text: string, indent: number}[]} */
      let listItems = [];
      const flushList = () => {
        if (!listItems.length) return;
        content += nestedList(listItems);
        listItems = [];
      };
      for (const item of note.items) {
        if (item.paragraph || item.code) {
          flushList();
          content += item.code ? codeBlock(item.text) : `<p>${inlineMarkdown(item.text)}</p>`;
        } else listItems.push({ text: item.text, indent: item.indent || 0 });
      }
      flushList();
      return `<section class="task-note task-${noteType}${collapsible ? " feature-note collapsed" : ""}"${collapsible ? ` data-note="${noteType}" aria-expanded="false"` : ""}>${collapsible ? `<button class="note-toggle" type="button">${title}</button>` : `<h4>${title}</h4>`}${content}</section>`;
    }).join("");
  }

  /**
   * Nesting depth of each todo, at most 3: a todo is nested under the closest less indented todo before it,
   * so that an indented first todo stays at the top level, as in a Markdown list.
   * @param {MDTodo[]} todos
   */
  function depths(todos) {
    /** @type {number[]} */
    const stack = [];
    return todos.map(todo => {
      while (stack.length && todo.indent <= stack[stack.length - 1]) stack.pop();
      stack.push(todo.indent);
      return Math.min(3, stack.length - 1);
    });
  }

  /** @param {MDTodo[]} todos @param {boolean} readOnly */
  function todoItems(todos, readOnly) {
    const levels = depths(todos);
    return todos.map((todo, index) => `<div class="todo-item" data-line="${todo.lineIndex}"${levels[index] ? ` data-depth="${levels[index]}"` : ""}>
          ${readOnly ? `<span class="checkbox${todo.checked ? " checked" : ""}" aria-hidden="true">${todo.checked ? checkIcon : ""}</span>` : `<button class="checkbox${todo.checked ? " checked" : ""}" data-checked="${todo.checked}" type="button" aria-label="Toggle todo" aria-pressed="${todo.checked}">${todo.checked ? checkIcon : ""}</button>`}
          <span class="todo-text${todo.checked ? " completed" : ""}">${inlineMarkdown(todo.text)}</span>
          ${readOnly ? "" : `<button class="delete-btn" data-delete="todo" type="button" aria-label="Delete todo" data-tooltip="Delete todo">${deleteIcon}</button>`}
        </div>`).join("");
  }

  /** @param {MDTask} task @param {boolean} [readOnly] */
  function taskBody(task, readOnly = false) {
    const content = taskContent(task);
    const notes = content.blocks.filter(block => block.type === "note");
    let hasPreviousTodo = false;
    return `${notes.length ? `<div class="task-notes">${notesMarkup(notes)}</div>` : ""}
      <div class="task-blocks">${content.blocks.map(block => {
      if (block.type === "note") return "";
      if (!block.title && !block.descriptions.length && !block.todos.length && content.todos.length > 0) return "";
      const showSeparator = hasPreviousTodo;
      if (block.todos.length) hasPreviousTodo = true;
      return `<section class="todo-group">${block.title ? `<div class="todo-separator${showSeparator ? " todo-separator-divided" : ""}">${inlineMarkdown(block.title)}</div>` : ""}
        ${block.sections.map(section => `${section.descriptions.map(description => textBlock(description, "todo-description")).join("")}
        <div class="todo-list" data-anchor-line="${section.lineIndex}">${todoItems(section.todos, readOnly)}</div>`).join("")}</section>`;
    }).join("")}</div>`;
  }

  const viewSelectors = {
    cards: "#content > .release .card, #backlog .card",
    notes: "#content > .release .feature-note",
    releases: "#content > .release"
  };

  /** The feature a rendered element belongs to. @param {MDProject} project @param {Element} element @returns {MDFeature | null} */
  function elementFeature(project, element) {
    const featureElement = element.closest("[data-feature]");
    return featureElement ? project.features[Number(featureElement.getAttribute("data-feature"))] || null : null;
  }

  /** The task a rendered card shows. @param {MDProject} project @param {Element} card @returns {MDTask | null} */
  function cardTask(project, card) {
    return elementFeature(project, card)?.tasks[Number(card.getAttribute("data-task"))] || null;
  }

  /** @param {MDProject} project @param {MDViewState} [viewState] */
  function restoreViewState(project, viewState) {
    if (!viewState) return;
    document.querySelectorAll(viewSelectors.cards).forEach(card => {
      const body = /** @type {HTMLElement} */ (card.querySelector(".card-body"));
      if (card.classList.contains("bodyless-task")) {
        card.removeAttribute("aria-expanded");
        body.hidden = true;
        return;
      }
      const task = cardTask(project, card);
      const expanded = Boolean(task && viewState.expandedTasks.has(task));
      card.setAttribute("aria-expanded", String(expanded));
      body.hidden = !expanded;
    });
    document.querySelectorAll(viewSelectors.notes).forEach(note => {
      const feature = elementFeature(project, note);
      const expanded = Boolean(feature && viewState.openNotes.get(feature)?.has(note.getAttribute("data-note") || ""));
      note.classList.toggle("collapsed", !expanded);
      note.setAttribute("aria-expanded", String(expanded));
    });
  }

  /** @param {MDTask} task @param {number} taskIndex @param {boolean} [readOnly] */
  function taskMarkup(task, taskIndex, readOnly = false) {
    const content = taskContent(task);
    const { entries: taskTodos, complete: taskComplete, inProgress: taskInProgress } = taskProgress(task);
    const hasBody = content.blocks.some(block => block.type === "note" ? block.items.length > 0 : (Boolean(block.title) || block.descriptions.length || block.todos.length));
    return `<section class="card${taskComplete ? " complete" : ""}${taskInProgress ? " in-progress" : ""}${taskTodos.length ? "" : " empty-task"}${hasBody ? "" : " bodyless-task"}" data-task="${taskIndex}"${hasBody ? ' aria-expanded="false"' : ""}>
      <header class="card-header"><h3 class="card-title" data-full-title="${escapeHtml(task.title)}"><span class="title-text">${escapeHtml(task.title)}</span></h3><span class="task-status">${taskStatusMarkup(task)}</span>${readOnly ? "" : `<button class="edit-btn action-btn" data-edit="task" type="button" aria-label="Edit task" data-tooltip="Edit task">${editIcon}</button><button class="delete-btn action-btn" data-delete="task" type="button" aria-label="Delete task" data-tooltip="Delete task">${deleteIcon}</button>`}</header>
      <div class="card-body" hidden>${taskBody(task, readOnly)}</div>
    </section>`;
  }

  /** @param {MDTask} task */
  function taskProgress(task) {
    return app.status.progress(todos(task));
  }

  /** @param {MDTask} task */
  function taskStatusMarkup(task) {
    const { entries, done, complete, inProgress } = taskProgress(task);
    const icon = complete ? `<span class="task-check" data-tooltip="Complete" aria-label="Complete">${checkIcon}</span>` : inProgress ? '<span class="task-in-progress" data-tooltip="In progress" aria-label="In progress"><svg class="ui-icon" aria-hidden="true" viewBox="0 0 32 32"><use href="#icon-progress"></use></svg></span>' : "";
    return `${icon}<span class="task-progress">${done}/${entries.length}</span>`;
  }

  /** @param {MDFeature} feature */
  function backlogContents(feature) {
    const visibleTasks = feature.tasks.filter(task => !task.ignored);
    const taskCount = visibleTasks.length;
    return `<header class="backlog-header"><div class="backlog-heading"><h2 class="backlog-title" data-full-title="${escapeHtml(feature.title)}"><span class="title-text">${escapeHtml(feature.title)}</span></h2><span class="backlog-count">${taskCount} ${taskCount === 1 ? "Task" : "Tasks"}</span></div><button class="backlog-close" type="button" aria-label="Close backlog" data-tooltip="Close backlog">${deleteIcon}</button></header>
      <div class="backlog-content">
        <div class="board">${visibleTasks.map(task => taskMarkup(task, feature.tasks.indexOf(task))).join("")}</div>
        <div class="add-task-footer"><button class="add-task-btn backlog-add-task action-btn" data-add-task type="button" aria-label="New task in ${escapeHtml(feature.title)}" data-tooltip="New task">${addIcon}</button></div>
      </div>`;
  }

  /** @param {MDFeature} feature */
  function archiveFeatureVersion(feature) {
    return feature.version ? (/^v/i.test(feature.version.trim()) ? feature.version.trim() : `v${feature.version.trim()}`) : "";
  }

  /** @param {MDFeature} feature */
  function archiveFeatureDates(feature) {
    return feature.dates.filter(date => date.from || date.to).map(date => [date.from, date.to && date.to !== date.from ? date.to : ""].filter(Boolean).map(value => app.archive.displayDate(value, true)).join(" - "));
  }

  /** @param {MDFeature} feature @param {number} featureIndex */
  function archiveFeatureMarkup(feature, featureIndex) {
    const version = archiveFeatureVersion(feature);
    return `<article class="archive-feature${feature.isArchived ? "" : " archive-done-feature"}" data-feature="${featureIndex}">
      <button class="archive-feature-toggle" type="button" tabindex="-1" aria-haspopup="dialog" aria-controls="archiveFeaturePopover" aria-expanded="false">
        <span class="archive-feature-title" data-full-title="${escapeHtml(feature.title)}"><span class="title-text">${escapeHtml(feature.title)}</span></span>
        ${version ? `<span class="archive-feature-version">${escapeHtml(version)}</span>` : ""}
      </button>
    </article>`;
  }

  /** @param {MDArchiveTimelineLane} lane @param {number} featureIndex */
  function archiveSwimlaneMarkup(lane, featureIndex) {
    const feature = lane.feature;
    const version = archiveFeatureVersion(feature);
    const objectLabel = (/** @type {string} */ label) => `<span class="archive-object-label">${escapeHtml(label)}</span>`;
    const durationLabel = (/** @type {number} */ days) => `${days} ${days === 1 ? "day" : "days"}`;
    const baselines = '<span class="archive-lane-baseline"></span>';
    const ranges = lane.ranges.map(range => {
      const ends = `${range.startDay === lane.startDay ? " archive-track-start" : ""}${range.endExclusive === lane.endExclusive ? " archive-track-end" : ""}`;
      const dates = `${app.archive.dayLabel(range.startDay)} - ${app.archive.dayLabel(range.endDay)} (${durationLabel(range.durationDays)})`;
      return `<span class="archive-active-segment${ends}" data-archive-date-label="${escapeHtml(dates)}" style="--archive-position:${range.position}%;--archive-width:${range.width}%"><span class="archive-short-band"></span>${objectLabel(durationLabel(range.durationDays))}</span>`;
    }).join("");
    const pauses = lane.pauses.map(pause => `<span class="archive-pause-segment" style="--archive-position:${pause.position}%;--archive-width:${pause.width}%">${objectLabel(durationLabel(pause.durationDays))}</span>`).join("");
    const points = lane.points.map(point => `<span class="archive-date-point" style="--archive-position:${point.position}%">${objectLabel(point.label)}</span>`).join("");
    return `<article class="archive-feature archive-swimlane-feature${feature.isArchived ? "" : " archive-done-feature"}" data-feature="${featureIndex}">
      <div class="archive-swimlane-row">
        <button class="archive-feature-toggle archive-swimlane-label" type="button" tabindex="-1" aria-haspopup="dialog" aria-controls="archiveFeaturePopover" aria-expanded="false" aria-label="${escapeHtml(lane.accessibleSummary)}">
          <span class="archive-feature-title" data-full-title="${escapeHtml(feature.title)}"><span class="title-text">${escapeHtml(feature.title)}</span></span>
          ${version ? `<span class="archive-swimlane-version">${escapeHtml(version)}</span>` : ""}
        </button>
        <div class="archive-swimlane-plot" aria-hidden="true"><div class="archive-date-scale">${baselines}${pauses}${ranges}${points}</div></div>
      </div>
    </article>`;
  }

  /** @param {number} count @param {MDArchiveTimeline} timeline @param {number} doneCount */
  function archiveSummaryMarkup(count, timeline, doneCount) {
    const range = timeline.from ? `${escapeHtml(timeline.from)}${timeline.to !== timeline.from ? ` – ${escapeHtml(timeline.to)}` : ""}` : "No matching metadata";
    return `<div class="archive-axis-summary"><div class="archive-summary-line"><h2 class="archive-title">Archive</h2><span class="archive-summary-separator" aria-hidden="true">/</span><span class="archive-count">${count} ${count === 1 ? "Feature" : "Features"}</span>${doneCount ? `<span class="archive-done-count">+ ${doneCount} done</span>` : ""}</div>${count + doneCount ? `<p class="archive-range${timeline.from ? "" : " archive-range-empty"}">${range}</p>` : ""}</div>`;
  }

  /** @param {MDProject} project @param {MDArchiveTimeline} timeline @param {number} count @param {number} doneCount */
  function archiveDateTimelineMarkup(project, timeline, count, doneCount) {
    const featureIndexes = new Map(project.features.map((feature, index) => [feature, index]));
    const unmatched = timeline.unmatched.length ? `<section class="archive-date-unmatched"><h3>Without date</h3><div>${timeline.unmatched.map(feature => archiveFeatureMarkup(feature, featureIndexes.get(feature) ?? -1)).join("")}</div></section>` : "";
    const lanes = timeline.lanes;
    const sortedTicks = timeline.ticks.filter(tick => tick.position > 0 && tick.position < 100).slice().sort((left, right) => left.position - right.position);
    const boundaries = [0, ...sortedTicks.map(tick => tick.position), 100];
    const steps = boundaries.slice(1).map((position, index) => position - boundaries[index]).filter(step => step > 0).sort((left, right) => left - right);
    const regularStep = steps.length ? steps[Math.floor(steps.length / 2)] : 100;
    const edgeClearance = regularStep / 2;
    const interiorTicks = sortedTicks.filter(tick => tick.position >= edgeClearance && tick.position <= 100 - edgeClearance);
    const majorPositions = interiorTicks.filter(tick => tick.level === "major").map(tick => tick.position);
    const fallbackTicks = interiorTicks.filter(tick => tick.level === "major" || majorPositions.every(position => Math.abs(position - tick.position) >= edgeClearance));
    const pathData = (/** @type {MDArchiveTickLevel} */ level, /** @type {number} */ fromY, /** @type {number} */ toY) => fallbackTicks.filter(tick => tick.level === level).map(tick => `M${tick.position} ${fromY}V${toY}`).join("");
    const tickPaths = (/** @type {number} */ fromY, /** @type {number} */ toY) => `<path class="archive-grid-path archive-grid-path-minor" d="${pathData("minor", fromY, toY)}"></path><path class="archive-grid-path archive-grid-path-major" d="${pathData("major", fromY, toY)}"></path>`;
    const edgePath = (/** @type {number} */ fromY, /** @type {number} */ toY) => `<path class="archive-grid-path archive-grid-path-endpoint" d="M0 ${fromY}V${toY}"></path>`;
    const labels = sortedTicks.filter(tick => tick.label).map(tick => `<span class="archive-grid-label" data-archive-label-position="${tick.labelPosition}" style="--archive-label-position:${tick.labelPosition}%">${escapeHtml(tick.label)}</span>`).join("");
    // Paint order is document order: the ticks and the period boundary go down first, the rule closes
    // them off, and the left plot edge frames everything on top.
    const headerGrid = `<svg class="archive-axis-grid" aria-hidden="true" focusable="false" viewBox="0 0 100 100" preserveAspectRatio="none" shape-rendering="crispEdges">${tickPaths(52, 100)}<path class="archive-axis-line" d="M0 52H100"></path>${edgePath(0, 100)}</svg>`;
    const bodyGrid = `<svg class="archive-date-grid" aria-hidden="true" focusable="false" viewBox="0 0 100 100" preserveAspectRatio="none" shape-rendering="crispEdges">${tickPaths(0, 100)}</svg>`;
    // The plot edges bound the table, so they are drawn after the lanes and above them; a bar that
    // reaches an edge must not paint over the frame that encloses it.
    const edgeOverlay = `<svg class="archive-date-grid archive-edge-overlay" aria-hidden="true" focusable="false" viewBox="0 0 100 100" preserveAspectRatio="none" shape-rendering="crispEdges">${edgePath(0, 100)}</svg>`;
    // The coarse row names the periods; the summary line above already states the domain range, so
    // the ruler does not repeat it.
    const cells = timeline.headerCells.map(cell => `<span class="archive-axis-cell" style="--archive-position:${cell.position}%;--archive-width:${cell.width}%"><span class="archive-axis-cell-label">${escapeHtml(cell.label)}</span></span>`).join("");
    const gridData = escapeHtml(JSON.stringify(sortedTicks.map(tick => [tick.position, tick.level, tick.labelPosition])));
    const empty = count + doneCount ? "" : '<div class="empty start-screen archive-empty"><p class="recent-files-empty">No archived features yet.</p></div>';
    // With no lane there is no timeline to head, so the table chrome stays away entirely and the
    // summary stands on its own above whatever is left to show.
    if (!lanes.length) return `<div class="archive-date-heading">${archiveSummaryMarkup(count, timeline, doneCount)}</div>${empty ? `<div class="archive-swimlane-list-empty">${empty}</div>` : ""}${unmatched}`;
    const crosshair = '<svg class="archive-crosshair-track" aria-hidden="true" focusable="false" viewBox="0 0 100 100" preserveAspectRatio="none" shape-rendering="crispEdges"><path class="archive-crosshair-line" d="M0 0V100"></path></svg>';
    return `<div class="archive-date-axis" data-archive-grid="${gridData}" data-archive-ruler-per-cell="${timeline.rulerPerCell}" data-archive-scale="${timeline.scale}" data-archive-plot-start="${timeline.plotStartDay}" data-archive-plot-span="${timeline.spanDays}"><div class="archive-axis-corner">${archiveSummaryMarkup(count, timeline, doneCount)}</div><div class="archive-axis-plot"><div class="archive-date-scale"><div class="archive-axis-cells">${cells}</div>${headerGrid}${labels}<span class="archive-crosshair-readout" aria-hidden="true"></span></div></div></div>
      <div class="archive-swimlane-list${empty ? " archive-swimlane-list-empty" : ""}">${empty || `<div class="archive-swimlane-rows">${bodyGrid}${lanes.map(lane => archiveSwimlaneMarkup(lane, featureIndexes.get(lane.feature) ?? -1)).join("")}${crosshair}${edgeOverlay}</div>`}</div>${unmatched}`;
  }

  /** @param {MDProject} project @param {MDFeature[]} features */
  function archiveTimelineContents(project, features) {
    /** @type {MDArchiveTimeline} */
    const timeline = app.archive.timeline(features);
    archiveLaneByFeature = new WeakMap(timeline.lanes.map(lane => [lane.feature, lane]));
    const doneCount = features.filter(feature => !feature.isArchived).length;
    return archiveDateTimelineMarkup(project, timeline, features.length - doneCount, doneCount);
  }

  /** @param {MDProject} project @param {MDFeature[]} features */
  function archiveContents(project, features) {
    const timeline = archiveTimelineContents(project, features);
    return `<div class="archive-content"><div class="archive-stage"><div class="archive-timeline archive-date-timeline">${timeline}</div></div></div>
      <aside class="archive-feature-popover" id="archiveFeaturePopover" role="dialog" aria-modal="false" tabindex="-1" hidden></aside>`;
  }

  /** @param {MDProject} project @param {MDFeature[]} features */
  function renderArchive(project, features) {
    const archive = document.getElementById("archive");
    archive.innerHTML = archiveContents(project, features);
  }

  /** @param {MDProject} project @param {number} featureIndex @param {boolean} archivable whether a done feature can be archived @returns {HTMLElement | null} */
  function renderArchiveFeaturePopover(project, featureIndex, archivable) {
    const feature = project.features[featureIndex];
    const popover = /** @type {HTMLElement | null} */ (document.getElementById("archiveFeaturePopover"));
    if (!popover || !feature || !feature.isArchived && !archivable) return null;
    const version = archiveFeatureVersion(feature);
    const dates = archiveFeatureDates(feature);
    const visibleTasks = feature.tasks.filter(task => !task.ignored);
    const lane = archiveLaneByFeature.get(feature);
    const dayValue = (/** @type {number} */ days) => `${days} ${days === 1 ? "day" : "days"}`;
    const timelineMetrics = [
      ["Work", lane ? dayValue(lane.metrics.recordedDays) : "—"],
      ["Pause", lane ? dayValue(lane.metrics.pauseDays) : "—"],
      ["Total", lane ? dayValue(lane.metrics.spanDays) : "—"]
    ];
    const titleId = `archiveFeaturePopoverTitle${featureIndex}`;
    popover.dataset.feature = String(featureIndex);
    popover.classList.toggle("archive-feature-popover-done", !feature.isArchived);
    popover.setAttribute("aria-labelledby", titleId);
    popover.innerHTML = `<header class="archive-feature-popover-header"><div><h3 id="${titleId}" class="archive-popover-title" data-full-title="${escapeHtml(feature.title)}" aria-label="${escapeHtml(feature.title)}"><span class="title-text">${escapeHtml(feature.title)}</span></h3>${version ? `<span class="archive-popover-version">${escapeHtml(version)}</span>` : ""}</div><button class="archive-feature-popover-close" type="button" tabindex="-1" aria-label="Close feature details">${deleteIcon}</button></header>
      <div class="archive-feature-popover-content">${dates.length ? `<section class="archive-popover-section"><h4>Date${dates.length === 1 ? "" : "s"}</h4><div class="archive-popover-dates">${dates.map(date => `<span>${escapeHtml(date)}</span>`).join("")}</div></section>` : ""}
        <section class="archive-popover-section archive-popover-timeline"><h4>Timeline</h4><dl class="archive-popover-metrics">${timelineMetrics.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("")}</dl></section>
        <section class="archive-popover-section archive-popover-tasks"><h4>Tasks</h4>${visibleTasks.length ? `<ul>${visibleTasks.map(task => `<li>${escapeHtml(task.title)}</li>`).join("")}</ul>` : '<p class="archive-no-tasks">No tasks</p>'}</section>
      </div>
      <footer class="archive-feature-popover-footer">${feature.isArchived
    ? `<button class="archive-popover-unarchive" data-unarchive-feature="${featureIndex}" type="button" tabindex="-1">${unarchiveIcon}<span>Move to Workspace</span></button>`
    : `<button class="archive-popover-unarchive archive-popover-archive" data-archive-feature="${featureIndex}" type="button" tabindex="-1">${archiveIcon}<span>Archive</span></button>`}</footer>`;
    popover.hidden = false;
    return popover;
  }

  /** @param {MDFeature} feature */
  function featureProgress(feature) {
    return app.status.progress(feature.tasks.filter(task => !task.ignored).flatMap(todos));
  }

  function statisticsMarkup() {
    const counts = app.status.statistics(statisticsFeatures, todos);
    statisticsCounts = counts;
    /** @param {string} label @param {MDStatusCounts} counts */
    const row = (label, counts) => `<tr><th scope="row">${label}</th><td class="archive-stat">${counts.archive}</td><td class="done">${counts.done}</td><td class="active">${counts.active}</td><td class="open">${counts.open}</td></tr>`;
    const statisticsTable = `<table><thead><tr><th></th><th class="archive-stat" scope="col">Archive</th><th class="done" scope="col">Done</th><th class="active" scope="col">Active</th><th class="open" scope="col">Open</th></tr></thead><tbody>${row("Features", counts.features)}${row("Tasks", counts.tasks)}${row("Todos", counts.entries)}</tbody></table>`;
    return `<div class="stats-header"><span class="stats-title">Statistics</span><div class="stats-menu"><button class="stats-menu-button" type="button" aria-label="Statistics actions" data-tooltip="Statistics actions" aria-expanded="false" aria-controls="statsOptions">${dotsIcon}</button><div class="feature-options" id="statsOptions" hidden><button class="feature-option" data-stats-action="expand" type="button" aria-label="Expand statistics" aria-haspopup="dialog" aria-controls="statisticsDialog">${expandIcon}<span>Expand</span></button><button class="feature-option" data-stats-action="close" type="button" aria-label="Close statistics">${deleteIcon}<span>Close</span></button></div></div></div>${statisticsTable}`;
  }

  /** @param {MDProject} project @param {MDStatisticsCharts} data */
  function renderStatistics(project, data) {
    document.getElementById("statisticsProject").textContent = project.title;
    const overview = app.status.overview(/** @type {MDStatisticsCounts} */ (statisticsCounts));
    const { features, tasks, entries } = overview;
    const states = /** @type {const} */ (["archive", "done", "active", "open"]);
    /** @param {number} count @param {string} word */
    const plural = (count, word) => `${count} ${count === 1 ? word : `${word}s`}`;
    /** @param {MDStatusSegments} segments @param {Array<"archive" | "done">} parts @param {number} total */
    const meter = (segments, parts, total) => `<span class="statistics-meter" aria-hidden="true">${parts.map(state => `<i data-state="${state}" style="width:${total ? segments[state] / total * 100 : 0}%"></i>`).join("")}</span>`;
    /** @param {string} label @param {string} value @param {string} unit @param {string} details */
    const tile = (label, value, unit, details) => `<div class="statistics-kpi"><span class="statistics-kpi-label">${label}</span><span class="statistics-kpi-value">${value}${unit ? `<small>${unit}</small>` : ""}</span>${details}</div>`;
    const note = (/** @type {string} */ text) => `<span class="statistics-kpi-note">${text}</span>`;
    const { minDays, maxDays } = data;
    const meanDays = data.meanDays === null ? null : Math.round(data.meanDays * 10) / 10;
    /** @param {number} days */
    const position = days => minDays === null || maxDays === null || minDays === maxDays ? 50 : (days - minDays) / (maxDays - minDays) * 100;
    const strip = meanDays === null ? "" : `<span class="statistics-duration-strip" aria-hidden="true">${Array.from(new Set(data.points.map(point => point.days)), days => `<i class="statistics-duration-dot" style="left:${position(days)}%"></i>`).join("")}<i class="statistics-duration-mean" style="left:${position(meanDays)}%"></i></span>`;
    const span = minDays === null || maxDays === null ? note("No completed feature with valid dates") : minDays === maxDays ? note(`Every feature took ${plural(minDays, "day")}`) : `<span class="statistics-kpi-note statistics-duration-ends"><span>Shortest <b>${plural(minDays, "day")}</b></span><span>Longest <b>${plural(maxDays, "day")}</b></span></span>`;
    const kpis = `<div class="statistics-kpis">
      ${tile("Features completed", String(overview.completedFeatures), `/ ${features.total}`, `${meter(features, ["archive", "done"], features.total)}${note(`${features.archive} archived · ${features.done} done`)}`)}
      ${tile("Todos done", String(overview.todoPercentage), "%", `${meter(entries, ["archive", "done"], overview.plannedTodos)}${note(`${overview.doneTodos} of ${overview.plannedTodos}`)}`)}
      ${tile("Average duration", meanDays === null ? "—" : String(meanDays), meanDays === null ? "" : meanDays === 1 ? "day" : "days", `${strip}${span}`)}
    </div>`;
    /** @param {string} label @param {MDStatusSegments} segments */
    const row = (label, segments) => {
      const parts = states.filter(state => segments[state] > 0).map(state => `<span class="statistics-segment" data-state="${state}" style="flex-basis:${segments[state] / segments.total * 100}%">${segments[state]}</span>`).join("");
      const summary = states.map(state => `${segments[state]} ${state}`).join(", ");
      return `<span class="statistics-status-label">${label}</span><span class="statistics-bar" role="img" aria-label="${label}: ${summary}">${parts}</span><span class="statistics-status-total">${segments.total}</span>`;
    };
    const legend = `<ul class="statistics-legend" aria-hidden="true">${states.map(state => `<li data-state="${state}">${state[0].toUpperCase()}${state.slice(1)}</li>`).join("")}</ul>`;
    const excluded = data.excluded ? `<span class="statistics-excluded">${plural(data.excluded, "feature")} without valid dates</span>` : "";
    const empty = '<div class="statistics-chart-empty"><span>No duration data yet</span><p>Complete a feature with valid dates to see it here.</p></div>';
    document.getElementById("statisticsContent").innerHTML = `${kpis}
      <section class="statistics-section statistics-status" aria-label="Status"><div class="statistics-section-heading">${legend}</div><div class="statistics-distribution">${row("Features", features)}${row("Tasks", tasks)}${row("Todos", entries)}</div></section>
      <section class="statistics-section statistics-duration" aria-label="Feature duration">${excluded ? `<div class="statistics-section-heading">${excluded}</div>` : ""}
      <div class="statistics-chart-scroll"><div class="statistics-charts">
        <section class="statistics-chart statistics-scatter" aria-labelledby="scatterTitle"><header><h4 id="scatterTitle">Todos vs. recorded days</h4></header>${data.count ? '<div class="statistics-plot" data-chart="scatter"></div>' : empty}</section>
        <section class="statistics-chart statistics-histogram" aria-labelledby="histogramTitle"><header><h4 id="histogramTitle">Features by duration</h4></header>${data.count ? '<div class="statistics-plot" data-chart="histogram"></div>' : empty}</section>
      </div></div></section>`;
  }

  /** @param {MDStatisticsCharts} data @param {"scatter" | "histogram"} kind @param {number} width @param {number} height @param {Element} container */
  function renderStatisticsPlot(data, kind, width, height, container) {
    const scatter = kind === "scatter";
    const scale = scatter ? data.sizeScale : data.frequencyScale;
    const left = Math.max(36, String(scale.max).length * 7.5 + 20);
    const right = width - Math.max(30, String(scatter ? data.durationScale.max : data.bins.at(-1)?.to).length * 4);
    const top = 24;
    const bottom = height - 34;
    const plotWidth = right - left;
    const plotHeight = bottom - top;
    const y = (/** @type {number} */ value) => bottom - value / scale.max * plotHeight;
    let markup = scale.ticks.map(tick => `<g aria-hidden="true">${scatter ? `<line class="chart-grid" x1="${left}" y1="${y(tick)}" x2="${right}" y2="${y(tick)}"/>` : ""}<text class="chart-tick" x="${left - 12}" y="${y(tick)}" text-anchor="end" dominant-baseline="central">${tick}</text></g>`).join("");
    if (scatter) {
      const x = (/** @type {number} */ value) => left + value / data.durationScale.max * plotWidth;
      markup += data.durationScale.ticks.map(tick => `<g aria-hidden="true"><text class="chart-tick" x="${x(tick)}" y="${bottom + 24}" text-anchor="middle">${tick}</text></g>`).join("");
      markup += data.points.map((point, index) => {
        const count = point.titles.length;
        const radius = count > 1 ? Math.max(9, String(count).length * 3.5 + 3) : 6;
        const label = `${count === 1 ? point.titles[0] : `${count} features`}: ${point.size} ${point.size === 1 ? "todo" : "todos"}, ${point.days} ${point.days === 1 ? "day" : "days"}`;
        return `<g class="chart-mark chart-point${count > 1 ? " chart-point-group" : ""}" role="button" tabindex="0" aria-label="${escapeHtml(label)}" aria-controls="chartDetails" aria-expanded="false" data-chart-point="${index}" transform="translate(${x(point.days)} ${y(point.size)})"><circle class="chart-hit" r="${Math.max(18, radius + 4)}"/><circle class="chart-point-halo" r="${radius + 4}"/><circle class="chart-point-dot" r="${radius}"/>${count > 1 ? `<text class="chart-point-count" text-anchor="middle" dominant-baseline="central">${count}</text>` : ""}</g>`;
      }).join("");
    } else {
      const column = plotWidth / data.bins.length;
      const labelLength = data.bins.reduce((length, bin) => Math.max(length, String(bin.from).length + (bin.from === bin.to ? 0 : String(bin.to).length + 1)), 0);
      const labelStride = Math.max(1, Math.ceil((labelLength * 7.5 + 12) / column));
      markup += data.bins.map((bin, index) => {
        const start = left + index * column;
        const label = bin.from === bin.to ? String(bin.from) : `${bin.from}–${bin.to}`;
        return `<g class="chart-mark chart-bar" role="img" tabindex="0" aria-label="${label} ${bin.to === 1 ? "day" : "days"}: ${bin.count} ${bin.count === 1 ? "feature" : "features"}" data-chart-bin="${index}"><rect class="chart-hit" x="${start}" y="${top}" width="${column}" height="${plotHeight}"/><rect class="chart-bar-fill" x="${start + 2}" y="${y(bin.count)}" width="${Math.max(1, column - 4)}" height="${bottom - y(bin.count)}" rx="3"/>${bin.count && String(bin.count).length * 7.5 < column - 4 ? `<text class="chart-bar-count" x="${start + column / 2}" y="${y(bin.count) - 9}" text-anchor="middle">${bin.count}</text>` : ""}${index % labelStride === 0 ? `<text class="chart-tick chart-bin-label" x="${start + column / 2}" y="${bottom + 24}" text-anchor="middle">${label}</text>` : ""}</g>`;
      }).join("");
    }
    markup += `<g aria-hidden="true"><path class="chart-axis" d="M${left} ${top}V${bottom}H${right}"/></g>`;
    const focused = container.contains(document.activeElement) ? document.activeElement : null;
    const point = focused?.getAttribute("data-chart-point");
    const bin = focused?.getAttribute("data-chart-bin");
    container.innerHTML = `<svg class="statistics-chart-svg" viewBox="0 0 ${width} ${height}" aria-label="${scatter ? "Todos vs. recorded days" : "Features by duration"}">${markup}</svg>`;
    if (focused) {
      const replacement = /** @type {SVGElement | null} */ (container.querySelector(point !== null ? `[data-chart-point="${point}"]` : `[data-chart-bin="${bin}"]`));
      replacement?.focus({ preventScroll: true });
    }
  }

  /** @param {MDStatisticsCharts} data @param {Element} mark */
  function renderChartDetails(data, mark) {
    const point = mark.getAttribute("data-chart-point");
    const details = document.getElementById("chartDetails");
    if (point !== null) {
      const group = data.points[Number(point)];
      const count = group.titles.length;
      const titles = `<ul>${group.titles.map(title => `<li>${escapeHtml(title)}</li>`).join("")}</ul>`;
      const header = count === 1 ? `<header>${titles}</header>` : `<header class="chart-group-header"><span class="chart-group-count">${count} features</span></header>`;
      details.innerHTML = `${header}<dl><div><dt>Count</dt><dd>${group.size} ${group.size === 1 ? "todo" : "todos"}</dd></div><div><dt>Duration</dt><dd>${group.days} ${group.days === 1 ? "day" : "days"}</dd></div></dl>${count > 1 ? titles : ""}`;
    } else {
      const bin = data.bins[Number(mark.getAttribute("data-chart-bin"))];
      details.innerHTML = `<dl><div><dt>Duration</dt><dd>${bin.from === bin.to ? bin.from : `${bin.from}–${bin.to}`} ${bin.to === 1 ? "day" : "days"}</dd></div><div><dt>Features</dt><dd>${bin.count}</dd></div></dl>`;
    }
  }

  /** The state of the view controls. The DOM shows it through showViewControls and is never read back. @type {MDViewControls} */
  const viewControls = { view: "workspace", backlogOpen: false, statsOpen: true };

  /** Applies changes to the view controls and shows the whole state. @param {Partial<MDViewControls>} changes */
  function showViewControls(changes) {
    Object.assign(viewControls, changes);
    const archiveActive = viewControls.view === "archive";
    segmented.select({ buttons: [document.getElementById("showWorkspaceView"), document.getElementById("showArchiveView")], selected: archiveActive ? 1 : 0 });
    document.getElementById("content").hidden = archiveActive;
    document.getElementById("archive").hidden = !archiveActive;
    for (const id of ["workspaceZoom", "toggleBacklog", "toggleMetadata", "toggleStats", "toggleArchived"]) document.getElementById(id).hidden = archiveActive;
    document.getElementById("toggleDone").hidden = !archiveActive;
    document.getElementById("toggleStats").setAttribute("aria-pressed", String(viewControls.statsOpen));
    document.body.classList.toggle("hide-stats", archiveActive || !viewControls.statsOpen);
    const backlogButton = /** @type {HTMLButtonElement} */ (document.getElementById("toggleBacklog"));
    backlogButton.setAttribute("aria-pressed", String(viewControls.backlogOpen));
    document.getElementById("backlog").hidden = archiveActive || !viewControls.backlogOpen || backlogButton.disabled;
  }

  /** @param {MDProject} project @param {MDViewState | undefined} viewState @param {string} fileName @param {number} featureWidth @param {MDViewOptions} options @param {MDTab | null} tab @param {MDRenderLists} lists */
  function render(project, viewState, fileName, featureWidth, options, tab, lists) {
    statisticsFeatures = lists.statistics;
    taskContentCache = new WeakMap();
    app.layout.reset();
    setFeatureWidth(featureWidth);
    document.body.classList.remove("start-view");
    document.getElementById("viewerControls").hidden = false;
    document.getElementById("undoSystemControls").hidden = false;
    document.getElementById("saveFile").hidden = false;
    document.getElementById("addFeature").hidden = false;
    document.getElementById("appVersion").hidden = true;
    document.getElementById("watermark").hidden = true;
    const title = document.getElementById("projectTitle");
    title.classList.toggle("has-tab", Boolean(tab));
    const name = `<button class="project-title-name" id="projectTitleName" type="button">${escapeHtml(project.title)}</button>`;
    if (tab) title.innerHTML = `${name}<span class="project-title-separator">/</span><button class="tab-switcher-button" id="tabSwitcherButton" type="button" aria-haspopup="dialog" aria-expanded="false" aria-controls="tabSwitcher"><span class="project-title-tab">${escapeHtml(tab.title)}</span><svg class="ui-icon tab-clipboard-marker" aria-hidden="true" viewBox="0 0 32 32" hidden><use href="#icon-clipboard"></use></svg><svg class="ui-icon tab-switcher-chevron" aria-hidden="true" viewBox="0 0 32 32"><use href="#icon-chevron"></use></svg></button>`;
    else title.innerHTML = name;
    /** @type {MDFeature[]} */
    const regularFeatures = lists.workspace;
    const moveTargets = project.tabs.filter(item => !item.ignored && item !== tab);
    const moveMenu = moveTargets.length ? `<button class="feature-option action-btn" data-feature-action="move-menu" type="button" aria-label="Move feature to another tab">${moveIcon}<span>Move to tab</span></button><div class="feature-move-targets">${moveTargets.map(target => `<button class="feature-option action-btn" data-move-tab="${project.tabs.indexOf(target)}" type="button"><span>${escapeHtml(target.title)}</span></button>`).join("")}</div>` : "";
    const backlogFeature = project.features.find(feature => feature.isBacklog && !feature.ignored);
    const stats = document.getElementById("projectStats");
    stats.hidden = false;
    stats.innerHTML = statisticsMarkup();
    document.title = `${project.title} - ${fileName}`;
    const content = document.getElementById("content");
    if (project.tabs.length && !tab) content.innerHTML = "";
    else if (!regularFeatures.length && tab) content.innerHTML = '<div class="empty start-screen"><p class="recent-files-empty">This tab has no features.</p></div>';
    else if (!regularFeatures.length) {
      content.innerHTML = '<div class="empty start-screen"><p class="recent-files-empty">No features found. At least one level <code>##</code> heading is required.</p></div>';
    } else content.innerHTML = regularFeatures.map(feature => {
      const featureIndex = project.features.indexOf(feature);
      const archived = Boolean(feature.isArchived);
      const { complete, inProgress, percentage } = featureProgress(feature);
      const menuOptions = archived
        ? `<button class="feature-option action-btn" data-feature-action="unarchive" type="button" aria-label="Unarchive feature">${unarchiveIcon}<span>Unarchive</span></button>`
        : `<button class="feature-option action-btn" data-feature-action="archive" type="button" aria-label="Archive feature">${archiveIcon}<span>Archive</span></button>
          <button class="feature-option feature-delete action-btn" data-delete="feature" type="button" aria-label="Delete feature">${deleteIcon}<span>Delete</span></button>
          <button class="feature-option action-btn" data-edit="feature" type="button" aria-label="Edit feature">${editIcon}<span>Edit</span></button>
          <button class="feature-option action-btn" data-feature-action="pin" type="button" aria-label="${feature.isPinned ? "Unpin" : "Pin"} feature">${pinIcon}<span>${feature.isPinned ? "Unpin" : "Pin"}</span></button>
          ${moveMenu}`;
      return `<section class="release${complete ? " complete" : ""}${inProgress ? " in-progress" : ""}${feature.isPinned ? " pinned" : ""}${archived ? " archived" : ""}" data-feature="${featureIndex}"${archived ? ' aria-roledescription="archived feature"' : ""}>
        ${archived ? '<span class="archived-watermark" aria-hidden="true"><span>Archived</span></span>' : ""}<header class="release-header"><div class="release-heading"><div class="feature-menu"><button class="feature-menu-button action-btn" type="button" aria-label="Feature actions" data-tooltip="Feature actions" aria-expanded="false" aria-controls="featureOptions${featureIndex}">${dotsIcon}</button><div class="feature-options" id="featureOptions${featureIndex}" hidden>
          ${menuOptions}
        </div></div>
          <span class="feature-progress"><span class="status-value">${percentage}%</span></span>
          ${feature.isPinned ? `<span class="feature-pin" aria-hidden="true">${pinIcon}</span>` : ""}<h2 class="release-title" data-full-title="${escapeHtml(feature.title)}"><span class="title-text">${escapeHtml(feature.title)}</span></h2>
        </div>${feature.dates.length || feature.version ? `<div class="release-meta">${feature.dates.length ? `<ul class="release-dates">${feature.dates.map(date => `<li>${escapeHtml(app.archive.displayDate(date.from))}${date.to ? ` - ${escapeHtml(app.archive.displayDate(date.to))}` : ""}</li>`).join("")}</ul>` : ""}${feature.version ? `<p class="release-version">v${escapeHtml(feature.version)}</p>` : ""}</div>` : ""}</header>
        <div class="release-content">${feature.notes.length ? `<div class="feature-notes task-notes">${notesMarkup(feature.notes, true)}</div>` : ""}
          <div class="board">${feature.tasks.filter(task => !task.ignored).map(task => taskMarkup(task, feature.tasks.indexOf(task), archived)).join("")}</div>
          ${archived ? "" : `<div class="add-task-footer"><button class="add-task-btn action-btn" data-add-task type="button" aria-label="New task in ${escapeHtml(feature.title)}" data-tooltip="New task">${addIcon}</button></div>`}
        </div>
      </section>`;
    }).join("");
    const archiveActive = viewState?.view === "archive";
    const showArchivedButton = /** @type {HTMLButtonElement} */ (document.getElementById("toggleArchived"));
    showArchivedButton.disabled = false;
    showArchivedButton.setAttribute("aria-pressed", String(Boolean(options.showArchived)));
    document.getElementById("toggleDone").setAttribute("aria-pressed", String(Boolean(options.showDone)));
    renderArchive(project, lists.archive);
    document.getElementById("addFeature").hidden = archiveActive || Boolean(project.tabs.length && !tab);
    const backlog = document.getElementById("backlog");
    /** @type {HTMLButtonElement} */ (document.getElementById("toggleBacklog")).disabled = false;
    if (backlogFeature) backlog.dataset.feature = String(project.features.indexOf(backlogFeature));
    else backlog.removeAttribute("data-feature");
    backlog.innerHTML = backlogContents(backlogFeature || lists.emptyBacklog);
    showViewControls({ view: archiveActive ? "archive" : "workspace", statsOpen: viewState ? viewState.statsOpen : true, backlogOpen: viewState ? viewState.backlogOpen : false });
    restoreViewState(project, viewState);
    app.layout.equalizeReleaseHeaders();
    app.layout.layout();
  }

  /** @param {MDProject} project @param {number} featureIndex @param {number} taskIndex @param {number} lineIndex */
  function updateTodo(project, featureIndex, taskIndex, lineIndex) {
    const feature = project.features[featureIndex];
    const task = feature.tasks[taskIndex];
    taskContentCache.delete(task);
    const release = document.querySelector(`.release[data-feature="${featureIndex}"]`);
    const card = release.querySelector(`.card[data-task="${taskIndex}"]`);
    const todo = todos(task).find(entry => entry.lineIndex === lineIndex);
    if (!todo) return;
    const item = card.querySelector(`.todo-item[data-line="${lineIndex}"]`);
    const checkbox = item.querySelector(".checkbox");
    checkbox.dataset.checked = String(todo.checked);
    checkbox.setAttribute("aria-pressed", String(todo.checked));
    checkbox.classList.toggle("checked", todo.checked);
    checkbox.innerHTML = todo.checked ? checkIcon : "";
    item.querySelector(".todo-text").classList.toggle("completed", todo.checked);

    const taskState = taskProgress(task);
    card.classList.toggle("complete", taskState.complete);
    card.classList.toggle("in-progress", taskState.inProgress);
    card.querySelector(".task-status").innerHTML = taskStatusMarkup(task);

    if (!feature.isBacklog) {
      const featureState = featureProgress(feature);
      release.classList.toggle("complete", featureState.complete);
      release.classList.toggle("in-progress", featureState.inProgress);
      release.querySelector(".status-value").textContent = `${featureState.percentage}%`;
    }
    document.getElementById("projectStats").innerHTML = statisticsMarkup();

    app.layout.statusChanged();
  }

  /** Two lines: “Today”, “Yesterday” or DD.MM.YYYY above HH:MM (as in MD_Calendar). @param {number} timestamp */
  function formatRecentTime(timestamp) {
    const date = new Date(timestamp);
    const part = (/** @type {number} */ value) => String(value).padStart(2, "0");
    const key = dates.today(date);
    const today = dates.today(new Date());
    const day = key === today ? "Today" : key === dates.addDays(today, -1) ? "Yesterday" : dates.format(key);
    return `<span class="recent-file-date">${day}</span><span class="recent-file-clock">${part(date.getHours())}:${part(date.getMinutes())}</span>`;
  }

  /** @param {MDRecentFile[]} entries */
  function showStart(entries) {
    document.body.classList.add("start-view");
    document.getElementById("viewerControls").hidden = false;
    document.getElementById("undoSystemControls").hidden = true;
    document.getElementById("saveFile").hidden = true;
    document.getElementById("addFeature").hidden = true;
    document.getElementById("appVersion").hidden = false;
    document.getElementById("appClock").hidden = true;
    document.getElementById("projectStats").hidden = true;
    document.getElementById("archive").innerHTML = "";
    /** @type {HTMLButtonElement} */ (document.getElementById("toggleBacklog")).disabled = true;
    /** @type {HTMLButtonElement} */ (document.getElementById("toggleArchived")).disabled = true;
    document.getElementById("toggleArchived").setAttribute("aria-pressed", "false");
    showViewControls({ view: "workspace", backlogOpen: false });
    // The start screen has no features to zoom.
    document.getElementById("workspaceZoom").hidden = true;
    document.getElementById("watermark").hidden = false;
    document.getElementById("content").innerHTML = `<div class="empty start-screen">
      <section class="recent-files" aria-labelledby="recentFilesTitle"><h2 id="recentFilesTitle">Recent files</h2>
        <div class="recent-files-list">${entries.length ? entries.map((entry, index) => `<div class="recent-file"><button class="recent-file-open" data-recent="${index}" type="button"><span class="recent-file-details"><span class="recent-project-name">${escapeHtml(entry.projectTitle || entry.name)}</span>${entry.projectTitle ? `<span class="recent-file-name">${escapeHtml(entry.name)}</span>` : ""}</span><time class="recent-file-time" datetime="${new Date(entry.openedAt).toISOString()}">${formatRecentTime(entry.openedAt)}</time></button><div class="recent-file-actions"><button class="recent-delete" data-remove-recent="${index}" type="button" aria-label="Remove ${escapeHtml(entry.name)} from recent files" data-tooltip="Remove from recent files">${deleteIcon}</button></div></div>`).join("") : '<p class="recent-files-empty">No recent files.</p>'}</div>
        <div class="start-actions"><button class="btn start-file-action" id="openFile" type="button">Open File</button><button class="btn start-file-action" id="newProject" type="button">Create File</button></div>
      </section></div>`;
  }

  /** @param {string} message */
  function showSaveError(message) {
    const button = document.getElementById("saveFile");
    button.querySelector("use").setAttribute("href", "#icon-close");
    button.setAttribute("aria-label", "Save failed");
    button.classList.add("save-error");
    button.dataset.tooltip = message;
  }

  /**
   * The entries of the tab switcher: digit, name, and progress of the todos.
   * @param {MDTabEntry[]} entries @param {boolean} canRemove whether a tab can be deleted
   */
  function renderTabSwitcher(entries, canRemove) {
    /** @type {Array<"archive" | "done" | "active" | "open">} */
    const states = ["archive", "done", "active", "open"];
    const items = entries.map(entry => {
      const total = entry.segments.total;
      const bar = states.map(state => `<i data-state="${state}" style="width:${total ? entry.segments[state] / total * 100 : 0}%"></i>`).join("");
      return `<li class="tab-entry${entry.active ? " is-active" : ""}" data-tab="${entry.index}" role="option" aria-selected="${entry.active}" tabindex="-1"><span class="tab-entry-current" aria-hidden="true"></span>
        <span class="tab-entry-digit" aria-hidden="true">${entry.digit || ""}</span>
        <span class="tab-entry-name"><span class="tab-entry-title" data-full-title="${escapeHtml(entry.title)}"><span class="title-text">${escapeHtml(entry.title)}</span></span><svg class="ui-icon tab-clipboard-marker" aria-hidden="true" viewBox="0 0 32 32" hidden><use href="#icon-clipboard"></use></svg></span>
        <span class="tab-entry-bar" aria-hidden="true">${bar}</span>
        <span class="tab-entry-percent">${entry.percentage}%</span>
        <div class="tab-entry-menu"><button class="tab-entry-menu-button" type="button" aria-label="Tab actions" aria-expanded="false">${dotsIcon}</button><div class="feature-options tab-entry-options" hidden><button class="feature-option" data-tab-action="rename" type="button">${editIcon}<span>Rename</span></button><button class="feature-option" data-tab-action="delete" type="button"${canRemove ? "" : " disabled"}>${deleteIcon}<span>Delete</span></button></div></div>
      </li>`;
    }).join("");
    document.getElementById("tabSwitcher").innerHTML = `<ul class="tab-switcher-list" role="listbox" aria-label="Tabs">${items}</ul>`;
  }

  app.render = {
    viewControls: () => ({ ...viewControls }),
    showViewControls,
    tabSwitcher: renderTabSwitcher,
    project: render,
    archive: renderArchive,
    viewSelectors,
    elementFeature,
    cardTask,
    archiveFeaturePopover: renderArchiveFeaturePopover,
    start: showStart,
    saveError: showSaveError,
    featureWidth: setFeatureWidth,
    featureWidths,
    updateTodo,
    statistics: renderStatistics,
    statisticsPlot: renderStatisticsPlot,
    chartDetails: renderChartDetails,
    // Rendering and the statistics panel already parse every non-ignored task, so this
    // memoised accessor lets the search index reuse that work instead of parsing the
    // whole project a second time. Its cache is reset with every render and dropped per
    // task in `updateTodo`, so callers always see current content.
    taskContent
  };
})(window.MDManager);
