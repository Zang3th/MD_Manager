const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const esbuild = require("esbuild");
const { bundleForTests } = require("@zang3th/md-libs/harness/build");
const load = require("./load-classic");

const { markdown } = load("domain/grammar.js", "io/markdown.js");
/** Paragraph, list, and code blocks of every group, in order. @param {any} content @returns {any[]} */
const textBlocks = content => content.blocks.filter((/** @type {any} */ block) => block.type === "group").flatMap((/** @type {any} */ block) => block.descriptions);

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

test("taskContent separates groups, notes, paragraphs, indentation, and todo syntax, with text before the first label in the untitled group", () => {
  const content = markdown.taskContent({ lines: ["intro", "#Warn", "  - nested", "paragraph", "#### Phase", "description", "+ [X] done"] });
  assert.deepEqual(Array.from(content.blocks, x => x.type), ["group", "note", "group"]);
  assert.equal(content.blocks[0].descriptions[0].text, "intro");
  assert.equal(content.blocks[1].items[0].indent, 2);
  assert.equal(content.blocks[1].items[1].paragraph, true);
  assert.equal(content.blocks[2].descriptions[0].text, "description");
  assert.equal(content.todos[0].checked, true);
});

test("a blank line ends an info or warn block only when a list follows it", () => {
  const continued = markdown.taskContent({ lines: ["#Warn", "- careful", "", "still the warning"] });
  const continuedWarn = continued.blocks.find((/** @type {any} */ block) => block.type === "note");
  assert.deepEqual(Array.from(continuedWarn.items, (/** @type {any} */ item) => item.text), ["careful", "still the warning"]);
  assert.equal(textBlocks(continued).length, 0);

  const ended = markdown.taskContent({ lines: ["#Warn", "- careful", "", "- [ ] real todo"] });
  const endedWarn = ended.blocks.find((/** @type {any} */ block) => block.type === "note");
  assert.deepEqual(Array.from(endedWarn.items, (/** @type {any} */ item) => item.text), ["careful"]);
  assert.deepEqual(Array.from(ended.todos, (/** @type {any} */ todo) => todo.text), ["real todo"]);
});

test("prose does not reattach to a block that a todo list already closed", () => {
  const content = markdown.taskContent({ lines: ["#Warn", "- careful", "", "- [ ] todo", "", "trailing prose"] });
  const warn = content.blocks.find((/** @type {any} */ block) => block.type === "note");
  assert.deepEqual(Array.from(warn.items, (/** @type {any} */ item) => item.text), ["careful"]);
  assert.deepEqual(Array.from(textBlocks(content), (/** @type {any} */ block) => block.text), ["trailing prose"]);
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
  assert.equal(bootstrap.blocks[0].descriptions.length, 0);

  const editing = taskOf("Editor Experience", "Markdown editing");
  assert.deepEqual(
    Array.from(editing.blocks.find((/** @type {any} */ block) => block.type === "note" && block.noteType === "warn").items, (/** @type {any} */ item) => item.text.slice(0, 24)),
    ["Unsaved lorem ipsum cont", "This active task mixes c", "It also renders ~obsolet"]);
  assert.equal(editing.blocks[0].descriptions.length, 0);

  const untagged = taskOf("Release Validation", "Cross-platform checks");
  assert.deepEqual(Array.from(untagged.blocks[0].descriptions, (/** @type {any} */ block) => block.text.slice(0, 20)), ["At vero eos et accus"]);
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
  assert.deepEqual(Array.from(content.blocks, block => block.type), ["group", "group"]);
  assert.equal(content.blocks[0].descriptions[0].text, "**Bold text**");
  assert.equal(content.blocks[1].title, "Section");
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

test("serialization preserves newline style, keeps the backlog last, and writes a changed task with canonical todos and its plain list items", () => {
  const value = markdown.parse("# P\r\n\r\n## Now\r\n### Work\r\n- [x] complete\r\n\r\n#Backlog\r\n## Later\r\n### T\r\n  + old\r\n* [x] done\r\n- open\r\n#Info\r\n- parent\r\n  + nested");
  value.features.reverse();
  value.features.find((/** @type {any} */ feature) => feature.isBacklog).tasks[0].lines.push("- [ ] added");
  const output = markdown.serialize(value);
  assert.ok(output.includes("\r\n"));
  assert.ok(output.indexOf("## Now") < output.indexOf("#Backlog"));
  assert.match(output, /^ {2}\+ old$/m);
  assert.match(output, /^- \[x\] ~done~$/m);
  assert.match(output, /^- open$/m);
  assert.match(output, /^[ ]{2}\+ nested$/m);
  assert.doesNotMatch(output, /^[ \t]+[+*-] \[[ x]\]/m);
  assert.match(output, /^- \[x\] complete$/m);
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
  assert.equal(serialized, source);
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

test("serialization keeps array copying bounded linearly as task headings grow", () => {
  const metrics = { copied: 0 };
  const context = vm.createContext({ window: { MDManager: {} }, metrics });
  vm.runInContext(bundleForTests({ esbuild, root: path.resolve(__dirname, "../.."), files: ["domain/grammar.js", "io/markdown.js"] }), context);
  vm.runInContext(`
    const originalSlice = Array.prototype.slice;
    Array.prototype.slice = function (...args) {
      const result = originalSlice.apply(this, args);
      metrics.copied += result.length;
      return result;
    };
  `, context);
  const measuredMarkdown = context.window.MDManager.markdown;
  for (const count of [256, 512]) {
    const source = `# P\n\n## F\n${Array.from({ length: count }, (_, i) => `### Task ${i}\n- [ ] Item ${i}\n`).join("\n")}`;
    const project = measuredMarkdown.parse(source);
    metrics.copied = 0;
    const serialized = measuredMarkdown.serialize(project);
    assert.ok(metrics.copied <= source.split("\n").length * 2, `copied ${metrics.copied} elements for ${count} tasks`);
    assert.equal(measuredMarkdown.serialize(measuredMarkdown.parse(serialized)), serialized);
  }
});

test("serialization keeps the BOM, line ending, and final newline of the file and drops blank lines at its end", () => {
  for (const newline of ["\n", "\r\n"]) {
    for (const tail of ["", "\n", "\n\n", "\n \n"]) {
      const end = tail ? "\n" : "";
      const lines = (/** @type {string} */ text) => text.replaceAll("\n", newline);
      assert.equal(markdown.serialize(markdown.parse(lines(`# P\n\n## F\n\n### Empty${tail}`))), lines(`# P\n\n## F\n\n### Empty${end}`));
      assert.equal(markdown.serialize(markdown.parse(lines(`# P\n\n## F\n\n### T\n- [ ] Todo${tail}`))), lines(`# P\n\n## F\n\n### T\n\n- [ ] Todo${end}`));
      assert.equal(markdown.serialize(markdown.parse(lines(`# P${tail}`))), lines(`# P${end}`));
    }
  }
  assert.equal(markdown.serialize(markdown.parse("﻿# P\n\n## F\n")), "﻿# P\n\n## F\n");
  assert.equal(markdown.serialize(markdown.parse("# P\r\r## F\r")), "# P\n\n## F\n");
});

test("heading titles keep a trailing # unless it is a closing sequence after whitespace", () => {
  const project = markdown.parse("# P C#\n\n## Port to C#\n\n### Task F# ##\n#### Group C# #\n- [ ] Todo");
  assert.equal(project.title, "P C#");
  assert.equal(project.features[0].title, "Port to C#");
  assert.equal(project.features[0].tasks[0].title, "Task F#");
  assert.equal(markdown.taskContent(project.features[0].tasks[0]).blocks[1].title, "Group C#");
  assert.equal(markdown.serialize(project), "# P C#\n\n## Port to C#\n\n### Task F#\n\n#### Group C# #\n- [ ] Todo");
});

test("only a checkbox makes a list item a todo, the checkbox alone decides its state, and only a changed task is rewritten", () => {
  const project = markdown.parse("# P\n\n## F\n\n### T\n- [ ] ~Struck but open~\n- [x] Done\n  * [X] Nested done\n- ~Struck bullet~\n- Bullet\n  - Nested bullet");
  const content = markdown.taskContent(project.features[0].tasks[0]);
  assert.deepEqual(Array.from(content.todos, (/** @type {any} */ todo) => [todo.text, todo.checked, todo.indent]), [["~Struck but open~", false, 0], ["Done", true, 0], ["Nested done", true, 2]]);
  const list = textBlocks(content).find((/** @type {any} */ block) => block.type === "list");
  assert.deepEqual(Array.from(list.items, (/** @type {any} */ item) => [item.text, item.indent]), [["~Struck bullet~", 0], ["Bullet", 0], ["Nested bullet", 2]]);
  assert.equal(markdown.serialize(project), "# P\n\n## F\n\n### T\n\n- [ ] ~Struck but open~\n- [x] Done\n  * [X] Nested done\n- ~Struck bullet~\n- Bullet\n  - Nested bullet");
  project.features[0].tasks[0].lines.push("- [ ] Added");
  assert.equal(markdown.serialize(project), "# P\n\n## F\n\n### T\n\n- [ ] ~Struck but open~\n- [x] ~Done~\n  - [x] ~Nested done~\n- ~Struck bullet~\n- Bullet\n  - Nested bullet\n- [ ] Added");
});

test("lines inside a code block are code, never labels, tags, todos, or notes", () => {
  const source = "# P\n\n## F\n\n### T\n\nExample:\n```md\n#### Not a group\n#Ignored\n- [ ] Not a todo\n#Info\n\n~~~\n```\n- [ ] Real todo\n\n### After";
  const project = markdown.parse(source);
  assert.deepEqual(Array.from(project.features, (/** @type {any} */ feature) => feature.title), ["F"]);
  assert.deepEqual(Array.from(project.features[0].tasks, (/** @type {any} */ task) => [task.title, Boolean(task.ignored)]), [["T", false], ["After", false]]);
  const content = markdown.taskContent(project.features[0].tasks[0]);
  assert.deepEqual(Array.from(content.todos, (/** @type {any} */ todo) => todo.text), ["Real todo"]);
  assert.deepEqual(Array.from(textBlocks(content), (/** @type {any} */ block) => [block.type, block.text]), [["paragraph", "Example:"], ["code", "#### Not a group\n#Ignored\n- [ ] Not a todo\n#Info\n\n~~~"]]);
  assert.equal(markdown.serializeChecked(project), source);
  assert.equal(project.warnings.length, 0);
});

test("a code block without a closing fence ends with its task and never hides the headings after it", () => {
  const project = markdown.parse("# P\n\n## F\n\n### T\n- [ ] Open\n```\n- [ ] Code\n#### Code too\n\n### Next\n- [x] Done");
  assert.deepEqual(Array.from(project.features[0].tasks, (/** @type {any} */ task) => task.title), ["T", "Next"]);
  assert.deepEqual(Array.from(markdown.taskContent(project.features[0].tasks[0]).todos, (/** @type {any} */ todo) => todo.text), ["Open"]);
  assert.deepEqual(Array.from(project.warnings, (/** @type {any} */ warning) => [warning.lineNumber, warning.message]), [[7, "Code block is not closed and ends at the next tab, feature, or task heading."]]);
  const saved = markdown.serializeChecked(project);
  assert.equal(markdown.serialize(markdown.parse(saved)), saved);
});

test("notes hold code blocks in tasks and feature headers", () => {
  const project = markdown.parse("# P\n\n## F\n#Info\n```\n- raw\n```\n\n### T\n#Warn\nCheck:\n  ```\n  #### Not a group\n  ```\n\n- [ ] Todo");
  assert.deepEqual(Array.from(project.features[0].notes[0].items, (/** @type {any} */ item) => [item.text, Boolean(item.code)]), [["- raw", true]]);
  const content = markdown.taskContent(project.features[0].tasks[0]);
  const note = content.blocks.find((/** @type {any} */ block) => block.type === "note");
  assert.deepEqual(Array.from(note.items, (/** @type {any} */ item) => [item.text, Boolean(item.code)]), [["Check:", false], ["#### Not a group", true]]);
  assert.deepEqual(Array.from(content.todos, (/** @type {any} */ todo) => todo.text), ["Todo"]);
});

test("an archived feature with open work opens as active with a warning and is saved without #Archived", () => {
  for (const body of ["### Open\n- [ ] pending", "### Notes only\nText"]) {
    const project = markdown.parse(`# P\n\n#Archived\n## Incomplete\n${body}`);
    assert.equal(project.features[0].isArchived, false);
    assert.deepEqual(Array.from(project.warnings, (/** @type {any} */ warning) => warning.lineNumber), [4]);
    assert.match(project.warnings[0].message, /"Incomplete" is not complete and was opened as active/);
    assert.doesNotMatch(markdown.serializeChecked(project), /#Archived/);
  }
});

test("#Ignored applies only directly before a heading", () => {
  const project = markdown.parse("# P\n\n## F\n### T\n#Ignored\nText\n\n### U\n#Ignored\n\n### V");
  assert.deepEqual(Array.from(project.features[0].tasks, (/** @type {any} */ task) => [task.title, Boolean(task.ignored)]), [["T", false], ["U", false], ["V", true]]);
  assert.deepEqual(Array.from(project.warnings, (/** @type {any} */ warning) => [warning.lineNumber, warning.message]), [[5, "#Ignored is only supported directly before a heading and was ignored."]]);
});

test("serializeChecked rejects a project that its file would read back differently", () => {
  const source = "# P\n\n## F\n\n### T\n- [ ] Todo";
  const unchanged = markdown.parse(source);
  assert.equal(markdown.serializeChecked(unchanged), markdown.serialize(unchanged));
  for (const lines of [["Text", "## Smuggled feature", "More"], ["### Smuggled task"], ["# Smuggled tab"], ["#Archived"], ["#Pin"], ["####"]]) {
    const project = markdown.parse(source);
    project.features[0].tasks[0].lines = lines;
    assert.throws(() => markdown.serializeChecked(project), error => isMarkdownError(error), lines.join("\n"));
  }
  const renamed = markdown.parse(source);
  renamed.features[0].title = "Ends with #";
  assert.throws(() => markdown.serializeChecked(renamed), error => isMarkdownError(error));
});

test("editor checks name titles and lines that the file would read as structure", () => {
  assert.equal(markdown.titleProblem("Port to C#"), "");
  assert.equal(markdown.titleProblem("#hashtag first"), "");
  assert.match(markdown.titleProblem("Fix issue #"), /cannot end with #/);
  assert.equal(markdown.textProblem("- [ ] Todo\n#### Group\n#Info\nNote"), null);
  assert.equal(markdown.textProblem("```\n#### Example\n#Archived\n```"), null);
  for (const [text, line] of /** @type {Array<[string, number]>} */ ([["Text\n```js\n## Example", 2], ["```\n## Example\n```", 1], ["Text\n## Feature", 2], ["# Tab", 1], ["a\r\nb\r\n### Task", 3], ["#Archived", 1], [" #ignored", 1], ["#Pin", 1], ["####", 1], ["ok\n\u0001", 2]])) {
    assert.equal(markdown.textProblem(text)?.line, line, text);
  }
});

test("generated documents read back unchanged after their first save", () => {
  const palette = ["", "## Feature", "## Port to C#", "## Closed ##", "### Task", "### Task C#", "#### Group", "#### Group C#", "- [ ] Open", "- [x] Done", "- [X] ~Done~", "- [ ] ~Struck~", "- ~Struck~", "- Bullet", "* Star", "    - Nested", "\t- Tab nested", "1. Ordered", "Paragraph", "  Indented", "#Info", "#Warn", "#Version", "- 1.0.0", "#Date", "- 2026-01-01 - 2026-02-01", "#Pinned", "#Ignored", "#Archived", "#Backlog", "# Tab A", "# Tab B", "  ", "> Quote", "```", "```js", "~~~", "````", "  ```", "| a | b |", "- [ ]", "  - [ ] Nested todo", "  - [x] ~Nested done~", "+ [x] Plus done"];
  let seed = 7;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  let parsed = 0;
  for (let run = 0; run < 4000; run++) {
    const lines = ["# P"];
    for (let count = 3 + Math.floor(random() * 25); count > 0; count--) lines.push(palette[Math.floor(random() * palette.length)]);
    const newline = random() < .5 ? "\n" : "\r\n";
    const source = (random() < .2 ? "﻿" : "") + lines.join(newline) + (random() < .5 ? newline : "");
    let project;
    try { project = markdown.parse(source); } catch (error) {
      assert.ok(isMarkdownError(error), source);
      continue;
    }
    parsed++;
    const saved = markdown.serializeChecked(project);
    assert.equal(markdown.serialize(markdown.parse(saved)), saved, source);
  }
  assert.ok(parsed > 500, `only ${parsed} generated documents parsed`);
});

test("a save writes unchanged tasks and feature headers exactly as they were read", () => {
  const source = "# P\n\n## F\n#Info\n* note\n#Version\n* 1.0\n\n### Kept\n#### Group\n* [X] done\n- [ ] open\n\n\nText\n\n### Edited\n* [x] item";
  const project = markdown.parse(source);
  markdown.taskContent(project.features[0].tasks[0]);
  project.features[0].tasks[1].lines = project.features[0].tasks[1].lines.concat("- [ ] new");
  assert.equal(markdown.serializeChecked(project), "# P\n\n## F\n\n#Info\n* note\n#Version\n* 1.0\n\n### Kept\n\n#### Group\n* [X] done\n- [ ] open\n\n\nText\n\n### Edited\n\n- [x] ~item~\n- [ ] new");
});

test("a code block never reaches past a task heading, so an open fence cannot hide the tasks after it", () => {
  const project = markdown.parse("# P\n\n## F\n\n### A\n\n```\ncode\n\n### B\n\n```js\nx\n```\n\n### C\n\n- [ ] c\n");
  assert.deepEqual(Array.from(project.features[0].tasks, (/** @type {any} */ task) => task.title), ["A", "B", "C"]);
  assert.deepEqual(Array.from(project.warnings, (/** @type {any} */ warning) => warning.lineNumber), [7]);
  const later = markdown.parse("# P\n\n## F\n\n### A\n```\nx\n\n### B\n- [ ] b\n");
  later.features[0].tasks[1].lines = ["- [ ] b", "```", "y", "```"];
  assert.match(markdown.serializeChecked(later), /### A\n\n```\nx\n\n### B\n\n- \[ \] b\n```\ny\n```/);
  const titled = markdown.parse("```\n# P\n\n## F\n\n### A\n\n- [ ] a\n");
  titled.title = "Q";
  assert.match(markdown.serializeChecked(titled), /^```\n\n# Q\n/);
});

test("text before the first list stays before the notes when a task is composed", () => {
  const project = markdown.parse("# P\n\n## F\n\n### T\nPlain text\n\n#Warn\nw\n");
  assert.deepEqual(Array.from(project.features[0].tasks[0].lines), ["Plain text", "", "#Warn", "w"]);
  assert.deepEqual(Array.from(markdown.composeTaskLines({ markdown: "Intro\n- [ ] a\n\n#Info\ni", info: "", warn: "" })), ["Intro", "", "#Info", "i", "", "- [ ] a"]);
});
