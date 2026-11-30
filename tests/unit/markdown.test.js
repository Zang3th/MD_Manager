const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const load = require("./load-classic");

const { markdown } = load("io/markdown.js");

/** @param {unknown} error @param {RegExp} [message] */
function isMarkdownError(error, message) {
  return typeof error === "object" && error !== null &&
    "name" in error && error.name === "MarkdownFormatError" &&
    "message" in error && typeof error.message === "string" && Boolean(error.message) &&
    (!message || message.test(error.message));
}

test("rejects Markdown that cannot be interpreted safely", () => {
  const invalid = [
    "",
    "plain text without a project title",
    "## Feature\n# Project",
    "# Project\n### Orphan task",
    "# P\n## Feature\n# Tab",
    "# Project\ntext\u0000after"
  ];
  for (const source of invalid) {
    assert.throws(() => markdown.parse(source), error => isMarkdownError(error));
  }
});

test("parses project, metadata, notes, tasks, todos, and backlog", () => {
  const value = markdown.parse("# Project\r\n\r\n## Feature\r\n#Version\r\n- 1.2.3\r\n#Date\r\n- 2026-01-01 - 2026-02-01\r\n#Info\r\n- note\r\n### Task\r\n- [x] ~done~\r\n- [ ] open\r\n\r\n#Backlog\r\n## Later\r\n### Deferred\r\n- item");
  assert.equal(value.title, "Project"); assert.equal(value.newline, "\r\n");
  assert.equal(value.features[0].version, "1.2.3");
  assert.equal(value.features[0].dates[0].from, "2026-01-01");
  assert.equal(value.features[0].dates[0].to, "2026-02-01");
  assert.equal(value.features[0].notes[0].items[0].text, "note");
  assert.equal(value.features[1].isBacklog, true);
  assert.deepEqual(Array.from(markdown.taskContent(value.features[0].tasks[0]).todos, x => x.checked), [true, false]);
});

test("taskContent separates groups, notes, paragraphs, indentation, and todo syntax", () => {
  const content = markdown.taskContent({ lines: ["intro", "#Warn", "  - nested", "paragraph", "#### Phase", "description", "+ [X] done"] });
  assert.deepEqual(Array.from(content.blocks, x => x.type), ["group", "paragraph", "note", "group"]);
  assert.equal(content.blocks[2].items[0].indent, 2);
  assert.equal(content.blocks[2].items[1].paragraph, true);
  assert.equal(content.blocks[3].descriptions[0].text, "description");
  assert.equal(content.todos[0].checked, true);
});

test("a blank line ends an info or warn block only when a list follows it", () => {
  const continued = markdown.taskContent({ lines: ["#Warn", "- careful", "", "still the warning"] });
  const continuedWarn = continued.blocks.find((/** @type {any} */ block) => block.type === "note");
  assert.deepEqual(Array.from(continuedWarn.items, (/** @type {any} */ item) => item.text), ["careful", "still the warning"]);
  assert.equal(continued.blocks.filter((/** @type {any} */ block) => block.type === "paragraph").length, 0);

  const ended = markdown.taskContent({ lines: ["#Warn", "- careful", "", "- [ ] real todo"] });
  const endedWarn = ended.blocks.find((/** @type {any} */ block) => block.type === "note");
  assert.deepEqual(Array.from(endedWarn.items, (/** @type {any} */ item) => item.text), ["careful"]);
  assert.deepEqual(Array.from(ended.todos, (/** @type {any} */ todo) => todo.text), ["real todo"]);
});

test("prose does not reattach to a block that a todo list already closed", () => {
  const content = markdown.taskContent({ lines: ["#Warn", "- careful", "", "- [ ] todo", "", "trailing prose"] });
  const warn = content.blocks.find((/** @type {any} */ block) => block.type === "note");
  assert.deepEqual(Array.from(warn.items, (/** @type {any} */ item) => item.text), ["careful"]);
  assert.deepEqual(Array.from(content.blocks.filter((/** @type {any} */ block) => block.type === "paragraph"), (/** @type {any} */ block) => block.text), ["trailing prose"]);
});

test("a group heading ends an info or warn block whatever follows it", () => {
  const content = markdown.taskContent({ lines: ["#Info", "note prose", "", "#### Phase", "description"] });
  const info = content.blocks.find((/** @type {any} */ block) => block.type === "note");
  assert.deepEqual(Array.from(info.items, (/** @type {any} */ item) => item.text), ["note prose"]);
  const group = content.blocks.find((/** @type {any} */ block) => block.type === "group" && block.title === "Phase");
  assert.equal(group.descriptions[0].text, "description");
});

test("a bullet after continued block prose stays block content instead of becoming a todo", () => {
  const lines = ["#Warn", "- careful", "", "still the warning", "- another warning bullet"];
  const content = markdown.taskContent({ lines });
  const warn = content.blocks.find((/** @type {any} */ block) => block.type === "note");
  assert.deepEqual(Array.from(warn.items, (/** @type {any} */ item) => item.text), ["careful", "still the warning", "another warning bullet"]);
  assert.equal(content.todos.length, 0);
  const serialized = markdown.serialize(markdown.parse(["# P", "## F", "### T", ...lines].join("\n")));
  assert.match(serialized, /^- another warning bullet$/m);
  assert.doesNotMatch(serialized, /\[ \] another warning bullet/);
});

test("block extent agrees across task content, editor fields, and serialization", () => {
  const lines = ["#Warn", "- careful", "", "still the warning", "", "- [ ] real todo"];
  const content = markdown.taskContent({ lines });
  const warn = content.blocks.find((/** @type {any} */ block) => block.type === "note");
  assert.deepEqual(Array.from(warn.items, (/** @type {any} */ item) => item.text), ["careful", "still the warning"]);
  assert.deepEqual(Array.from(content.todos, (/** @type {any} */ todo) => todo.text), ["real todo"]);

  const fields = markdown.taskEditorFields(lines);
  assert.equal(fields.warn, "- careful\n\nstill the warning");
  assert.equal(fields.markdown, "- [ ] real todo");

  const serialized = markdown.serialize(markdown.parse(["# P", "## F", "### T", ...lines].join("\n")));
  assert.match(serialized, /#Warn\n- careful\n\nstill the warning\n\n- \[ \] real todo/);
});

test("a block holding a list, a gap, and a paragraph survives repeated serialization", () => {
  const source = ["# P", "", "## F", "", "### T", "", "#Warn", "- careful", "", "still the warning", "", "#### Work", "- [ ] todo"].join("\n");
  const once = markdown.serialize(markdown.parse(source));
  const twice = markdown.serialize(markdown.parse(once));
  assert.equal(twice, once);
  assert.match(once, /- careful\n\nstill the warning/);
});

test("golden file task paragraphs attach to the warn block above them", () => {
  const project = markdown.parse(fs.readFileSync(path.join(__dirname, "../../data/parsing/Layout.md"), "utf8"));
  /** @param {string} featureTitle @param {string} taskTitle */
  const taskOf = (featureTitle, taskTitle) => markdown.taskContent(
    project.features.find((/** @type {any} */ feature) => feature.title === featureTitle)
      .tasks.find((/** @type {any} */ task) => task.title === taskTitle));

  const bootstrap = taskOf("Foundation Complete", "Bootstrap workspace");
  assert.match(bootstrap.blocks.find((/** @type {any} */ block) => block.type === "note" && block.noteType === "warn").items.at(-1).text, /^Lorem ipsum dolor sit amet/);
  assert.equal(bootstrap.blocks.filter((/** @type {any} */ block) => block.type === "paragraph").length, 0);

  const editing = taskOf("Editor Experience", "Markdown editing");
  assert.deepEqual(
    Array.from(editing.blocks.find((/** @type {any} */ block) => block.type === "note" && block.noteType === "warn").items, (/** @type {any} */ item) => item.text.slice(0, 24)),
    ["Unsaved lorem ipsum cont", "This active task mixes c", "It also renders ~obsolet"]);
  assert.equal(editing.blocks.filter((/** @type {any} */ block) => block.type === "paragraph").length, 0);

  const untagged = taskOf("Release Validation", "Cross-platform checks");
  assert.deepEqual(Array.from(untagged.blocks.filter((/** @type {any} */ block) => block.type === "paragraph"), (/** @type {any} */ block) => block.text.slice(0, 20)), ["At vero eos et accus"]);
});

test("taskContent preserves repeated descriptions and todo lists within a label", () => {
  const content = markdown.taskContent({ lines: ["#### AA", "Geometry.", "- [ ] segments", "Shader AA.", "- [ ] smoothstep", "- [ ] distance", "MSAA.", "- [ ] samples"] });
  const group = content.blocks[1];
  assert.deepEqual(Array.from(group.sections, section => ({
    descriptions: Array.from(section.descriptions, description => description.text),
    todos: Array.from(section.todos, todo => todo.text)
  })), [
    { descriptions: ["Geometry."], todos: ["segments"] },
    { descriptions: ["Shader AA."], todos: ["smoothstep", "distance"] },
    { descriptions: ["MSAA."], todos: ["samples"] }
  ]);
  assert.deepEqual(Array.from(content.todos, todo => todo.text), ["segments", "smoothstep", "distance", "samples"]);
});

test("task labels use level-four headings while standalone bold text stays a paragraph", () => {
  const content = markdown.taskContent({ lines: ["**Bold text**", "#### Section", "description", "- [ ] item"] });
  assert.deepEqual(Array.from(content.blocks, block => block.type), ["group", "paragraph", "group"]);
  assert.equal(content.blocks[1].text, "**Bold text**");
  assert.equal(content.blocks[2].title, "Section");
});

test("task editor composes info and warn before Markdown without trailing blank lines", () => {
  const fields = markdown.taskEditorFields(["", "- [ ] todo", "", "#Info", "- detail", "", "#Warn", "warning", ""]);
  assert.deepEqual({ ...fields }, { markdown: "- [ ] todo", info: "- detail", warn: "warning" });
  assert.deepEqual(Array.from(markdown.composeTaskLines(fields)), ["#Info", "- detail", "", "#Warn", "warning", "", "- [ ] todo"]);
});

test("parsing, ordinary serialization, and editors share canonical feature and task ordering", () => {
  const featureLines = ["#Warn", "feature warning", "#Info", "feature info", "#Version", "- 1.2.3", "#Date", "- 2026-08-12"];
  const taskLines = ["#### Work", "- [ ] todo", "#Warn", "task warning", "#Info", "task info"];
  const project = markdown.parse(["# P", "## F", ...featureLines, "### T", ...taskLines].join("\n"));
  const feature = project.features[0];
  const task = feature.tasks[0];
  const editorFeature = markdown.composeFeatureMetadata(markdown.featureEditorFields(featureLines));
  const editorTaskLines = markdown.composeTaskLines(markdown.taskEditorFields(taskLines));

  assert.deepEqual(Array.from(feature.headerLines), Array.from(editorFeature.headerLines));
  assert.deepEqual(Array.from(task.lines), Array.from(editorTaskLines));
  assert.deepEqual(Array.from(task.lines), ["#Info", "task info", "", "#Warn", "task warning", "", "#### Work", "- [ ] todo"]);
  assert.equal(markdown.taskContent(task).todos.length, 1);

  feature.headerLines = featureLines;
  task.lines = taskLines;
  const serialized = markdown.serialize(project);
  const serializedFeature = serialized.slice(serialized.indexOf("## F"), serialized.indexOf("### T"));
  const serializedTask = serialized.slice(serialized.indexOf("### T"));
  assert.ok(serializedFeature.indexOf("#Version") < serializedFeature.indexOf("#Info"));
  assert.ok(serializedFeature.indexOf("#Info") < serializedFeature.indexOf("#Warn"));
  assert.ok(serializedTask.indexOf("#Info") < serializedTask.indexOf("#Warn"));
  assert.ok(serializedTask.indexOf("#Warn") < serializedTask.indexOf("#### Work"));
});

test("info and warn are limited to one marker per task and feature", () => {
  const taskLines = markdown.composeTaskLines({ markdown: "- [ ] todo\n#Info\n- embedded\n#Warn\n- embedded warning", info: "- explicit", warn: "- explicit warning" });
  assert.equal(Array.from(taskLines).filter((/** @type {string} */ line) => line === "#Info").length, 1);
  assert.equal(Array.from(taskLines).filter((/** @type {string} */ line) => line === "#Warn").length, 1);
  const task = markdown.taskContent({ lines: ["#Info", "first", "#Info", "second", "#Warn", "one", "#Warn", "two"] });
  assert.equal(task.blocks.filter((/** @type {any} */ block) => block.type === "note" && block.noteType === "info").length, 1);
  assert.equal(task.blocks.filter((/** @type {any} */ block) => block.type === "note" && block.noteType === "warn").length, 1);

  const feature = markdown.composeFeatureMetadata({ metadata: "#Version\n- 1.0.0\n#Info\n- embedded\n#Warn\n- embedded warning", info: "- explicit", warn: "- explicit warning" });
  assert.equal(feature.headerLines.filter((/** @type {string} */ line) => line === "#Info").length, 1);
  assert.equal(feature.headerLines.filter((/** @type {string} */ line) => line === "#Warn").length, 1);
  const parsed = markdown.parse("# P\n## F\n#Info\n- first\n#Info\n- second\n#Warn\n- one\n#Warn\n- two");
  assert.equal(parsed.features[0].notes.filter((/** @type {any} */ note) => note.type === "info").length, 1);
  assert.equal(parsed.features[0].notes.filter((/** @type {any} */ note) => note.type === "warn").length, 1);
});

test("feature metadata Markdown keeps source lines and derives supported fields", () => {
  const feature = markdown.parseFeatureMetadata("\n#Version\n- 2.0.0\n#Date\n- 2027-01-01 - 2027-06-30\n#Warn\n- review\ncustom: retained\n");
  assert.deepEqual(Array.from(feature.headerLines), ["#Version", "- 2.0.0", "#Date", "- 2027-01-01 - 2027-06-30", "", "#Warn", "- review", "custom: retained"]);
  assert.equal(feature.version, "2.0.0");
  assert.deepEqual({ ...feature.dates[0] }, { from: "2027-01-01", to: "2027-06-30" });
  assert.equal(feature.notes[0].items[0].text, "review");
});

test("feature metadata preserves multiple European two-digit date ranges", () => {
  const feature = markdown.parseFeatureMetadata("#Date\n- 09.12.25 - 06.01.26\n- 21.05.26 - 05.06.26");
  assert.deepEqual(Array.from(feature.dates, range => ({ ...range })), [
    { from: "09.12.25", to: "06.01.26" },
    { from: "21.05.26", to: "05.06.26" }
  ]);
});

test("Ignored preserves but hides the following feature or task", () => {
  const source = "# P\n\n#Ignored\n## Hidden Feature\n### Child\n- [ ] hidden\n\n## Visible Feature\n#Ignored\n### Hidden Task\n- [ ] hidden\n\n### Visible Task\n- [ ] shown";
  const project = markdown.parse(source);
  assert.equal(project.features[0].ignored, true);
  assert.equal(project.features[1].ignored, false);
  assert.equal(project.features[1].tasks[0].ignored, true);
  assert.equal(project.features[1].tasks[1].ignored, false);
  const reparsed = markdown.parse(markdown.serialize(project));
  assert.equal(reparsed.features[0].ignored, true);
  assert.equal(reparsed.features[1].tasks[0].ignored, true);
  assert.equal((markdown.serialize(project).match(/#Ignored/g) || []).length, 2);
});

test("only the first #Pinned is used and duplicate pins produce a warning", () => {
  const project = markdown.parse("# P\n\n#Pinned\n## First\n### A\n- [ ] one\n\n#Pinned\n## Second\n### B\n- [ ] two");
  assert.equal(project.features[0].isPinned, true);
  assert.equal(project.features[1].isPinned, false);
  assert.equal(project.warnings.length, 1);
  assert.match(project.warnings[0].message, /multiple #Pinned tags/i);
  const serialized = markdown.serialize(project);
  assert.equal((serialized.match(/^#Pinned$/gm) || []).length, 1);
  assert.match(serialized, /#Pinned\n## First/);
});

test("#Pinned outside feature level is ignored with a warning", () => {
  const project = markdown.parse("# P\n\n## Feature\n#Pinned\n### Task\n- [ ] work");
  assert.equal(project.features[0].isPinned, false);
  assert.equal(project.warnings.length, 1);
  assert.match(project.warnings[0].message, /only supported directly before a feature heading/i);
  assert.doesNotMatch(markdown.serialize(project), /#Pinned/);
});

test("#Pinned cannot pin the backlog or an archived feature, or be serialized on them", () => {
  const parsed = markdown.parse("# P\n\n#Archived\n#Pinned\n## Done\n### Task\n- [x] ~work~\n\n#Backlog\n#Pinned\n## Later\n### Task\n- [ ] work");
  assert.equal(parsed.features[0].isPinned, false);
  assert.equal(parsed.features[1].isPinned, false);
  const messages = Array.from(parsed.warnings, (/** @type {any} */ warning) => warning.message).join("\n");
  assert.match(messages, /cannot be used on an archived feature/i);
  assert.match(messages, /cannot be used on the backlog/i);
  parsed.features.forEach((/** @type {any} */ feature) => { feature.isPinned = true; });
  assert.doesNotMatch(markdown.serialize(parsed), /#Pinned/);
});

test("serialization preserves newline style, keeps the backlog last, and normalizes todos", () => {
  const value = markdown.parse("# P\r\n\r\n## Now\r\n### Work\r\n- [x] complete\r\n\r\n#Backlog\r\n## Later\r\n### T\r\n  + old\r\n* [x] done\r\n- open\r\n#Info\r\n- parent\r\n  + nested");
  value.features.reverse();
  const output = markdown.serialize(value);
  assert.ok(output.includes("\r\n"));
  assert.ok(output.indexOf("## Now") < output.indexOf("#Backlog"));
  assert.match(output, /^- \[ \] old$/m);
  assert.match(output, /^- \[x\] ~done~$/m);
  assert.match(output, /^- \[ \] open$/m);
  assert.match(output, /^[ ]{2}\+ nested$/m);
  assert.doesNotMatch(output, /^[ \t]+[+*-] \[[ x]\]/m);
  assert.match(output, /^- \[x\] ~complete~$/m);
});

test("archived features keep their position in the file and canonical marker order", () => {
  const source = "# P\n\n## Late\n#Version\n- 2.0.0\n### Work\n- [ ] open\n\n#Ignored\n#Archived\n## Early\n#Version\n- 1.0.0\n### Done\n- [x] ~done~\n\n#Archived\n## Middle\n### Done\n- [x] ~done~\n\n## Last\n### Work\n- [ ] open";
  const project = markdown.parse(source);
  assert.deepEqual(Array.from(project.features, (/** @type {any} */ feature) => [feature.title, feature.isArchived, feature.ignored]), [["Late", false, false], ["Early", true, true], ["Middle", true, false], ["Last", false, false]]);
  const output = markdown.serialize(project);
  assert.deepEqual(Array.from(output.matchAll(/^## (.+)$/gm), match => match[1]), ["Late", "Early", "Middle", "Last"]);
  assert.match(output, /#Archived\n#Ignored\n## Early/);
  assert.equal(markdown.serialize(markdown.parse(output)), output);
});

test("archive and backlog markers define behavior independently of display names", () => {
  const project = markdown.parse("# P\n\n#Archived\n## Shipped release\n### Done\n- [x] complete\n\n#Backlog\n## Later queue\n### Deferred\n- [ ] pending");
  assert.equal(project.features.find((/** @type {any} */ feature) => feature.isBacklog).title, "Later queue");
  assert.equal(project.features.find((/** @type {any} */ feature) => feature.isArchived).title, "Shipped release");
});

test("format errors name the line of archive, backlog, and marker violations", () => {
  /** @type {Array<[string, RegExp, number]>} */
  const cases = [
    ["# P\n\n#Archived\n## Incomplete\n### Open\n- [ ] pending", /not 100% complete/i, 4],
    ["# P\n\n#Backlog\n## A\n\n#Backlog\n## B", /more than one backlog/i, 7],
    ["# P\n\n#Backlog\n## Later\n\n## After", /must be the last feature/i, 6],
    ["# P\n\n#Backlog\n#Archived\n## Later\n### Done\n- [x] done", /backlog cannot be archived/i, 5],
    ["# P\n\n#Backlog\n## Later\n#Info\n- note\n### Task", /backlog cannot contain/i, 5],
    ["# P\n\n#Backlog\n## Later\ntext\n### Task", /backlog cannot contain/i, 5],
    ["# P\n\n## F\n#Archived\n### Task\n- [x] done", /#Archived must stand directly before a feature heading/i, 4],
    ["# P\n\n#Backlog\ntext\n## Later", /#Backlog must stand directly before a feature heading/i, 3],
    ["# P\n\n## F\n\n#Archived", /#Archived must stand directly before a feature heading/i, 5]
  ];
  for (const [source, message, lineNumber] of cases) {
    assert.throws(() => markdown.parse(source), (/** @type {any} */ error) => isMarkdownError(error, message) && error.lineNumber === lineNumber, source);
  }
});

test("files in the old format fail with an error that names the replacement", () => {
  /** @type {Array<[string, RegExp, number]>} */
  const cases = [
    ["# P\n\n## F\n\n#Archive\n# Archive\n## Done", /#Archive sections are no longer supported\. Mark archived features with #Archived\./, 5],
    ["# P\n\n#Pin\n## F", /#Pin is no longer supported\. Use #Pinned\./, 3],
    ["# P\n\n## F\n#ignore\n### T", /#Ignore is no longer supported\. Use #Ignored\./, 4]
  ];
  for (const [source, message, lineNumber] of cases) {
    assert.throws(() => markdown.parse(source), (/** @type {any} */ error) => isMarkdownError(error, message) && error.lineNumber === lineNumber, source);
  }
});

test("further level-one headings start tabs that keep their features, empty and ignored tabs included", () => {
  const source = "# P\n\n# One\n\n## A\n\n### Task\n\n- [ ] a\n\n#Ignored\n# Hidden\n\n## B\n\n# Empty\n\n#Backlog\n## Backlog\n\n### Later\n\n- [ ] later";
  const project = markdown.parse(source);
  assert.deepEqual(Array.from(project.tabs, (/** @type {any} */ tab) => [tab.title, tab.ignored]), [["One", false], ["Hidden", true], ["Empty", false]]);
  assert.deepEqual(Array.from(project.features, (/** @type {any} */ feature) => [feature.title, feature.tab?.title ?? null]), [["A", "One"], ["B", "Hidden"], ["Backlog", null]]);
  const output = markdown.serialize(project);
  assert.equal(output, source);
  project.features.reverse();
  assert.equal(markdown.serialize(project), source);
});

test("tab format errors name their line", () => {
  /** @type {Array<[string, RegExp, number]>} */
  const cases = [
    ["# P\n\n# One\n## A\n\n# One\n## B", /Tab "One" appears more than once/, 6],
    ["# P\n\n# One\ntext\n## A", /tab cannot contain text/i, 4],
    ["# P\n\n# One\n#Info\n- note\n## A", /tab cannot contain text/i, 4],
    ["# P\n\n## Loose\n\n# One\n## A", /every feature must stand inside a tab/i, 3],
    ["# P\n\n# One\n## A\n\n#Backlog\n## Backlog\n\n# Two", /backlog must follow the last tab/i, 9],
    ["# P\n\n# One\n## A\n\n# Two\n### Orphan", /Task heading appears before feature heading/i, 7]
  ];
  for (const [source, message, lineNumber] of cases) {
    assert.throws(() => markdown.parse(source), (/** @type {any} */ error) => isMarkdownError(error, message) && error.lineNumber === lineNumber, source);
  }
});

test("#Pinned is unique per tab and duplicates warn with the tab name", () => {
  const project = markdown.parse("# P\n\n# One\n#Pinned\n## A\n#Pinned\n## B\n\n# Two\n#Pinned\n## C");
  assert.deepEqual(Array.from(project.features, (/** @type {any} */ feature) => Boolean(feature.isPinned)), [true, false, true]);
  assert.equal(project.warnings.length, 1);
  assert.match(project.warnings[0].message, /^Tab "One" contains multiple #Pinned tags/);
});

test("docs/Roadmap.md opens in the current format", () => {
  const project = markdown.parse(fs.readFileSync(path.join(__dirname, "../../docs/Roadmap.md"), "utf8"));
  assert.equal(project.warnings.length, 0);
  assert.equal(project.features.at(-1).isBacklog, true);
  assert.equal(project.features.find((/** @type {any} */ feature) => feature.isArchived).title, "Prototyp");
});

test("data/parsing/Layout.md is the parsing golden file and round-trips without losing information", () => {
  const source = fs.readFileSync(path.join(__dirname, "../../data/parsing/Layout.md"), "utf8");
  const first = markdown.parse(source);
  const serialized = markdown.serialize(first);
  const second = markdown.parse(serialized);
  const serializedAgain = markdown.serialize(second);
  const third = markdown.parse(serializedAgain);

  const regularFeatures = first.features.filter((/** @type {any} */ feature) => !feature.isBacklog && !feature.isArchived);
  const backlog = first.features.find((/** @type {any} */ feature) => feature.isBacklog);
  const archivedFeatures = first.features.filter((/** @type {any} */ feature) => feature.isArchived);
  assert.equal(regularFeatures.length, 7);
  assert.equal(backlog.tasks.length, 3);
  assert.equal(backlog.headerLines.length, 0);
  assert.equal(first.newline, "\n");
  assert.doesNotMatch(serialized, /\r\n/);
  assert.deepEqual(Array.from(first.features, (/** @type {any} */ feature) => feature.title), ["Archived Version Fixture", "Archived Date Fixture", "Archived Ignored Fixture", "Foundation Complete", "Editor Experience", "Archived Metadata-free Fixture", "Release Validation", "Hidden Feature Fixture", "Empty Feature Fixture", "Planned Follow-up", "Experimental Prototype", "Backlog"]);
  assert.deepEqual(Array.from(first.tabs, (/** @type {any} */ tab) => [tab.title, tab.ignored]), [["Current Cycle", false], ["Next Cycle", false], ["Hidden Experiments", true], ["Empty Cycle", false]]);
  assert.deepEqual(Array.from(first.features, (/** @type {any} */ feature) => feature.tab?.title ?? null), [...Array(9).fill("Current Cycle"), "Next Cycle", "Hidden Experiments", null]);
  assert.match(serialized, /- \[ \] Plan the next lorem ipsum cycle\n\n#Ignored\n# Hidden Experiments\n/);
  assert.equal(archivedFeatures[0].version, "0.8.0");
  assert.equal(archivedFeatures[1].dates[0].from, "2025-10-01");
  assert.equal(archivedFeatures[2].ignored, true);
  assert.equal(archivedFeatures[2].tasks[0].title, "Ignored archive task");
  assert.equal(archivedFeatures[3].version, "");
  assert.equal(archivedFeatures[3].dates.length, 0);
  assert.equal(regularFeatures.find((/** @type {any} */ feature) => feature.title === "Editor Experience").isPinned, true);
  assert.equal(regularFeatures.find((/** @type {any} */ feature) => feature.title === "Hidden Feature Fixture").ignored, true);
  assert.equal(regularFeatures.find((/** @type {any} */ feature) => feature.title === "Empty Feature Fixture").tasks.length, 0);
  assert.equal(regularFeatures[1].tasks.find((/** @type {any} */ task) => task.title === "Internal migration fixture").ignored, true);
  assert.match(source, /^#### Formatting toolbar$/m);
  assert.match(source, /\*\*bold context\*\*/);
  assert.match(source, /\*italic nuance\*/);
  assert.match(source, /~obsolete wording~/);
  assert.match(source, /`inline code`/);
  assert.match(source, /\[reference URL\]\(https:\/\/example\.com\/bootstrap\)/);
  assert.match(source, /- \[x\] ~Create the canonical local folders~/);
  assert.match(source, /#Info[\s\S]+#Warn/);
  for (const tag of ["#Pinned", "#Ignored", "#Backlog", "#Archived", "#Version", "#Date", "#Info", "#Warn"]) {
    assert.match(source, new RegExp(`^${tag}$`, "m"));
  }
  assert.match(serialized, /#Backlog\n## Backlog[\s\S]*$/);
  assert.deepEqual(second, first);
  assert.equal(serializedAgain, serialized);
  assert.deepEqual(third, second);
});

test("serialization remains stable across repeated LF and CRLF round trips", () => {
  for (const newline of ["\n", "\r\n"]) {
    const source = ["# Project", "", "## Feature", "### Task", "- [ ] Todo"].join(newline);
    const first = markdown.serialize(markdown.parse(source));
    const second = markdown.serialize(markdown.parse(first));
    assert.equal(second, first);
    assert.equal(markdown.parse(second).newline, newline);
  }
});
