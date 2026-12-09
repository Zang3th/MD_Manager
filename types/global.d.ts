/** The version from package.json, inserted by the build (tools/build.js). */
declare const MDM_VERSION: string;

/**
 * The shared namespace the modules attach to (see app.js). The module contracts are generated into
 * types/contracts.d.ts by tools/contracts.js; app.sounds is attached by app.js itself.
 */
type MDApp = {
  archive: MDModuleArchive;
  archivePointer: MDModuleArchivePointer;
  clipboard: MDModuleClipboard;
  domain: MDModuleDomain;
  editor: MDModuleEditor;
  files: MDModuleFiles;
  grammar: MDModuleGrammar;
  interactions: MDModuleInteractions;
  layout: MDModuleLayout;
  markdown: MDModuleMarkdown;
  notifications: MDModuleNotifications;
  render: MDModuleRender;
  search: MDModuleSearch;
  searchPalette: MDModuleSearchPalette;
  sounds: { play(): void; setMuted(muted: boolean): void; isMuted(): boolean };
  statistics: MDModuleStatistics;
  status: MDModuleStatus;
  tabDialog: MDModuleTabDialog;
  templates: MDModuleTemplates;
  theme: MDModuleTheme;
};

interface Window {
  MDManager: MDApp;
  showOpenFilePicker(options?: any): Promise<any[]>;
  showSaveFilePicker(options?: any): Promise<any>;
}

/** One classified line of the project format (domain/grammar.js). */
type MDLine = {
  kind: "blank" | "emptyHeading" | "heading" | "group" | "tag" | "marker" | "oldTag" | "todo" | "bullet" | "text" | "fence" | "code";
  level?: number;
  title?: string;
  name?: string;
  indent?: number;
  checked?: boolean;
  text?: string;
  /** For an opening fence: whether a closing fence follows. */
  closed?: boolean;
};
/** A line of a task body, with the #Info or #Warn block it belongs to. */
type MDTaskLine = MDLine & { note: "info" | "warn" | null };
type MDTodo = { type: "todo"; lineIndex: number; checked: boolean; text: string; indent: number };
/** A note line: list item (`indent`), paragraph, or a fenced code block (`code`, its lines joined). */
type MDNoteItem = { text: string; indent?: number; paragraph?: boolean; code?: boolean };
type MDNote = { type: string; noteType?: string; items: MDNoteItem[] };
/** Content of a task outside todos and notes: a paragraph, a list without checkboxes, or a fenced code block. */
type MDTextBlock = MDParagraphBlock | MDListBlock | MDCodeBlock;
type MDListBlock = { type: "list"; items: Array<{ text: string; indent: number }> };
type MDCodeBlock = { type: "code"; text: string };
type MDGroupSection = { lineIndex: number; descriptions: MDTextBlock[]; todos: MDTodo[] };
type MDGroupBlock = { type: "group"; title: string; lineIndex: number; descriptions: MDTextBlock[]; todos: MDTodo[]; sections: MDGroupSection[] };
type MDNoteBlock = { type: "note"; noteType: string; lineIndex: number; items: MDNoteItem[] };
type MDParagraphBlock = { type: "paragraph"; text: string };
/** The first block is the untitled group, which holds everything before the first #### label outside the notes. */
type MDTaskContent = { blocks: Array<MDGroupBlock | MDNoteBlock>; todos: MDTodo[] };
type MDTask = { title: string; lines: string[]; ignored?: boolean };
type MDFeature = {
  title: string;
  headerLines: string[];
  version: string;
  dates: Array<{from: string; to: string}>;
  notes: MDNote[];
  tasks: MDTask[];
  isBacklog: boolean;
  isArchived?: boolean;
  isPinned?: boolean;
  ignored?: boolean;
  /** The tab the feature belongs to; null for the backlog and for files without tabs. */
  tab?: MDTab | null;
};
/** Feature lists the domain derives for one render. */
type MDRenderLists = { workspace: MDFeature[]; archive: MDFeature[]; statistics: MDFeature[]; emptyBacklog: MDFeature };
/** One entry of the tab switcher. */
type MDTabEntry = {
  index: number;
  title: string;
  digit: number;
  active: boolean;
  segments: { archive: number; done: number; active: number; open: number; total: number };
  percentage: number;
};
/** A tab: a further level-one heading of the file. */
type MDTab = { title: string; ignored: boolean };
type MDMarkdownWarning = { lineNumber: number; message: string };
/** `bom`, `newline` and `finalNewline` are the conventions of the opened file, written back on save. */
type MDProject = { title: string; newline: "\n" | "\r\n"; bom: boolean; finalNewline: boolean; beforeFeatures: string[]; features: MDFeature[]; tabs: MDTab[]; warnings: MDMarkdownWarning[] };
type MDArchiveScale = "day" | "week" | "month" | "year";
type MDArchiveUnit = import("@zang3th/md-libs/core").dates.MDLPeriodUnit;
type MDArchiveDate = { value: string; time: number; year: number; month: number; day: number };
type MDArchiveTickLevel = "major" | "minor";
type MDArchiveHeaderCell = { label: string; position: number; width: number };
type MDArchiveTick = { time: number; level: MDArchiveTickLevel; label: string; position: number; labelPosition: number };
type MDArchiveTimelineSegment = { startDay: number; endDay: number; endExclusive: number; durationDays: number; position: number; width: number };
type MDArchiveTimelinePoint = { day: number; label: string; position: number };
type MDArchiveTimelinePause = { startDay: number; endExclusive: number; durationDays: number; label: string; position: number; width: number };
type MDArchiveTimelineMetrics = { recordedDays: number; spanDays: number; pauseDays: number };
type MDChartScale = { max: number; ticks: number[] };
type MDChartPoint = { size: number; days: number; titles: string[] };
type MDChartBin = { from: number; to: number; count: number };
type MDStatusCounts = { done: number; active: number; open: number; archive: number };
type MDStatisticsCounts = { features: MDStatusCounts; tasks: MDStatusCounts; entries: MDStatusCounts };
type MDStatusSegments = { archive: number; done: number; active: number; open: number; total: number };
type MDStatisticsOverview = { features: MDStatusSegments; tasks: MDStatusSegments; entries: MDStatusSegments; completedFeatures: number; doneTodos: number; plannedTodos: number; todoPercentage: number };
type MDStatisticsCharts = { count: number; excluded: number; meanDays: number | null; minDays: number | null; maxDays: number | null; points: MDChartPoint[]; bins: MDChartBin[]; sizeScale: MDChartScale; durationScale: MDChartScale; frequencyScale: MDChartScale };
type MDArchiveTimelineLane = { feature: MDFeature; startDay: number; endExclusive: number; ranges: MDArchiveTimelineSegment[]; points: MDArchiveTimelinePoint[]; pauses: MDArchiveTimelinePause[]; metrics: MDArchiveTimelineMetrics; accessibleSummary: string };
type MDArchiveTimeline = { scale: MDArchiveScale; from: string; to: string; plotStartDay: number; spanDays: number; headerCells: MDArchiveHeaderCell[]; rulerPerCell: number; lanes: MDArchiveTimelineLane[]; ticks: MDArchiveTick[]; unmatched: MDFeature[] };
type MDUndoAction = {
  label: string;
  undo(): void;
  redo(): boolean | void;
  size?: number;
  beforeViewState?: MDViewState;
  afterViewState?: MDViewState;
};
type MDSearchKind = "feature" | "task" | "group" | "todo" | "note" | "text";
type MDSearchBadge = "feature" | "task" | "group" | "todo" | "info" | "warn" | "text";
type MDSearchNoteType = "info" | "warn";
type MDSearchLocation = "workspace" | "backlog" | "archive";
type MDSearchState = "done" | "active" | "open" | "";
type MDSearchItem = {
  kind: MDSearchKind;
  badge: MDSearchBadge;
  text: string;
  featureIndex: number;
  taskIndex: number;
  taskPosition: number;
  noteType: MDSearchNoteType | "";
  itemIndex: number;
  lineIndex: number;
  location: MDSearchLocation;
  /** Title of the feature's tab; empty for the backlog and files without tabs. */
  tab: string;
  state: MDSearchState;
  breadcrumb: string[];
};
type MDSearchResult = import("@zang3th/md-libs/core").search.MDLSearchResult<MDSearchItem>;
type MDSearchIndex = import("@zang3th/md-libs/core").search.MDLSearchIndex<MDSearchItem>;
type MDHistory = import("@zang3th/md-libs/core").history.MDLHistory<MDUndoAction>;
type MDSession = import("@zang3th/md-libs/platform").session.MDLSession;
type MDFileHandle = {
  name: string;
  getFile(): Promise<{text(): Promise<string>; lastModified?: number; size?: number}>;
  queryPermission(options: {mode: "read" | "readwrite"}): Promise<PermissionState>;
  requestPermission(options: {mode: "read" | "readwrite"}): Promise<PermissionState>;
  createWritable(): Promise<{write(value: string): Promise<void>; close(): Promise<void>}>;
  isSameEntry(other: MDFileHandle): Promise<boolean>;
};
type MDViewOptions = { showArchived?: boolean; showDone?: boolean };
/** A zoom step of the feature cards (ui/render.js). */
type MDFeatureWidth = 380 | 460 | 540;
type MDRecentFile = { id: string; name: string; projectTitle?: string; featureWidth?: MDFeatureWidth; showArchived?: boolean; showDone?: boolean; tab?: string; handle: MDFileHandle; openedAt: number };
/** View options remembered per file, with the title of the last active tab. */
type MDRememberedView = MDViewOptions & { tab?: string };
type MDOpenedFile = {handle: MDFileHandle; markdown: string; stamp?: string};
/** A scroll position. */
type MDScroll = { left: number; top: number };
/**
 * What the screen shows besides the project: expanded cards, open notes, and scroll positions are keyed by the
 * objects they belong to, so changes that add, remove, or move features and tasks never shift them.
 */
type MDViewState = {
  expandedTasks: Set<MDTask>;
  /** Open feature notes, as note types per feature. */
  openNotes: Map<MDFeature, Set<string>>;
  featureScrolls: Map<MDFeature, MDScroll>;
  view: "workspace" | "archive";
  archiveOpenFeature: MDFeature | null;
  backlogOpen: boolean;
  statsOpen: boolean;
  contentScrollLeft: number;
  contentScrollTop: number;
  archiveScrollLeft: number;
  archiveScrollTop: number;
  backlogScrollLeft: number;
  backlogScrollTop: number;
  focusSelector?: string;
  /** The active tab when the state was captured; undo and redo switch back to it. */
  tab?: MDTab | null;
};

type MDTabDialogField = { label: string; value: string };
/** `submit` returns a problem to show, or "" when the dialog may close. */
type MDTabDialogOptions = { title: string; text?: string; first?: MDTabDialogField | null; second?: MDTabDialogField | null; confirm: string; submit: (first: string, second: string) => string };
/** The view controls' state: which view shows, and whether the backlog and the statistics bar are open. */
type MDViewControls = { view: "workspace" | "archive"; backlogOpen: boolean; statsOpen: boolean };
type MDClipboardEntry = { kind: "task"; value: MDTask; source: MDTask; expanded: boolean } | { kind: "feature"; value: MDFeature; source: MDFeature; expandedTasks: MDTask[]; openNotes: Set<string> };
type MDClipboardContext = {
  project(): MDProject | null;
  activeTab(): MDTab | null;
  canAddFeatures(): boolean;
  perform(label: string, redo: () => boolean | void, undo: () => void, beforeViewState: MDViewState, afterViewState: MDViewState, options?: { render?: boolean }, size?: number): boolean;
  captureViewState(): MDViewState;
  renderedViewState(scope?: ParentNode): Pick<MDViewState, "expandedTasks" | "openNotes" | "featureScrolls">;
  copyViewState(viewState: MDViewState): MDViewState;
  featureTaskChange(target: MDProject, featureElement: Element, redo: (feature: MDFeature) => boolean, undo: (feature: MDFeature) => void): { redo(): boolean; undo(): void };
  animate(element: HTMLElement, keyframes: Keyframe[], options: KeyframeAnimationOptions): void;
  pasted(): void;
};
