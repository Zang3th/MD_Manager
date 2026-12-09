const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./load-classic");

const { domain } = load("domain/grammar.js", "domain/timeline.js", "domain/project.js");
/** @returns {{features: any[]}} */
const project = () => ({ features: [
  { title: "A", headerLines: [], dates: [], notes: [], tasks: [{ title: "A1", lines: ["- [ ] one", "#### Next", "- [ ] two"] }] },
  { title: "B", headerLines: [], dates: [], notes: [], tasks: [{ title: "B1", lines: ["- [ ] three"] }] },
  { title: "Backlog", headerLines: [], dates: [], notes: [], isBacklog: true, tasks: [] }
] });

test("features move without crossing the backlog", () => {
  const value = project(); domain.moveFeature(value, value.features[0], 99);
  assert.deepEqual(value.features.map(x => x.title), ["B", "A", "Backlog"]);
  domain.moveFeature(value, value.features[2], 0);
  assert.deepEqual(value.features.map(x => x.title), ["B", "A", "Backlog"]);
});

test("pinning is unique, reversible, and not retained by feature copies", () => {
  const value = project();
  assert.equal(domain.setFeaturePinned(value, value.features[0], true), true);
  assert.deepEqual(value.features.map(feature => Boolean(feature.isPinned)), [true, false, false]);
  assert.equal(domain.setFeaturePinned(value, value.features[1], true), true);
  assert.deepEqual(value.features.map(feature => Boolean(feature.isPinned)), [false, true, false]);
  assert.equal(domain.setFeaturePinned(value, value.features[1], false), true);
  assert.deepEqual(value.features.map(feature => Boolean(feature.isPinned)), [false, false, false]);
  value.features[0].isPinned = true;
  assert.equal(domain.copyFeature(value.features[0]).isPinned, false);
  assert.equal(domain.setFeaturePinned(value, value.features[2], true), false);
});

test("inserting past the end clamps features before the backlog and tasks to the end of their feature", () => {
  const value = project();
  domain.insertFeature(value, 99, { title: "C", headerLines: [], version: "", dates: [], notes: [], tasks: [], isBacklog: false });
  domain.insertTask(value.features[0], 99, { title: "A2", lines: ["- [ ] added"] });
  assert.deepEqual(value.features.map(feature => feature.title), ["A", "B", "C", "Backlog"]);
  assert.deepEqual(value.features[0].tasks.map((/** @type {any} */ task) => task.title), ["A1", "A2"]);
});

test("copied features and tasks reset completed todos and insert at requested positions", () => {
  const value = project();
  value.features[0].tasks[0].lines[0] = "- [x] ~one~";
  const taskCopy = domain.copyTask(value.features[0].tasks[0]);
  const featureCopy = domain.copyFeature(value.features[0]);
  domain.insertTask(value.features[1], 0, taskCopy);
  domain.insertFeature(value, 1, featureCopy);
  assert.deepEqual(taskCopy.lines, ["- [ ] one", "#### Next", "- [ ] two"]);
  assert.deepEqual(featureCopy.tasks[0].lines, ["- [ ] one", "#### Next", "- [ ] two"]);
  assert.deepEqual(value.features.map(feature => feature.title), ["A", "A", "B", "Backlog"]);
  assert.deepEqual(value.features[2].tasks.map((/** @type {any} */ task) => task.title), ["A1", "B1"]);
});

test("feature titles and complete task drafts update only their target", () => {
  const value = project();
  domain.updateFeature(value.features[0], "Renamed Feature", { headerLines: ["#Info", "- changed"], version: "2.0.0", dates: [], notes: [], tasks: [], title: "", isBacklog: false });
  domain.updateTask(value.features[0].tasks[0], { title: "Renamed Task", lines: ["#Info", "edited", "- [ ] new"] });
  assert.equal(value.features[0].title, "Renamed Feature");
  assert.deepEqual(value.features[0].tasks[0], { title: "Renamed Task", lines: ["#Info", "edited", "- [ ] new"] });
  assert.equal(value.features[1].title, "B");
});

test("tasks move within and between features", () => {
  const value = project();
  domain.moveTask(value.features[0].tasks[0], value.features[0], value.features[1], 1);
  assert.equal(value.features[0].tasks.length, 0);
  assert.deepEqual(value.features[1].tasks.map((/** @type {any} */ x) => x.title), ["B1", "A1"]);
});

test("archiving and unarchiving only toggle the flag, keep the position, and reject individual task moves", () => {
  const value = project();
  value.features[0].tasks[0].lines = ["- [x] ~one~", "#### Next", "- [x] ~two~"];
  value.features[0].isPinned = true;
  assert.equal(domain.archiveFeature(value.features[0]), true);
  assert.deepEqual(value.features.map(feature => [feature.title, Boolean(feature.isArchived), Boolean(feature.isPinned)]), [["A", true, false], ["B", false, false], ["Backlog", false, false]]);
  assert.equal(domain.moveTask(value.features[1].tasks[0], value.features[1], value.features[0], 0), false);
  assert.equal(value.features[1].tasks.length, 1);
  assert.equal(domain.restoreArchivedFeature(value, value.features[0], true), true);
  assert.deepEqual(value.features.map(feature => [feature.title, Boolean(feature.isArchived), Boolean(feature.isPinned)]), [["A", false, true], ["B", false, false], ["Backlog", false, false]]);
  assert.equal(domain.archiveFeature(value.features[0]), true);
  assert.equal(domain.unarchiveFeature(value.features[0]), true);
  assert.deepEqual(value.features.map(feature => [feature.title, Boolean(feature.isArchived)]), [["A", false], ["B", false], ["Backlog", false]]);
  assert.equal(domain.unarchiveFeature(value.features[0]), false);
});

test("features move and insert across archived features but never behind the backlog", () => {
  /** @type {{features: any[]}} */
  const value = { features: [
    { title: "A", tasks: [] },
    { title: "Old", isArchived: true, tasks: [] },
    { title: "B", tasks: [] },
    { title: "Backlog", isBacklog: true, tasks: [] }
  ] };
  assert.equal(domain.moveFeature(value, value.features[0], 2), true);
  assert.deepEqual(value.features.map(x => x.title), ["Old", "B", "A", "Backlog"]);
  assert.equal(domain.moveFeature(value, value.features[0], 2), false);
  domain.insertFeature(value, 99, { title: "C", tasks: [] });
  assert.deepEqual(value.features.map(x => x.title), ["Old", "B", "A", "C", "Backlog"]);
});

test("the workspace keeps file order and shows archived features at their position", () => {
  /** @type {{features: any[]}} */
  const value = { features: [
    { title: "A", tasks: [] },
    { title: "Old", isArchived: true, tasks: [] },
    { title: "Hidden", isArchived: true, ignored: true, tasks: [] },
    { title: "B", tasks: [] },
    { title: "Backlog", isBacklog: true, tasks: [] }
  ] };
  assert.deepEqual(Array.from(domain.workspaceFeatures(value, false), (/** @type {any} */ x) => x.title), ["A", "B"]);
  assert.deepEqual(Array.from(domain.workspaceFeatures(value, true), (/** @type {any} */ x) => x.title), ["A", "Old", "B"]);
});

test("the archive lists done features in file order, then archived features sorted for display", () => {
  const done = ["- [x] ~done~"];
  /** @type {{features: any[]}} */
  const value = { features: [
    { title: "Ten", version: "10.0.0", dates: [], isArchived: true, tasks: [{ title: "T", lines: done }] },
    { title: "Done", version: "", dates: [], tasks: [{ title: "T", lines: done }] },
    { title: "Two", version: "2.0.0", dates: [], isArchived: true, tasks: [{ title: "T", lines: done }] },
    { title: "Open", version: "", dates: [], tasks: [{ title: "T", lines: ["- [ ] open"] }] }
  ] };
  assert.deepEqual(Array.from(domain.archiveTimelineFeatures(value, false), (/** @type {any} */ x) => x.title), ["Two", "Ten"]);
  assert.deepEqual(Array.from(domain.archiveTimelineFeatures(value, true), (/** @type {any} */ x) => x.title), ["Done", "Two", "Ten"]);
});

test("incomplete features cannot be archived", () => {
  const value = project();
  assert.equal(domain.canArchiveFeature(value.features[0]), false);
  assert.equal(domain.archiveFeature(value.features[0]), false);
  assert.deepEqual(value.features.map(feature => feature.title), ["A", "B", "Backlog"]);
  value.features[0].tasks[0].lines = ["- [x] ~one~", "#### Next", "- [x] ~two~"];
  assert.equal(domain.canArchiveFeature(value.features[0]), true);
});

test("delete operations remove only their target", () => {
  const value = project();
  domain.deleteTodo(value.features[0].tasks[0], 0);
  assert.deepEqual(value.features[0].tasks[0].lines, ["#### Next", "- [ ] two"]);
  domain.deleteTask(value.features[1], value.features[1].tasks[0]); domain.deleteFeature(value, value.features[1]);
  assert.deepEqual(value.features.map(x => x.title), ["A", "Backlog"]);
});

test("a created backlog is empty and placed at the end of the file", () => {
  /** @type {{features: any[]}} */
  const value = { features: [{ title: "A", tasks: [] }, { title: "Old", isArchived: true, tasks: [] }] };
  assert.equal(value.features.indexOf(domain.createBacklog(value)), 2);
  assert.deepEqual(value.features.map(x => [x.title, Boolean(x.isBacklog), x.tasks.length]), [["A", false, 0], ["Old", false, 0], ["Backlog", true, 0]]);
  assert.notEqual(domain.emptyBacklog(), domain.emptyBacklog());
});

test("setTodo normalizes checked and unchecked todos, keeps their indentation, and leaves plain list items alone", () => {
  const task = { lines: ["  - [ ] item", "* [x] ~done~", "- plain"] };
  assert.equal(domain.setTodo(task, 0, true), true);
  assert.equal(domain.setTodo(task, 1, false), true);
  assert.equal(domain.setTodo(task, 2, true), false);
  assert.deepEqual(task.lines, ["  - [x] ~item~", "- [ ] done", "- plain"]);
});

test("todos move into the requested group without crossing boundaries", () => {
  const value = project();
  domain.moveTodo({ source: value.features[1].tasks[0], fromLine: 0, target: value.features[0].tasks[0], anchorLine: 1, nextLine: 2, previousLine: null });
  assert.deepEqual(value.features[0].tasks[0].lines, ["- [ ] one", "#### Next", "- [ ] three", "- [ ] two"]);
});

test("todos move between neighbours below an #Info block without passing it", () => {
  const lines = () => ["#Info", "- note", "", "- [ ] first", "- [ ] second", "- [ ] moved"];
  const value = { features: [{ title: "A", tasks: [{ title: "A1", lines: lines() }] }] };
  domain.moveTodo({ source: value.features[0].tasks[0], fromLine: 5, target: value.features[0].tasks[0], anchorLine: -1, nextLine: 3, previousLine: null });
  assert.deepEqual(value.features[0].tasks[0].lines, ["#Info", "- note", "", "- [ ] moved", "- [ ] first", "- [ ] second"]);
  domain.moveTodo({ source: value.features[0].tasks[0], fromLine: 3, target: value.features[0].tasks[0], anchorLine: -1, nextLine: null, previousLine: 5 });
  assert.deepEqual(value.features[0].tasks[0].lines, lines());
});

test("todos dropped into an empty group follow the anchor or end preceding notes", () => {
  const { markdown } = load("domain/grammar.js", "io/markdown.js");
  const value = { features: [{ title: "A", tasks: [
    { title: "Source", lines: ["- [ ] one", "- [ ] two", "- [ ] three"] },
    { title: "Notes", lines: ["#Info", "- note", "#Warn", "careful"] },
    { title: "Spaced", lines: ["#Info", "- note", "", "#### Group"] },
    { title: "Empty", lines: [] }
  ] }] };
  domain.moveTodo({ source: value.features[0].tasks[0], fromLine: 0, target: value.features[0].tasks[1], anchorLine: -1, nextLine: null, previousLine: null });
  assert.deepEqual(value.features[0].tasks[1].lines, ["#Info", "- note", "#Warn", "careful", "", "- [ ] one"]);
  assert.deepEqual(Array.from(markdown.taskContent(value.features[0].tasks[1]).todos, todo => todo.text), ["one"]);
  domain.moveTodo({ source: value.features[0].tasks[0], fromLine: 0, target: value.features[0].tasks[2], anchorLine: -1, nextLine: null, previousLine: null });
  assert.deepEqual(value.features[0].tasks[2].lines, ["#Info", "- note", "", "- [ ] two", "#### Group"]);
  domain.moveTodo({ source: value.features[0].tasks[2], fromLine: 3, target: value.features[0].tasks[2], anchorLine: 3, nextLine: null, previousLine: null });
  assert.deepEqual(value.features[0].tasks[2].lines, ["#Info", "- note", "", "#### Group", "- [ ] two"]);
  domain.moveTodo({ source: value.features[0].tasks[0], fromLine: 0, target: value.features[0].tasks[3], anchorLine: -1, nextLine: null, previousLine: null });
  assert.deepEqual(value.features[0].tasks[3].lines, ["- [ ] three"]);
});

test("timeline features add complete, unarchived workspace features only when done lanes are enabled", () => {
  const done = [{ title: "T", lines: ["- [x] ~done~"] }];
  const value = { features: [
    { title: "Open", tasks: [{ title: "O", lines: ["- [ ] open"] }] },
    { title: "Ready", tasks: done },
    { title: "Ignored done", ignored: true, tasks: done },
    { title: "Backlog", isBacklog: true, tasks: done },
    { title: "Archived", isArchived: true, tasks: done }
  ] };
  assert.deepEqual(Array.from(domain.archiveTimelineFeatures(value, false), feature => feature.title), ["Archived"]);
  assert.deepEqual(Array.from(domain.archiveTimelineFeatures(value, true), feature => feature.title), ["Ready", "Archived"]);
});

test("tab ranges, inserts, moves, and pins stay inside their tab", () => {
  const one = { title: "One", ignored: false };
  const empty = { title: "Empty", ignored: false };
  const two = { title: "Two", ignored: true };
  /** @type {{features: any[], tabs: any[]}} */
  const value = { tabs: [one, empty, two], features: [
    { title: "A", tab: one, tasks: [] },
    { title: "B", tab: one, tasks: [] },
    { title: "C", tab: two, tasks: [] },
    { title: "Backlog", isBacklog: true, tab: null, tasks: [] }
  ] };
  assert.deepEqual({ ...domain.tabRange(value, one) }, { start: 0, end: 2 });
  assert.deepEqual({ ...domain.tabRange(value, empty) }, { start: 2, end: 2 });
  assert.deepEqual({ ...domain.tabRange(value, two) }, { start: 2, end: 3 });
  assert.deepEqual(Array.from(domain.visibleTabs(value), (/** @type {any} */ tab) => tab.title), ["One", "Empty"]);

  domain.insertFeature(value, 99, { title: "New", tab: empty, tasks: [] });
  domain.insertFeature(value, 0, { title: "Late", tab: two, tasks: [] });
  assert.deepEqual(value.features.map(x => x.title), ["A", "B", "New", "Late", "C", "Backlog"]);
  assert.equal(domain.moveFeature(value, value.features[0], 99), true);
  assert.deepEqual(value.features.map(x => x.title), ["B", "A", "New", "Late", "C", "Backlog"]);
  assert.equal(domain.moveFeature(value, value.features[4], 0), true);
  assert.deepEqual(value.features.map(x => x.title), ["B", "A", "New", "C", "Late", "Backlog"]);

  assert.deepEqual(Array.from(domain.workspaceFeatures(value, false, one), (/** @type {any} */ x) => x.title), ["B", "A"]);
  assert.deepEqual(Array.from(domain.workspaceFeatures(value, true, empty), (/** @type {any} */ x) => x.title), ["New"]);

  assert.equal(domain.setFeaturePinned(value, value.features[0], true), true);
  assert.equal(domain.setFeaturePinned(value, value.features[2], true), true);
  assert.equal(domain.setFeaturePinned(value, value.features[1], true), true);
  assert.deepEqual(value.features.map(x => Boolean(x.isPinned)), [false, true, true, false, false, false]);
});

const tabApp = load("domain/grammar.js", "domain/timeline.js", "io/markdown.js", "domain/project.js");
const tabSource = "# P\n\n# One\n\n## A\n\n#Ignored\n# Hidden\n\n## H\n\n# Two\n\n## B\n\n## C\n\n#Backlog\n## Backlog";

test("renaming the project trims, ignores empty or unchanged names, and writes the first heading", () => {
  const value = tabApp.markdown.parse(tabSource);
  assert.equal(tabApp.domain.renameProject(value, "  "), false);
  assert.equal(tabApp.domain.renameProject(value, " P "), false);
  assert.equal(tabApp.domain.renameProject(value, " Renamed "), true);
  assert.equal(tabApp.markdown.serialize(value), tabSource.replace("# P\n", "# Renamed\n"));
});

test("tab titles must be non-empty and unique, ignored tabs included", () => {
  const value = tabApp.markdown.parse(tabSource);
  assert.equal(tabApp.domain.tabTitleProblem(value, "  "), "empty");
  assert.equal(tabApp.domain.tabTitleProblem(value, " Hidden "), "duplicate");
  assert.equal(tabApp.domain.tabTitleProblem(value, "One", value.tabs[0]), "");
  assert.equal(tabApp.domain.tabTitleProblem(value, "Three"), "");
});

test("adding, renaming, moving, and removing tabs keep the file grouped and are reversible", () => {
  const value = tabApp.markdown.parse(tabSource);
  const serialize = () => tabApp.markdown.serialize(value);

  const added = tabApp.domain.createTab(" Three ");
  assert.equal(added.title, "Three");
  assert.equal(tabApp.domain.addTab(value, added), true);
  assert.equal(tabApp.domain.addTab(value, added), false);
  assert.match(serialize(), /## C\n\n# Three\n\n#Backlog/);
  tabApp.domain.removeTab(value, added);
  assert.equal(serialize(), tabSource);

  assert.equal(tabApp.domain.renameTab(value, value.tabs[0], "First"), true);
  assert.equal(tabApp.domain.renameTab(value, value.tabs[0], "First"), false);
  tabApp.domain.renameTab(value, value.tabs[0], "One");

  assert.equal(tabApp.domain.moveTab(value, value.tabs[2], 0), true);
  assert.equal(serialize(), "# P\n\n# Two\n\n## B\n\n## C\n\n# One\n\n## A\n\n#Ignored\n# Hidden\n\n## H\n\n#Backlog\n## Backlog");
  tabApp.domain.moveTab(value, value.tabs[0], 2);
  assert.equal(serialize(), tabSource);

  assert.equal(tabApp.domain.canRemoveTab(value), true);
  assert.equal(tabApp.domain.canRemoveTab(tabApp.markdown.parse("# P\n\n# One\n\n#Ignored\n# Hidden")), false);
  const removed = tabApp.domain.removeTab(value, value.tabs[2]);
  assert.deepEqual(Array.from(removed.features, (/** @type {any} */ item) => [item.feature.title, item.index]), [["B", 2], ["C", 3]]);
  assert.equal(serialize(), "# P\n\n# One\n\n## A\n\n#Ignored\n# Hidden\n\n## H\n\n#Backlog\n## Backlog");
  tabApp.domain.restoreTab(value, removed);
  assert.equal(serialize(), tabSource);
});

test("the first named tab takes every feature of a file without tabs and can be reverted", () => {
  const source = "# P\n\n## A\n\n## B\n\n#Backlog\n## Backlog";
  const value = tabApp.markdown.parse(source);
  const first = tabApp.domain.createTab("Now");
  assert.equal(tabApp.domain.startTabs(value, first), true);
  tabApp.domain.addTab(value, tabApp.domain.createTab("Next"));
  assert.equal(tabApp.domain.startTabs(value, tabApp.domain.createTab("Again")), false);
  assert.equal(tabApp.markdown.serialize(value), "# P\n\n# Now\n\n## A\n\n## B\n\n# Next\n\n#Backlog\n## Backlog");
  assert.equal(tabApp.domain.canRemoveTab(value), true);
  tabApp.domain.removeTab(value, value.tabs[1]);
  assert.equal(tabApp.domain.canRemoveTab(value), false);
  assert.equal(value.tabs[0], first);
  assert.equal(tabApp.domain.endTabs(value), true);
  assert.equal(tabApp.markdown.serialize(value), source);
});

test("a feature moves to the end of another tab, drops a conflicting pin, and returns to its place", () => {
  const value = tabApp.markdown.parse("# P\n\n# One\n\n#Pinned\n## A\n\n## B\n\n# Two\n\n#Pinned\n## C\n\n#Backlog\n## Backlog");
  const source = tabApp.markdown.serialize(value);
  const moved = tabApp.domain.moveFeatureToTab(value, value.features[0], value.tabs[1]);
  assert.equal(moved.index, 2);
  assert.equal(tabApp.markdown.serialize(value), "# P\n\n# One\n\n## B\n\n# Two\n\n#Pinned\n## C\n\n## A\n\n#Backlog\n## Backlog");
  assert.equal(tabApp.domain.moveFeatureToTab(value, value.features[2], value.tabs[1]), null);
  assert.equal(tabApp.domain.returnFeatureToTab(value, moved), true);
  assert.equal(tabApp.markdown.serialize(value), source);
});

test("archive eligibility agrees with parsed todos at every note boundary and for struck open todos", () => {
  for (const marker of ["#Info", "#Warn"]) {
    for (const lines of [
      [marker, "Note", "", "- [ ] Open", "#### Group", "- [x] Done"],
      [marker, "Note", "", "", "- [x] Done"],
      [marker, "- [ ] Note item", "", "Continued prose", "- [ ] Another note item", "#### Group", "- [x] Done"],
      [marker, "Note", "", "Continued prose", "", "- [ ] Open"],
      [marker, "Note", "", "#Warn", "Warning", "#### Group", "- [x] Done"],
      [marker, "Note", "", "Continued prose"],
      [marker, "Note", "", "#### Group", "- [x] Done", "- [ ] Open"],
      [marker, "Note", "", "- [x] Done", "- [ ] ~Struck but open~"],
      [marker, "Note", "", "- [x] Done", "- Plain item"]
    ]) {
      const project = tabApp.markdown.parse(`# P\n\n## F\n### T\n${lines.join("\n")}`);
      const feature = project.features[0];
      const todos = tabApp.markdown.taskContent(feature.tasks[0]).todos;
      const complete = todos.length > 0 && todos.every((/** @type {{checked: boolean}} */ todo) => todo.checked);
      assert.equal(tabApp.domain.featureComplete(feature), complete, lines.join("\n"));
      assert.equal(tabApp.domain.archiveFeature(project.features[0]), complete);
      const reopened = tabApp.markdown.parse(tabApp.markdown.serialize(project));
      assert.equal(Boolean(reopened.features[0].isArchived), complete);
    }
  }
});

test("a dropped todo goes before a code block without a closing fence instead of into it", () => {
  const target = { title: "T", lines: ["```", "code"] };
  domain.moveTodo({ source: { title: "S", lines: ["- [ ] moved"] }, fromLine: 0, target, anchorLine: -1, nextLine: null, previousLine: null });
  assert.deepEqual(Array.from(target.lines), ["- [ ] moved", "```", "code"]);
  const anchored = { title: "T", lines: ["#### G", "```", "code"] };
  domain.moveTodo({ source: { title: "S", lines: ["- [ ] moved"] }, fromLine: 0, target: anchored, anchorLine: 2, nextLine: null, previousLine: null });
  assert.deepEqual(Array.from(anchored.lines), ["#### G", "- [ ] moved", "```", "code"]);
});
