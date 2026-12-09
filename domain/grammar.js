window.MDManager = window.MDManager || /** @type {MDApp} */ ({});

// The line grammar of the project format. Parsing, serialization, domain rules, and the editors classify
// lines only through this module, so that they agree on what is structure, a todo, a note, or code.
(function (app) {
  /** Project, tab, feature, or task heading. Trailing #s are dropped only as a closing sequence after whitespace, as in CommonMark. */
  const headingPattern = /^(#{1,3})\s+(.+?)(?:\s+#+)?\s*$/;
  const groupPattern = /^####\s+(.+?)(?:\s+#+)?\s*$/;
  const emptyHeadingPattern = /^#{1,4}\s*$/;
  const tagPattern = /^\s*#(Backlog|Archived|Pinned|Ignored)\s*$/i;
  const markerPattern = /^\s*#(Info|Warn|Version|Date)\s*$/i;
  const oldTagPattern = /^\s*#(Archive|Pin|Ignore)\s*$/i;
  /** A list item; a checkbox, also without text after it, makes it a todo. */
  const listPattern = /^(\s*)[-*+]\s+(?:\[([ xX])\](?:\s+|$))?(.*)$/;
  /** A code fence of at least three backticks or tildes, indented by at most three spaces. */
  const fencePattern = /^ {0,3}(`{3,}|~{3,})(.*)$/;

  /** @param {string} indent */
  function indentWidth(indent) {
    return indent.replace(/\t/g, "    ").length;
  }

  /** @param {string} line @returns {MDLine} */
  function lineKind(line) {
    if (!line.trim()) return { kind: "blank" };
    if (emptyHeadingPattern.test(line)) return { kind: "emptyHeading" };
    const heading = headingPattern.exec(line);
    if (heading) return { kind: "heading", level: heading[1].length, title: heading[2].trim() };
    const group = groupPattern.exec(line);
    if (group) return { kind: "group", title: group[1] };
    const tag = tagPattern.exec(line);
    if (tag) return { kind: "tag", name: tag[1].toLowerCase() };
    const marker = markerPattern.exec(line);
    if (marker) return { kind: "marker", name: marker[1].toLowerCase() };
    const oldTag = oldTagPattern.exec(line);
    if (oldTag) return { kind: "oldTag", name: oldTag[1].toLowerCase() };
    const item = listPattern.exec(line);
    if (item && item[2]) return { kind: "todo", indent: indentWidth(item[1]), checked: item[2].toLowerCase() === "x", text: item[3] };
    if (item) return { kind: "bullet", indent: indentWidth(item[1]), text: item[3] };
    return { kind: "text" };
  }

  /** The fence marker a line opens a code block with, or "". A backtick fence cannot carry backticks in its info string. @param {string} line */
  function openingFence(line) {
    const match = fencePattern.exec(line);
    return match && !(match[1][0] === "`" && match[2].includes("`")) ? match[1] : "";
  }

  /** @param {string} line @param {string} marker */
  function closesFence(line, marker) {
    const match = fencePattern.exec(line);
    return Boolean(match && match[1][0] === marker[0] && match[1].length >= marker.length && !match[2].trim());
  }

  /**
   * Classifies lines in order. Lines between an opening and a closing code fence are code, whatever they look like,
   * except a tab, feature, or task heading: a code block never reaches past one, so it cannot swallow structure.
   * An opening fence without a closing one before that heading or the end has `closed: false` and runs up to it.
   * @param {string[]} lines @returns {MDLine[]}
   */
  function classify(lines) {
    /** @type {MDLine[]} */
    const result = [];
    for (let index = 0; index < lines.length; index++) {
      const marker = openingFence(lines[index]);
      if (!marker) {
        result.push(lineKind(lines[index]));
        continue;
      }
      let end = index + 1;
      while (end < lines.length && !closesFence(lines[end], marker) && lineKind(lines[end]).kind !== "heading") end++;
      const closed = end < lines.length && closesFence(lines[end], marker);
      result.push({ kind: "fence", closed });
      for (let code = index + 1; code < end; code++) result.push({ kind: "code" });
      if (closed) result.push({ kind: "fence" });
      index = closed ? end : end - 1;
    }
    return result;
  }

  /** Whether a blank line inside a note keeps the note open: only a list, a group, or another note closes it. @param {MDLine[]} lines @param {number} index */
  function noteContinuesAfterBlank(lines, index) {
    for (let next = index + 1; next < lines.length; next++) {
      const line = lines[next];
      if (line.kind === "blank") continue;
      return !(line.kind === "group" || line.kind === "todo" || line.kind === "bullet" || (line.kind === "marker" && (line.name === "info" || line.name === "warn")));
    }
    return false;
  }

  /**
   * Classifies the lines of a task body and marks which #Info or #Warn block each line belongs to. A blank line
   * alone does not close a note: prose after the gap still belongs to the marker above it, and only a list, a group,
   * another note, or the end of the task closes the block. Every consumer of the block extent asks this function, so
   * that the card, the editor fields, and the serialized file agree about which lines belong to a note.
   * @param {string[]} lines @returns {MDTaskLine[]}
   */
  function taskLines(lines) {
    const classified = /** @type {MDTaskLine[]} */ (classify(lines));
    /** @type {"info" | "warn" | null} */
    let note = null;
    classified.forEach((line, index) => {
      if (line.kind === "marker" && (line.name === "info" || line.name === "warn")) note = line.name;
      else if (line.kind === "group") note = null;
      else if (line.kind === "blank" && note && !noteContinuesAfterBlank(classified, index)) {
        line.note = null;
        note = null;
        return;
      }
      line.note = note;
    });
    return classified;
  }

  /** The todos of a task body outside its notes: only a list item with a checkbox is a todo. @param {string[]} lines */
  function taskTodos(lines) {
    return taskLines(lines).flatMap((line, lineIndex) => line.kind === "todo" && !line.note ? [{ lineIndex, checked: Boolean(line.checked) }] : []);
  }

  /** A feature is complete when it has todos outside ignored tasks and every one of them is checked. @param {MDFeature} feature */
  function featureComplete(feature) {
    const todos = feature.tasks.filter(task => !task.ignored).flatMap(task => taskTodos(task.lines));
    return todos.length > 0 && todos.every(todo => todo.checked);
  }

  /** Display text of a todo: the ~ that marks a done todo are not part of its text. @param {MDLine} line */
  function todoText(line) {
    const text = line.text || "";
    return line.checked && /^~.*~$/.test(text) ? text.slice(1, -1) : text;
  }

  /**
   * The todo line in canonical form with the given state, keeping its indentation: a done todo is struck through,
   * reopening removes that strikethrough, and an open todo keeps a strikethrough of its own.
   * @param {string} line @param {boolean} checked
   */
  function writeTodo(line, checked) {
    const kind = lineKind(line);
    if (kind.kind !== "todo") return line;
    const indent = /^\s*/.exec(line)?.[0] || "";
    const raw = kind.text || "";
    const struck = /^~.*~$/.test(raw);
    const text = checked ? (struck || !raw ? raw : `~${raw}~`) : kind.checked && struck ? raw.slice(1, -1) : raw;
    return `${indent}- [${checked ? "x" : " "}]${text ? ` ${text}` : ""}`;
  }

  app.grammar = { classify, taskLines, taskTodos, featureComplete, todoText, writeTodo, lineKind };
})(window.MDManager);
