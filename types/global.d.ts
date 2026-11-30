/** The version from package.json, inserted by the build (tools/build.js). */
declare const MDM_VERSION: string;

interface Window {
  MDManager: any;
  showOpenFilePicker(options?: any): Promise<any[]>;
  showSaveFilePicker(options?: any): Promise<any>;
}

interface Element {
  hidden: boolean;
  disabled: boolean;
  style: CSSStyleDeclaration;
  dataset: DOMStringMap;
  offsetHeight: number;
  offsetWidth: number;
}

interface EventTarget {
  closest(selectors: string): Element;
  setAttribute(qualifiedName: string, value: string): void;
}

interface Document {
  getElementById(elementId: string): HTMLElement;
  querySelector<K extends keyof HTMLElementTagNameMap>(selectors: K): HTMLElementTagNameMap[K];
  querySelector<E extends Element = Element>(selectors: string): E;
}

interface Element {
  querySelector<K extends keyof HTMLElementTagNameMap>(selectors: K): HTMLElementTagNameMap[K];
  querySelector<E extends Element = Element>(selectors: string): E;
}


type MDTodo = { type: "todo"; lineIndex: number; checked: boolean; text: string };
type MDNoteItem = { text: string; indent?: number; paragraph?: boolean };
type MDNote = { type: string; noteType?: string; items: MDNoteItem[] };
type MDGroupSection = { lineIndex: number; descriptions: MDParagraphBlock[]; todos: MDTodo[] };
type MDGroupBlock = { type: "group"; title: string; lineIndex: number; descriptions: MDParagraphBlock[]; todos: MDTodo[]; sections: MDGroupSection[] };
type MDNoteBlock = { type: "note"; noteType: string; lineIndex: number; items: MDNoteItem[] };
type MDParagraphBlock = { type: "paragraph"; text: string };
type MDTaskContent = { blocks: Array<MDGroupBlock | MDNoteBlock | MDParagraphBlock>; todos: MDTodo[] };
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
type MDProject = { title: string; newline: string; beforeFeatures: string[]; features: MDFeature[]; tabs: MDTab[]; warnings: MDMarkdownWarning[] };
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
type MDRecentFile = { id: string; name: string; projectTitle?: string; featureWidth?: 380 | 460 | 540; showArchived?: boolean; showDone?: boolean; tab?: string; handle: MDFileHandle; openedAt: number };
/** View options remembered per file, with the title of the last active tab. */
type MDRememberedView = MDViewOptions & { tab?: string };
type MDOpenedFile = {handle: MDFileHandle; markdown: string; stamp?: string};
type MDViewState = {
  tasks: boolean[];
  featureNotes: boolean[];
  view: "workspace" | "archive";
  archiveOpenFeature: number | null;
  backlogOpen: boolean;
  statsOpen: boolean;
  featureScrolls: Array<{left: number; top: number}>;
  archivedTasks?: boolean[];
  archivedNotes?: boolean[];
  archivedScrolls?: Array<{left: number; top: number}>;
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
