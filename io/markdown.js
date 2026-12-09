import { markdown as markdownText } from "@zang3th/md-libs/core";

window.MDManager = window.MDManager || /** @type {MDApp} */ ({});

(function (app) {
  const grammar = app.grammar;
  /**
   * The text a task or feature header had in the file, with the lines it was read as. As long as its lines are
   * unchanged, saving writes that text back as it was, so that a save touches only what was edited.
   * @type {WeakMap<MDTask | MDFeature, {source: string[], read: string[]}>}
   */
  const sourceText = new WeakMap();

  /** @param {string[]} left @param {string[]} right */
  function sameLines(left, right) {
    return left.length === right.length && left.every((line, index) => line === right[index]);
  }

  /** @param {string} message @param {number} [lineNumber] @returns {never} */
  function throwFormatError(message, lineNumber = 1) {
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

  /** @param {MDLine} line */
  function oldMarkerMessage(line) {
    return oldMarkerMessages[/** @type {"archive" | "pin" | "ignore"} */ (line.name)];
  }

  /** @param {string} markdown @param {MDLine[]} lines */
  function validate(markdown, lines) {
    if (!markdown.trim()) throwFormatError("File contains no Markdown content.");
    const invalid = markdownText.invalidCharacter(markdown);
    if (invalid) throwFormatError(`Unreadable character at column ${invalid.column}.`, invalid.line);

    let projectHeading = 0;
    let hasFeature = false;
    lines.forEach((line, index) => {
      if (line.kind === "emptyHeading") throwFormatError("Heading has no title.", index + 1);
      if (line.kind === "oldTag") throwFormatError(oldMarkerMessage(line), index + 1);
      if (line.kind !== "heading") return;
      const level = line.level;
      if (level === 1) {
        projectHeading += 1;
      } else if (level === 2) {
        if (!projectHeading) throwFormatError("Feature heading appears before project title.", index + 1);
        hasFeature = true;
      } else if (!hasFeature) {
        throwFormatError("Task heading appears before feature heading.", index + 1);
      }
    });
    if (!projectHeading) throwFormatError("File has no project title. Level-one Markdown heading required.");
  }

  /** Text without leading and trailing blank lines; text of blanks only is empty. @param {string} text */
  function trimBlankLines(text) {
    const trimmed = text.replace(/\r\n?/g, "\n").replace(/^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/g, "");
    return trimmed.trim() ? trimmed : "";
  }

  /** Content of a code line: the indentation of its opening fence is not part of it. @param {string} line @param {number} fenceIndent */
  function codeText(line, fenceIndent) {
    return line.replace(new RegExp(`^ {0,${fenceIndent}}`), "");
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
    /** @type {MDListBlock | null} */
    let list = null;
    /** @type {{target: {text: string}, lines: string[], indent: number} | null} */
    let code = null;

    /** Places a paragraph, list, or code block in the current group, before the todos that follow it. @param {MDTextBlock} block @param {number} lineIndex */
    const addBlock = (block, lineIndex) => {
      if (!group || !section) return;
      if (section.todos.length) {
        section = { lineIndex, descriptions: [], todos: [] };
        group.sections.push(section);
      }
      section.descriptions.push(block);
      group.descriptions.push(block);
    };

    grammar.taskLines(task.lines).forEach((line, lineIndex) => {
      const raw = task.lines[lineIndex];
      if (line.kind !== "bullet") list = null;
      if (code && (line.kind === "code" || line.kind === "fence")) {
        if (line.kind === "code") {
          code.lines.push(codeText(raw, code.indent));
          code.target.text = code.lines.join("\n");
        } else code = null;
        if (!note && section) section.lineIndex = lineIndex;
        return;
      }
      if (line.kind === "marker" && (line.name === "info" || line.name === "warn")) {
        const noteType = line.name;
        note = /** @type {MDNoteBlock | undefined} */ (result.blocks.find(block => block.type === "note" && block.noteType === noteType)) || null;
        if (!note) {
          note = { type: "note", noteType, lineIndex, items: [] };
          result.blocks.push(note);
        }
        group = null;
        section = null;
        return;
      }
      if (note && !line.note) {
        note = null;
        if (line.kind === "blank") {
          group = initialGroup;
          section = initialSection;
        }
      }
      if (line.kind === "group") {
        section = { lineIndex, descriptions: [], todos: [] };
        group = { type: "group", title: line.title || "", lineIndex, descriptions: [], todos: [], sections: [section] };
        result.blocks.push(group);
        return;
      }
      if (line.kind === "blank") return;
      if (note) {
        if (line.kind === "todo" || line.kind === "bullet") note.items.push({ text: line.kind === "todo" ? grammar.todoText(line) : line.text || "", indent: line.indent });
        else if (line.kind === "fence") {
          /** @type {MDNoteItem} */
          const item = { text: "", code: true };
          note.items.push(item);
          code = { target: item, lines: [], indent: /^ */.exec(raw)?.[0].length || 0 };
        } else note.items.push({ text: raw.trim(), paragraph: true });
        return;
      }
      if (line.kind === "todo") {
        /** @type {MDTodo} */
        const todo = { type: "todo", lineIndex, checked: Boolean(line.checked), text: grammar.todoText(line), indent: line.indent || 0 };
        section?.todos.push(todo);
        group?.todos.push(todo);
        result.todos.push(todo);
        return;
      }
      if (line.kind === "bullet") {
        if (!list) {
          list = { type: "list", items: [] };
          addBlock(list, lineIndex);
        }
        list.items.push({ text: line.text || "", indent: line.indent || 0 });
      } else if (line.kind === "fence") {
        /** @type {MDCodeBlock} */
        const block = { type: "code", text: "" };
        addBlock(block, lineIndex);
        code = { target: block, lines: [], indent: /^ */.exec(raw)?.[0].length || 0 };
      } else addBlock({ type: "paragraph", text: raw.trim() }, lineIndex);
      if (section) section.lineIndex = lineIndex;
    });
    return result;
  }

  /** @param {string[]} lines @returns {{markdown: string, info: string, warn: string}} */
  function taskEditorFields(lines) {
    /** @type {{markdown: string[], info: string[], warn: string[]}} */
    const sections = { markdown: [], info: [], warn: [] };
    /** @type {"info" | "warn" | null} */
    let previous = null;
    grammar.taskLines(lines).forEach((line, index) => {
      const closesNote = previous && !line.note;
      previous = line.note;
      if (line.kind === "marker" && (line.name === "info" || line.name === "warn")) return;
      // The blank line that closes a note belongs to neither field; a gap inside a note stays in it,
      // so a block holding a list and a later paragraph survives a save unchanged.
      if (closesNote && line.kind === "blank") return;
      sections[line.note || "markdown"].push(lines[index]);
    });
    return { markdown: trimBlankLines(sections.markdown.join("\n")), info: trimBlankLines(sections.info.join("\n")), warn: trimBlankLines(sections.warn.join("\n")) };
  }

  /** @param {{markdown: string, info: string, warn: string}} fields @returns {string[]} */
  function composeTaskLines(fields) {
    const blocks = [];
    const embedded = taskEditorFields(trimBlankLines(fields.markdown).split("\n"));
    const markdown = embedded.markdown;
    const info = trimBlankLines([embedded.info, fields.info].filter(Boolean).join("\n"));
    const warn = trimBlankLines([embedded.warn, fields.warn].filter(Boolean).join("\n"));
    // Text and code before the first list or label stay before the notes: after them, a note would take them in.
    const lines = markdown ? markdown.split("\n") : [];
    const kinds = grammar.classify(lines);
    let lead = 0;
    while (lead < kinds.length && !["todo", "bullet", "group"].includes(kinds[lead].kind)) lead++;
    const intro = trimBlankLines(lines.slice(0, lead).join("\n"));
    const rest = trimBlankLines(lines.slice(lead).join("\n"));
    if (intro) blocks.push(intro);
    if (info) blocks.push(`#Info\n${info}`);
    if (warn) blocks.push(`#Warn\n${warn}`);
    if (rest) blocks.push(rest);
    const composed = blocks.join("\n\n");
    return composed ? composed.split("\n") : [];
  }

  /** @param {string} markdown @returns {MDProject} */
  function parse(markdown) {
    // A lone CR ends a line like LF; MD_Libs records BOM, line ending and final newline for serialize.
    const textFile = markdownText.split(markdown.replace(/\r(?!\n)/g, "\n"));
    const lines = textFile.lines;
    const kinds = grammar.classify(lines);
    validate(markdown, kinds);
    /** @type {MDProject} */
    const project = { title: "Untitled Project", newline: textFile.newline, bom: textFile.bom, finalNewline: textFile.finalNewline, beforeFeatures: [], features: [], tabs: [], warnings: [] };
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
    /** @type {{lineNumber: number, name: string} | null} Pending #Backlog or #Archived, which must stand directly before a feature heading. */
    let pendingKind = null;
    let pendingBacklog = false;
    let pendingArchived = false;
    /** @type {{lineNumber: number} | null} */
    let pendingIgnore = null;
    /** @type {{lineNumber: number} | null} */
    let pendingPin = null;
    let pinCount = 0;
    let hasPinnedFeature = false;
    /** @type {Map<MDFeature, number>} */
    const archivedFeatureLines = new Map();
    const misplacedPin = "#Pinned is only supported directly before a feature heading and was ignored.";
    const misplacedIgnore = "#Ignored is only supported directly before a heading and was ignored.";
    const misplacedKind = () => {
      const marker = /** @type {{lineNumber: number, name: string}} */ (pendingKind);
      throwFormatError(`${marker.name} must stand directly before a feature heading.`, marker.lineNumber);
    };

    for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
      const line = lines[lineIndex];
      const kind = kinds[lineIndex];
      if (kind.kind === "fence" && kind.closed === false) project.warnings.push({ lineNumber: lineIndex + 1, message: "Code block is not closed and ends at the next tab, feature, or task heading." });
      if (kind.kind === "tag" && kind.name === "ignored") {
        if (!pendingIgnore) pendingIgnore = { lineNumber: lineIndex + 1 };
        continue;
      }
      if (kind.kind === "tag" && kind.name === "backlog") {
        pendingBacklog = true;
        pendingKind = { lineNumber: lineIndex + 1, name: "#Backlog" };
        continue;
      }
      if (kind.kind === "tag" && kind.name === "archived") {
        pendingArchived = true;
        pendingKind = { lineNumber: lineIndex + 1, name: "#Archived" };
        continue;
      }
      if (kind.kind === "tag") {
        pinCount++;
        if (pinCount === 2) project.warnings.push({ lineNumber: lineIndex + 1, message: `${tab ? `Tab "${tab.title}"` : "File"} contains multiple #Pinned tags. Only the first pinned feature is used.` });
        if (!pendingPin) pendingPin = { lineNumber: lineIndex + 1 };
        continue;
      }
      if (kind.kind === "heading") {
        const level = kind.level;
        const title = kind.title || "";
        if (pendingKind && level !== 2) misplacedKind();
        if (level === 2 && backlog) throwFormatError(pendingBacklog ? "File contains more than one backlog." : "The backlog must be the last feature in the file.", lineIndex + 1);
        if (level === 2 && pendingBacklog && pendingArchived) throwFormatError("The backlog cannot be archived.", lineIndex + 1);
        const pinned = level === 2 && Boolean(pendingPin) && !pendingBacklog && !pendingArchived && !hasPinnedFeature;
        if (pendingPin && level !== 2) project.warnings.push({ lineNumber: pendingPin.lineNumber, message: misplacedPin });
        if (pendingPin && level === 2 && pendingBacklog) project.warnings.push({ lineNumber: pendingPin.lineNumber, message: "#Pinned cannot be used on the backlog and was ignored." });
        if (pendingPin && level === 2 && pendingArchived) project.warnings.push({ lineNumber: pendingPin.lineNumber, message: "#Pinned cannot be used on an archived feature and was ignored." });
        if (level === 1 && !hasTitle) {
          project.title = title;
          project.beforeFeatures.push(line);
          hasTitle = true;
          pendingIgnore = null;
        } else if (level === 1) {
          if (backlog) throwFormatError("The backlog must follow the last tab.", lineIndex + 1);
          if (untabbedFeatureLine) throwFormatError("Once the file has tabs, every feature must stand inside a tab.", untabbedFeatureLine);
          if (project.tabs.some(item => item.title === title)) throwFormatError(`Tab "${title}" appears more than once.`, lineIndex + 1);
          tab = { title, ignored: Boolean(pendingIgnore) };
          project.tabs.push(tab);
          feature = null;
          task = null;
          pendingIgnore = null;
          pinCount = 0;
          hasPinnedFeature = false;
        } else if (level === 2) {
          feature = { title, headerLines: [], version: "", dates: [], notes: [], tasks: [], isBacklog: pendingBacklog, isArchived: pendingArchived, isPinned: pinned, ignored: Boolean(pendingIgnore), tab: pendingBacklog ? null : tab };
          if (!pendingBacklog && !tab && !untabbedFeatureLine) untabbedFeatureLine = lineIndex + 1;
          project.features.push(feature);
          if (pendingArchived) archivedFeatureLines.set(feature, lineIndex + 1);
          if (pendingBacklog) backlog = feature;
          if (pinned) hasPinnedFeature = true;
          task = null;
          pendingKind = null;
          pendingBacklog = false;
          pendingArchived = false;
          pendingIgnore = null;
        } else if (level === 3 && !feature) {
          throwFormatError("Task heading appears before feature heading.", lineIndex + 1);
        } else if (level === 3 && feature) {
          task = { title, lines: [], ignored: Boolean(pendingIgnore) };
          feature.tasks.push(task);
          pendingIgnore = null;
        }
        pendingPin = null;
        continue;
      }

      if (pendingKind && line.trim()) misplacedKind();
      if (pendingPin && line.trim()) {
        project.warnings.push({ lineNumber: pendingPin.lineNumber, message: misplacedPin });
        pendingPin = null;
      }
      if (pendingIgnore && line.trim()) {
        project.warnings.push({ lineNumber: pendingIgnore.lineNumber, message: misplacedIgnore });
        pendingIgnore = null;
      }

      if (task) task.lines.push(line);
      else if (feature) {
        if (feature.isBacklog && line.trim()) throwFormatError("The backlog cannot contain #Info, #Warn, #Version, #Date, or text before its first task.", lineIndex + 1);
        feature.headerLines.push(line);
      } else if (tab) {
        if (line.trim()) throwFormatError("A tab cannot contain text, #Info, #Warn, #Version, or #Date before its first feature.", lineIndex + 1);
      } else project.beforeFeatures.push(line);
    }
    if (pendingKind) misplacedKind();
    if (pendingPin) project.warnings.push({ lineNumber: pendingPin.lineNumber, message: misplacedPin });
    if (pendingIgnore) project.warnings.push({ lineNumber: pendingIgnore.lineNumber, message: misplacedIgnore });
    for (const item of project.features) {
      readFeatureHeader(item);
      const header = item.headerLines;
      item.headerLines = composeFeatureLines(featureEditorFields(header));
      sourceText.set(item, { source: header, read: item.headerLines.slice() });
      for (const itemTask of item.tasks) {
        const body = itemTask.lines;
        itemTask.lines = composeTaskLines(taskEditorFields(body));
        sourceText.set(itemTask, { source: body, read: itemTask.lines.slice() });
      }
    }
    // An archived feature that is not complete (open todos, or none) opens as active instead of refusing the whole file; saving drops its tag.
    for (const [archivedFeature, lineNumber] of archivedFeatureLines) {
      if (grammar.featureComplete(archivedFeature)) continue;
      archivedFeature.isArchived = false;
      project.warnings.push({ lineNumber, message: `Archived feature "${archivedFeature.title}" is not complete and was opened as active. Saving removes its #Archived tag.` });
    }
    return project;
  }

  /** Version, dates, and notes from the lines between a feature heading and its first task. @param {MDFeature} feature */
  function readFeatureHeader(feature) {
    /** @type {string | null} */
    let section = null;
    /** @type {{item: MDNoteItem, lines: string[], indent: number} | null} */
    let code = null;
    grammar.classify(feature.headerLines).forEach((line, index) => {
      const raw = feature.headerLines[index];
      const note = feature.notes.find(item => item.type === section);
      if (code && (line.kind === "code" || line.kind === "fence")) {
        if (line.kind === "code") {
          code.lines.push(codeText(raw, code.indent));
          code.item.text = code.lines.join("\n");
        } else code = null;
        return;
      }
      if (line.kind === "marker") {
        section = line.name || null;
        if ((section === "info" || section === "warn") && !feature.notes.some(item => item.type === section)) feature.notes.push({ type: section, items: [] });
        return;
      }
      if (line.kind === "blank") return;
      const value = line.kind === "bullet" ? (line.text || "").trim() : "";
      if (note && (line.kind === "bullet" || line.kind === "todo")) note.items.push({ text: (line.kind === "todo" ? grammar.todoText(line) : line.text || "").trim(), indent: line.indent });
      else if (note && line.kind === "fence") {
        /** @type {MDNoteItem} */
        const item = { text: "", code: true };
        note.items.push(item);
        code = { item, lines: [], indent: /^ */.exec(raw)?.[0].length || 0 };
      } else if (note) note.items.push({ text: raw.trim(), paragraph: true });
      else if (value && section === "version") {
        if (!feature.version) feature.version = value;
        section = null;
      } else if (value && section === "date") {
        const range = /^(.+?)(?:\s+-\s+(.+))?$/.exec(value);
        if (range) feature.dates.push({ from: range[1].trim(), to: range[2]?.trim() || "" });
      } else section = null;
    });
  }

  /** @param {string} markdown @returns {MDFeature} */
  function parseFeatureMetadata(markdown) {
    const content = trimBlankLines(markdown);
    const parsed = parse(`# Metadata\n\n## Feature\n${content ? `${content}\n` : ""}\n### Boundary`);
    return parsed.features[0];
  }

  /** @param {string[]} lines @returns {{metadata: string, info: string, warn: string}} */
  function featureEditorFields(lines) {
    /** @type {{metadata: string[], info: string[], warn: string[]}} */
    const sections = { metadata: [], info: [], warn: [] };
    /** @type {"metadata" | "info" | "warn"} */
    let section = "metadata";
    grammar.classify(lines).forEach((line, index) => {
      if (line.kind === "marker" && (line.name === "info" || line.name === "warn")) {
        section = line.name;
        return;
      }
      if (line.kind === "marker") section = "metadata";
      sections[section].push(lines[index]);
    });
    return { metadata: trimBlankLines(sections.metadata.join("\n")), info: trimBlankLines(sections.info.join("\n")), warn: trimBlankLines(sections.warn.join("\n")) };
  }

  /** @param {{metadata: string, info: string, warn: string}} fields @returns {string[]} */
  function composeFeatureLines(fields) {
    const blocks = [];
    const embedded = featureEditorFields(trimBlankLines(fields.metadata).split("\n"));
    const metadata = embedded.metadata;
    const info = trimBlankLines([embedded.info, fields.info].filter(Boolean).join("\n"));
    const warn = trimBlankLines([embedded.warn, fields.warn].filter(Boolean).join("\n"));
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

  /** Task lines with every todo outside the notes in canonical form. @param {string[]} lines @returns {string[]} */
  function serializeTaskLines(lines) {
    return grammar.taskLines(lines).map((line, index) => line.kind === "todo" && !line.note ? grammar.writeTodo(lines[index], Boolean(line.checked)) : lines[index]);
  }

  /** @typedef {{text: string, role: "heading" | "tag" | "label" | "content"}} MDOutputLine */

  /** Content lines with the role their own grammar gives them; code never becomes structure. @param {string[]} lines @returns {MDOutputLine[]} */
  function contentLines(lines) {
    return grammar.classify(lines).map((line, index) => ({ text: lines[index], role: line.kind === "heading" ? "heading" : line.kind === "group" ? "label" : "content" }));
  }

  /**
   * The lines to write for a task or feature header: its text from the file while unchanged, otherwise its
   * canonical form. Text from the file is written as it is, without normalizing blank lines around group labels.
   * @param {MDTask | MDFeature} item @param {string[]} lines @param {() => string[]} canonical @returns {MDOutputLine[]}
   */
  function bodyLines(item, lines, canonical) {
    const original = sourceText.get(item);
    if (original && sameLines(original.read, lines)) return original.source.map(text => ({ text, role: "content" }));
    return contentLines(canonical());
  }

  /** @param {MDOutputLine[]} lines @param {MDFeature[]} features */
  function writeFeatures(lines, features) {
    /** @param {string} text @returns {MDOutputLine} */
    const tag = text => ({ text, role: "tag" });
    for (const feature of features) {
      if (feature.isArchived) lines.push(tag("#Archived"));
      else if (feature.isBacklog) lines.push(tag("#Backlog"));
      if (feature.isPinned && !feature.isBacklog && !feature.isArchived) lines.push(tag("#Pinned"));
      if (feature.ignored) lines.push(tag("#Ignored"));
      lines.push({ text: `## ${feature.title}`, role: "heading" }, ...bodyLines(feature, feature.headerLines, () => composeFeatureLines(featureEditorFields(feature.headerLines))));
      for (const task of feature.tasks) {
        if (task.ignored) lines.push(tag("#Ignored"));
        lines.push({ text: `### ${task.title}`, role: "heading" }, ...bodyLines(task, task.lines, () => serializeTaskLines(composeTaskLines(taskEditorFields(task.lines)))));
      }
    }
  }

  /**
   * File order is canonical: features without a tab, then every tab with its features, empty ones included, then the backlog.
   * @param {MDProject} project @returns {{groups: Map<MDTab | null, MDFeature[]>, backlogs: MDFeature[]}}
   */
  function fileOrder(project) {
    /** @type {Map<MDTab | null, MDFeature[]>} */
    const groups = new Map([[null, []], ...project.tabs.map(tab => /** @type {[MDTab, MDFeature[]]} */ ([tab, []]))]);
    /** @type {MDFeature[]} */
    const backlogs = [];
    for (const feature of project.features) {
      if (feature.isBacklog) backlogs.push(feature);
      else /** @type {MDFeature[]} */ (groups.get(feature.tab || null)).push(feature);
    }
    return { groups, backlogs };
  }

  /** @param {MDProject} project @returns {string} */
  function serialize(project) {
    const lines = contentLines(project.beforeFeatures);
    const titleIndex = lines.findIndex(line => line.role === "heading");
    if (titleIndex >= 0) lines[titleIndex] = { text: `# ${project.title}`, role: "heading" };
    const { groups, backlogs } = fileOrder(project);
    for (const [tab, features] of groups) {
      if (tab) {
        if (tab.ignored) lines.push({ text: "#Ignored", role: "tag" });
        lines.push({ text: `# ${tab.title}`, role: "heading" });
      }
      writeFeatures(lines, features);
    }
    writeFeatures(lines, backlogs);
    let lastContentIndex = lines.length - 1;
    while (lastContentIndex >= 0 && !lines[lastContentIndex].text.trim()) lastContentIndex--;
    // Headings, group labels, and the tags above headings get exactly one blank line before them.
    /** @type {MDOutputLine[]} */
    const normalized = [];
    const blankBefore = () => {
      while (normalized.at(-1)?.text.trim() === "") normalized.pop();
      if (normalized.length && normalized.at(-1)?.role !== "tag") normalized.push({ text: "", role: "content" });
    };
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      if (line.role === "content") {
        normalized.push(line);
        continue;
      }
      blankBefore();
      normalized.push(line);
      if (line.role === "tag") continue;
      while (lines[index + 1]?.text.trim() === "") index++;
      if (line.role === "heading" && index < lastContentIndex) normalized.push({ text: "", role: "content" });
    }
    while (normalized.at(-1)?.text.trim() === "") normalized.pop();
    return markdownText.join({ lines: normalized.map(line => line.text), newline: project.newline, bom: project.bom, finalNewline: project.finalNewline });
  }

  /**
   * Serializes the project and proves that the file reads back as written: the text must parse and serialize to
   * itself. Throws a MarkdownFormatError otherwise, so that a change which the file cannot hold is never saved.
   * @param {MDProject} project @returns {string}
   */
  function serializeChecked(project) {
    const markdown = serialize(project);
    const reread = parse(markdown);
    if (serialize(reread) !== markdown || outline(reread) !== outline(project)) throwFormatError("The file would read back differently than it was written.");
    return markdown;
  }

  /**
   * The structure a file holds in file order: tabs, features, and tasks with their titles, tags, and tab membership.
   * Text that the parser reads as structure changes it even when the written text itself is stable.
   * @param {MDProject} project
   */
  function outline(project) {
    const { groups, backlogs } = fileOrder(project);
    const features = [...[...groups.values()].flat(), ...backlogs];
    return JSON.stringify([
      project.title,
      project.tabs.map(tab => [tab.title, Boolean(tab.ignored)]),
      features.map(feature => [
        feature.title,
        feature.tab && !feature.isBacklog ? project.tabs.indexOf(feature.tab) : -1,
        Boolean(feature.isBacklog),
        Boolean(feature.isArchived),
        Boolean(feature.isPinned && !feature.isBacklog && !feature.isArchived),
        Boolean(feature.ignored),
        feature.tasks.map(task => [task.title, Boolean(task.ignored)])
      ])
    ]);
  }

  /** Why a heading would not read back the title, or "". @param {string} title */
  function titleProblem(title) {
    return grammar.lineKind(`# ${title}`).title === title ? "" : "A title cannot end with # after a space.";
  }

  /**
   * The first line of editor text that the parser would read as file structure instead of content, or null.
   * @param {string} text @returns {{line: number, message: string} | null}
   */
  function textProblem(text) {
    const invalid = markdownText.invalidCharacter(text);
    if (invalid) return { line: invalid.line, message: `Unreadable character at column ${invalid.column}.` };
    const lines = text.split(/\r\n?|\n/);
    const kinds = grammar.classify(lines);
    for (let index = 0; index < lines.length; index++) {
      const line = kinds[index];
      const message = line.kind === "emptyHeading" ? "A heading needs a title."
        : line.kind === "heading" ? "Headings with one to three # start a tab, feature, or task and cannot stand here."
          : line.kind === "tag" ? `${lines[index].trim()} belongs directly above a heading and cannot stand here.`
            : line.kind === "oldTag" ? oldMarkerMessage(line)
              : line.kind === "fence" && line.closed === false ? "This code block has no closing fence." : "";
      if (message) return { line: index + 1, message };
    }
    return null;
  }

  app.markdown = { parse, parseFeatureMetadata, featureEditorFields, composeFeatureMetadata, taskEditorFields, composeTaskLines, serialize, serializeChecked, titleProblem, textProblem, taskContent };
})(window.MDManager);
