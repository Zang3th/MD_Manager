import { markdown as markdownText } from "@zang3th/md-libs/core";

window.MDManager = window.MDManager || {};

(function (app) {
  /** @param {string} message @param {number} [lineNumber] */
  function formatError(message, lineNumber = 1) {
    const error = /** @type {Error & {lineNumber: number}} */ (new Error(message));
    error.name = "MarkdownFormatError";
    error.lineNumber = lineNumber;
    throw error;
  }

  // Files in the format before tabs fail with the replacement named instead of being misread.
  const oldMarkerMessages = {
    archive: "#Archive sections are no longer supported. Mark archived features with #Archived.",
    pin: "#Pin is no longer supported. Use #Pinned.",
    ignore: "#Ignore is no longer supported. Use #Ignored."
  };

  /** @param {string} markdown */
  function validate(markdown) {
    if (!markdown.trim()) formatError("File contains no Markdown content.");
    const invalid = markdownText.invalidCharacter(markdown);
    if (invalid) formatError(`Unreadable character at column ${invalid.column}.`, invalid.line);

    const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
    let projectHeading = 0;
    let hasFeature = false;
    lines.forEach((line, index) => {
      if (/^#{1,4}\s*$/.test(line)) formatError("Heading has no title.", index + 1);
      const oldMarker = line.match(/^\s*#(Archive|Pin|Ignore)\s*$/i);
      if (oldMarker) formatError(oldMarkerMessages[/** @type {"archive" | "pin" | "ignore"} */ (oldMarker[1].toLowerCase())], index + 1);
      const heading = line.match(/^(#{1,3})\s+(.+?)\s*#*\s*$/);
      if (!heading) return;
      const level = heading[1].length;
      if (level === 1) {
        projectHeading += 1;
      } else if (level === 2) {
        if (!projectHeading) formatError("Feature heading appears before project title.", index + 1);
        hasFeature = true;
      } else if (!hasFeature) {
        formatError("Task heading appears before feature heading.", index + 1);
      }
    });
    if (!projectHeading) formatError("File has no project title. Level-one Markdown heading required.");
  }

  // A blank line alone no longer closes an #Info or #Warn block. Prose after the gap
  // still belongs to the marker above it; only a new list, a group heading, another
  // marker, or the end of the task closes the block. Every consumer of the block extent
  // must ask this one function, or the card, the editor fields, and the serialized file
  // would disagree about which lines belong to the tag.
  /** @param {string[]} lines @param {number} index @returns {boolean} */
  function noteContinuesAfterBlank(lines, index) {
    for (let next = index + 1; next < lines.length; next++) {
      const line = lines[next];
      if (!line.trim()) continue;
      if (/^####\s+.+?\s*#*\s*$/.test(line)) return false;
      if (/^\s*#(?:Info|Warn)\s*$/i.test(line)) return false;
      return !/^\s*[-*+]\s+/.test(line);
    }
    return false;
  }

  /** @param {MDTask} task @returns {MDTaskContent} */
  function taskContent(task) {
    /** @type {MDGroupSection} */
    const initialSection = { lineIndex: -1, descriptions: [], todos: [] };
    /** @type {MDGroupBlock} */
    const initialGroup = { type: "group", title: "", lineIndex: -1, descriptions: [], todos: [], sections: [initialSection] };
    /** @type {MDTaskContent} */
    const result = { blocks: [initialGroup], todos: [] };
    /** @type {MDGroupBlock | null} */
    let group = initialGroup;
    /** @type {MDGroupSection | null} */
    let section = initialSection;
    /** @type {MDNoteBlock | null} */
    let note = null;
    task.lines.forEach((line, lineIndex) => {
      const noteMarker = line.match(/^\s*#(Info|Warn)\s*$/i);
      if (noteMarker) {
        const noteType = noteMarker[1].toLowerCase();
        note = /** @type {MDNoteBlock | undefined} */ (result.blocks.find(block => block.type === "note" && block.noteType === noteType)) || null;
        if (!note) {
          note = { type: "note", noteType, lineIndex, items: [] };
          result.blocks.push(note);
        }
        group = null;
        section = null;
        return;
      }
      const separator = line.match(/^####\s+(.+?)\s*#*\s*$/);
      if (separator) {
        note = null;
        section = { lineIndex, descriptions: [], todos: [] };
        group = { type: "group", title: separator[1], lineIndex, descriptions: [], todos: [], sections: [section] };
        result.blocks.push(group);
        return;
      }
      if (!line.trim() && note) {
        if (noteContinuesAfterBlank(task.lines, lineIndex)) return;
        note = null;
        group = initialGroup;
        section = initialSection;
        return;
      }
      const listItem = line.match(/^(\s*)[-*+]\s+(?:\[([ xX])\]\s+)?(.*)$/);
      if (listItem) {
        if (note) note.items.push({ text: listItem[3], indent: listItem[1].replace(/\t/g, "    ").length });
        else {
          const checked = listItem[2]?.toLowerCase() === "x" || /^~.*~$/.test(listItem[3]);
          /** @type {MDTodo} */
          const todo = { type: "todo", lineIndex, checked, text: listItem[3].replace(/^~(.*)~$/, "$1") };
          section?.todos.push(todo);
          group?.todos.push(todo);
          result.todos.push(todo);
        }
      } else if (line.trim() && note) note.items.push({ text: line.trim(), paragraph: true });
      else if (line.trim() && group?.title) {
        if (section?.todos.length) {
          section = { lineIndex, descriptions: [], todos: [] };
          group.sections.push(section);
        }
        /** @type {MDParagraphBlock} */
        const description = { type: "paragraph", text: line.trim() };
        section?.descriptions.push(description);
        group.descriptions.push(description);
        if (section) section.lineIndex = lineIndex;
      }
      else if (line.trim()) result.blocks.push({ type: "paragraph", text: line.trim() });
    });
    return result;
  }

  /** @param {string[]} lines @returns {{markdown: string, info: string, warn: string}} */
  function taskEditorFields(lines) {
    /** @type {{markdown: string[], info: string[], warn: string[]}} */
    const sections = { markdown: [], info: [], warn: [] };
    /** @type {"markdown" | "info" | "warn"} */
    let section = "markdown";
    lines.forEach((line, index) => {
      if (/^\s*#Info\s*$/i.test(line)) { section = "info"; return; }
      if (/^\s*#Warn\s*$/i.test(line)) { section = "warn"; return; }
      if (/^####\s+.+?\s*#*\s*$/.test(line)) section = "markdown";
      if (!line.trim() && section !== "markdown") {
        // Keep the gap inside the field so a block holding a list and a later
        // paragraph survives a save unchanged instead of being compacted.
        if (!noteContinuesAfterBlank(lines, index)) { section = "markdown"; return; }
      }
      sections[section].push(line);
    });
    const clean = (/** @type {string[]} */ values) => values.join("\n").replace(/^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/g, "");
    return { markdown: clean(sections.markdown), info: clean(sections.info), warn: clean(sections.warn) };
  }

  /** @param {{markdown: string, info: string, warn: string}} fields @returns {string[]} */
  function composeTaskLines(fields) {
    const clean = (/** @type {string} */ value) => value.replace(/\r\n?/g, "\n").replace(/^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/g, "");
    const blocks = [];
    const embedded = taskEditorFields(clean(fields.markdown).split("\n"));
    const markdown = embedded.markdown;
    const info = clean([embedded.info, fields.info].filter(Boolean).join("\n"));
    const warn = clean([embedded.warn, fields.warn].filter(Boolean).join("\n"));
    if (info) blocks.push(`#Info\n${info}`);
    if (warn) blocks.push(`#Warn\n${warn}`);
    if (markdown) blocks.push(markdown);
    const composed = blocks.join("\n\n");
    return composed ? composed.split("\n") : [];
  }

  /** @param {string} markdown @returns {MDProject} */
  function parse(markdown) {
    validate(markdown);
    const newline = markdown.includes("\r\n") ? "\r\n" : "\n";
    const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
    /** @type {MDProject} */
    const project = { title: "Untitled Project", newline, beforeFeatures: [], features: [], tabs: [], warnings: [] };
    /** @type {MDFeature | null} */
    let feature = null;
    /** @type {MDTask | null} */
    let task = null;
    /** @type {MDFeature | null} */
    let backlog = null;
    /** @type {MDTab | null} */
    let tab = null;
    let hasTitle = false;
    /** Line of the first feature outside a tab, which is an error once the file has tabs. */
    let untabbedFeatureLine = 0;
    /** @type {"version" | "date" | "info" | "warn" | null} */
    let featureMetadata = null;
    /** @type {{lineNumber: number, name: string} | null} Pending #Backlog or #Archived, which must stand directly before a feature heading. */
    let pendingKind = null;
    let pendingBacklog = false;
    let pendingArchived = false;
    let pendingIgnore = false;
    /** @type {{lineNumber: number} | null} */
    let pendingPin = null;
    let pinCount = 0;
    let hasPinnedFeature = false;
    /** @type {Map<MDFeature, number>} */
    const archivedFeatureLines = new Map();
    const misplacedPin = "#Pinned is only supported directly before a feature heading and was ignored.";
    const misplacedKind = () => {
      const marker = /** @type {{lineNumber: number, name: string}} */ (pendingKind);
      formatError(`${marker.name} must stand directly before a feature heading.`, marker.lineNumber);
    };

    for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
      const line = lines[lineIndex];
      if (/^\s*#Ignored\s*$/i.test(line)) {
        pendingIgnore = true;
        continue;
      }
      if (/^\s*#Backlog\s*$/i.test(line)) {
        pendingBacklog = true;
        pendingKind = { lineNumber: lineIndex + 1, name: "#Backlog" };
        continue;
      }
      if (/^\s*#Archived\s*$/i.test(line)) {
        pendingArchived = true;
        pendingKind = { lineNumber: lineIndex + 1, name: "#Archived" };
        continue;
      }
      if (/^\s*#Pinned\s*$/i.test(line)) {
        pinCount++;
        if (pinCount === 2) project.warnings.push({ lineNumber: lineIndex + 1, message: `${tab ? `Tab "${tab.title}"` : "File"} contains multiple #Pinned tags. Only the first pinned feature is used.` });
        if (!pendingPin) pendingPin = { lineNumber: lineIndex + 1 };
        continue;
      }
      const heading = line.match(/^(#{1,3})\s+(.+?)\s*#*\s*$/);
      if (heading) {
        const level = heading[1].length;
        const title = heading[2].trim();
        if (pendingKind && level !== 2) misplacedKind();
        if (level === 2 && backlog) formatError(pendingBacklog ? "File contains more than one backlog." : "The backlog must be the last feature in the file.", lineIndex + 1);
        if (level === 2 && pendingBacklog && pendingArchived) formatError("The backlog cannot be archived.", lineIndex + 1);
        const pinned = level === 2 && Boolean(pendingPin) && !pendingBacklog && !pendingArchived && !hasPinnedFeature;
        if (pendingPin && level !== 2) project.warnings.push({ lineNumber: pendingPin.lineNumber, message: misplacedPin });
        if (pendingPin && level === 2 && pendingBacklog) project.warnings.push({ lineNumber: pendingPin.lineNumber, message: "#Pinned cannot be used on the backlog and was ignored." });
        if (pendingPin && level === 2 && pendingArchived) project.warnings.push({ lineNumber: pendingPin.lineNumber, message: "#Pinned cannot be used on an archived feature and was ignored." });
        if (level === 1 && !hasTitle) {
          project.title = title;
          project.beforeFeatures.push(line);
          hasTitle = true;
          pendingIgnore = false;
        } else if (level === 1) {
          if (backlog) formatError("The backlog must follow the last tab.", lineIndex + 1);
          if (untabbedFeatureLine) formatError("Once the file has tabs, every feature must stand inside a tab.", untabbedFeatureLine);
          if (project.tabs.some(item => item.title === title)) formatError(`Tab "${title}" appears more than once.`, lineIndex + 1);
          tab = { title, ignored: pendingIgnore };
          project.tabs.push(tab);
          feature = null;
          task = null;
          featureMetadata = null;
          pendingIgnore = false;
          pinCount = 0;
          hasPinnedFeature = false;
        } else if (level === 2) {
          feature = { title, headerLines: [], version: "", dates: [], notes: [], tasks: [], isBacklog: pendingBacklog, isArchived: pendingArchived, isPinned: pinned, ignored: pendingIgnore, tab: pendingBacklog ? null : tab };
          if (!pendingBacklog && !tab && !untabbedFeatureLine) untabbedFeatureLine = lineIndex + 1;
          project.features.push(feature);
          if (pendingArchived) archivedFeatureLines.set(feature, lineIndex + 1);
          if (pendingBacklog) backlog = feature;
          if (pinned) hasPinnedFeature = true;
          task = null;
          featureMetadata = null;
          pendingKind = null;
          pendingBacklog = false;
          pendingArchived = false;
          pendingIgnore = false;
        } else if (level === 3 && !feature) {
          formatError("Task heading appears before feature heading.", lineIndex + 1);
        } else if (level === 3 && feature) {
          task = { title, lines: [], ignored: pendingIgnore };
          feature.tasks.push(task);
          featureMetadata = null;
          pendingIgnore = false;
        }
        pendingPin = null;
        continue;
      }

      if (pendingKind && line.trim()) misplacedKind();
      if (pendingPin && line.trim()) {
        project.warnings.push({ lineNumber: pendingPin.lineNumber, message: misplacedPin });
        pendingPin = null;
      }

      if (task) task.lines.push(line);
      else if (feature) {
        if (feature.isBacklog && line.trim()) formatError("The backlog cannot contain #Info, #Warn, #Version, #Date, or text before its first task.", lineIndex + 1);
        feature.headerLines.push(line);
        const metadataMarker = line.match(/^\s*#(Version|Date|Info|Warn)\s*$/i);
        if (metadataMarker) {
          featureMetadata = /** @type {"version" | "date" | "info" | "warn"} */ (metadataMarker[1].toLowerCase());
          if (featureMetadata === "info" || featureMetadata === "warn") {
            if (!feature.notes.some(note => note.type === featureMetadata)) feature.notes.push({ type: featureMetadata, items: [] });
          }
          continue;
        }
        const metadataValue = line.match(/^(\s*)[-*+]\s+(.+?)\s*$/);
        if (metadataValue && featureMetadata === "version") {
          if (!feature.version) feature.version = metadataValue[2];
          featureMetadata = null;
        } else if (metadataValue && featureMetadata === "date") {
          const range = metadataValue[2].match(/^(.+?)(?:\s+-\s+(.+))?$/);
          if (!range) continue;
          feature.dates.push({ from: range[1].trim(), to: range[2]?.trim() || "" });
        } else if (metadataValue && (featureMetadata === "info" || featureMetadata === "warn")) {
          feature.notes.find(note => note.type === featureMetadata)?.items.push({ text: metadataValue[2], indent: metadataValue[1].replace(/\t/g, "    ").length });
        } else if (line.trim() && (featureMetadata === "info" || featureMetadata === "warn")) {
          feature.notes.find(note => note.type === featureMetadata)?.items.push({ text: line.trim(), paragraph: true });
        } else if (line.trim()) {
          featureMetadata = null;
        }
      } else if (tab) {
        if (line.trim()) formatError("A tab cannot contain text, #Info, #Warn, #Version, or #Date before its first feature.", lineIndex + 1);
      } else project.beforeFeatures.push(line);
    }
    if (pendingKind) misplacedKind();
    if (pendingPin) project.warnings.push({ lineNumber: pendingPin.lineNumber, message: misplacedPin });
    for (const item of project.features) {
      item.headerLines = composeFeatureLines(featureEditorFields(item.headerLines));
      for (const itemTask of item.tasks) itemTask.lines = composeTaskLines(taskEditorFields(itemTask.lines));
    }
    for (const archivedFeature of project.features.filter(item => item.isArchived)) {
      const todos = archivedFeature.tasks.filter(item => !item.ignored).flatMap(item => taskContent(item).todos);
      if (!todos.length || todos.some(todo => !todo.checked)) {
        formatError(`Archived feature "${archivedFeature.title}" is not 100% complete.`, archivedFeatureLines.get(archivedFeature));
      }
    }
    return project;
  }

  /** @param {string} markdown @returns {MDFeature} */
  function parseFeatureMetadata(markdown) {
    const content = markdown.replace(/\r\n?/g, "\n").replace(/^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/g, "");
    const parsed = parse(`# Metadata\n\n## Feature\n${content ? `${content}\n` : ""}\n### Boundary`);
    return parsed.features[0];
  }

  /** @param {string[]} lines @returns {{metadata: string, info: string, warn: string}} */
  function featureEditorFields(lines) {
    /** @type {{metadata: string[], info: string[], warn: string[]}} */
    const sections = { metadata: [], info: [], warn: [] };
    /** @type {"metadata" | "info" | "warn"} */
    let section = "metadata";
    for (const line of lines) {
      if (/^\s*#Info\s*$/i.test(line)) { section = "info"; continue; }
      if (/^\s*#Warn\s*$/i.test(line)) { section = "warn"; continue; }
      if (/^\s*#(?:Version|Date)\s*$/i.test(line)) section = "metadata";
      sections[section].push(line);
    }
    const clean = (/** @type {string[]} */ values) => values.join("\n").replace(/^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/g, "");
    return { metadata: clean(sections.metadata), info: clean(sections.info), warn: clean(sections.warn) };
  }

  /** @param {{metadata: string, info: string, warn: string}} fields @returns {string[]} */
  function composeFeatureLines(fields) {
    const blocks = [];
    const clean = (/** @type {string} */ value) => value.replace(/\r\n?/g, "\n").replace(/^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/g, "");
    const embedded = featureEditorFields(clean(fields.metadata).split("\n"));
    const metadata = embedded.metadata;
    const info = clean([embedded.info, fields.info].filter(Boolean).join("\n"));
    const warn = clean([embedded.warn, fields.warn].filter(Boolean).join("\n"));
    if (metadata) blocks.push(metadata);
    if (info) blocks.push(`#Info\n${info}`);
    if (warn) blocks.push(`#Warn\n${warn}`);
    const composed = blocks.join("\n\n");
    return composed ? composed.split("\n") : [];
  }

  /** @param {{metadata: string, info: string, warn: string}} fields @returns {MDFeature} */
  function composeFeatureMetadata(fields) {
    return parseFeatureMetadata(composeFeatureLines(fields).join("\n"));
  }

  /** @param {MDTask} task @param {string[]} [lines] @returns {string[]} */
  function serializeTaskLines(task, lines = task.lines) {
    let note = false;
    return lines.map((line, index) => {
      if (/^\s*#(?:Info|Warn)\s*$/i.test(line)) {
        note = true;
        return line;
      }
      if (/^####\s+.+?\s*#*\s*$/.test(line)) {
        note = false;
        return line;
      }
      if (!line.trim() && note) {
        if (!noteContinuesAfterBlank(lines, index)) note = false;
        return line;
      }
      if (note) return line;

      const todo = line.match(/^\s*[-*+]\s+(?:\[([ xX])\]\s+)?(.*)$/);
      if (!todo) return line;
      const checked = todo[1]?.toLowerCase() === "x" || /^~.*~$/.test(todo[2]);
      const text = checked && !/^~.*~$/.test(todo[2]) ? `~${todo[2]}~` : todo[2];
      return `- [${checked ? "x" : " "}] ${text}`;
    });
  }

  /** @param {string[]} lines @param {MDFeature[]} features */
  function writeFeatures(lines, features) {
    for (const feature of features) {
      if (feature.isArchived) lines.push("#Archived");
      else if (feature.isBacklog) lines.push("#Backlog");
      if (feature.isPinned && !feature.isBacklog && !feature.isArchived) lines.push("#Pinned");
      if (feature.ignored) lines.push("#Ignored");
      lines.push(`## ${feature.title}`, ...composeFeatureLines(featureEditorFields(feature.headerLines)));
      for (const task of feature.tasks) {
        if (task.ignored) lines.push("#Ignored");
        lines.push(`### ${task.title}`, ...serializeTaskLines(task, composeTaskLines(taskEditorFields(task.lines))));
      }
    }
  }

  /** @param {MDProject} project @returns {string} */
  function serialize(project) {
    const lines = project.beforeFeatures.slice();
    const titleIndex = lines.findIndex(line => /^#\s+/.test(line));
    if (titleIndex >= 0) lines[titleIndex] = `# ${project.title}`;
    // File order is canonical: features without a tab, then every tab with its features, empty ones
    // included, then the backlog.
    /** @type {Map<MDTab | null, MDFeature[]>} */
    const groups = new Map([[null, []], ...project.tabs.map(tab => /** @type {[MDTab, MDFeature[]]} */ ([tab, []]))]);
    /** @type {MDFeature[]} */
    const backlogs = [];
    for (const feature of project.features) {
      if (feature.isBacklog) backlogs.push(feature);
      else /** @type {MDFeature[]} */ (groups.get(feature.tab || null)).push(feature);
    }
    for (const [tab, features] of groups) {
      if (tab) {
        if (tab.ignored) lines.push("#Ignored");
        lines.push(`# ${tab.title}`);
      }
      writeFeatures(lines, features);
    }
    writeFeatures(lines, backlogs);
    const cleaned = lines;
    let lastContentIndex = cleaned.length - 1;
    while (lastContentIndex >= 0 && !cleaned[lastContentIndex].trim()) lastContentIndex--;
    const normalized = [];
    for (let index = 0; index < cleaned.length; index++) {
      const line = cleaned[index];
      const heading = /^#{1,3}\s+/.test(line);
      const label = /^####\s+.+?\s*#*\s*$/.test(line);
      const featureMarker = /^\s*#(?:Backlog|Archived|Pinned|Ignored)\s*$/i.test(line);
      if (featureMarker) {
        while (normalized.at(-1)?.trim() === "") normalized.pop();
        if (normalized.length && !/^#(?:Backlog|Archived|Pinned|Ignored)$/i.test(normalized.at(-1)?.trim() || "")) normalized.push("");
        normalized.push(line);
        continue;
      }
      if (!heading && !label) {
        normalized.push(line);
        continue;
      }

      while (normalized.at(-1)?.trim() === "") normalized.pop();
      if (normalized.length && !/^#(?:Backlog|Archived|Pinned|Ignored)$/i.test(normalized.at(-1)?.trim() || "")) normalized.push("");
      normalized.push(line);

      while (cleaned[index + 1]?.trim() === "") index++;
      if (heading && index < lastContentIndex) normalized.push("");
    }
    if (cleaned.at(-1)?.trim() === "" && normalized.at(-1)?.trim() !== "") normalized.push("");
    return normalized.join(project.newline);
  }

  app.markdown = { parse, parseFeatureMetadata, featureEditorFields, composeFeatureMetadata, taskEditorFields, composeTaskLines, serialize, taskContent };
})(window.MDManager);
