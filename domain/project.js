import { dates } from "@zang3th/md-libs/core";

window.MDManager = window.MDManager || {};

(function (app) {
  const archiveMonthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const dayMs = 24 * 60 * 60 * 1000;
  /** @template T @param {T[]} items @param {number} fromIndex @param {number} toIndex */
  function moveItem(items, fromIndex, toIndex) {
    if (fromIndex === toIndex || !items[fromIndex]) return false;
    items.splice(toIndex, 0, items.splice(fromIndex, 1)[0]);
    return true;
  }

  /** @param {string} line */
  function resetCopiedTodo(line) {
    const match = line.match(/^(\s*[-*+]\s+)\[[xX]\]\s+(.*)$/);
    if (!match) return line;
    return `${match[1]}[ ] ${match[2].replace(/^~(.*)~$/, "$1")}`;
  }

  /** @param {MDTask} task @returns {MDTask} */
  function copyTask(task) {
    return { ...task, lines: task.lines.map(resetCopiedTodo) };
  }

  /** @param {MDFeature} feature */
  function featureComplete(feature) {
    let hasTodo = false;
    for (const task of feature.tasks) {
      if (task.ignored) continue;
      let note = false;
      let gap = false;
      for (const line of task.lines) {
        if (/^\s*#(?:Info|Warn)\s*$/i.test(line)) { note = true; gap = false; continue; }
        if (/^####\s+.+?\s*#*\s*$/.test(line)) { note = false; gap = false; continue; }
        if (!line.trim()) { if (note) gap = true; continue; }
        if (note && gap) {
          note = !/^\s*[-*+]\s+/.test(line);
          gap = false;
        }
        if (note) continue;
        const todo = line.match(/^\s*[-*+]\s+(?:\[([ xX])\]\s+)?(.*)$/);
        if (!todo) continue;
        hasTodo = true;
        if (todo[1]?.toLowerCase() !== "x" && !/^~.*~$/.test(todo[2])) return false;
      }
    }
    return hasTodo;
  }

  /** @param {MDFeature | undefined} feature */
  function canArchiveFeature(feature) {
    return Boolean(feature && !feature.isBacklog && !feature.isArchived && featureComplete(feature));
  }

  /** @param {MDFeature} feature */
  function archiveSortKey(feature) {
    const version = feature.version?.trim().match(/^v?(\d+(?:\.\d+)*)(?:[-+].*)?$/i);
    if (version) return { kind: 0, parts: version[1].split(".").map(Number), value: 0 };
    const date = feature.dates?.map(range => parsedArchiveDate(range.from)).find(Boolean);
    if (date) return { kind: 1, parts: [], value: date.time };
    return { kind: 2, parts: [], value: 0 };
  }

  /** @param {MDFeature} left @param {MDFeature} right */
  function compareArchivedFeatures(left, right) {
    const a = archiveSortKey(left);
    const b = archiveSortKey(right);
    if (a.kind !== b.kind) return a.kind - b.kind;
    if (a.kind === 0) {
      const length = Math.max(a.parts.length, b.parts.length);
      for (let index = 0; index < length; index++) {
        const difference = (a.parts[index] || 0) - (b.parts[index] || 0);
        if (difference) return difference;
      }
      return 0;
    }
    return a.value - b.value;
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
    return [...done, ...features.filter(feature => feature.isArchived).sort(compareArchivedFeatures)];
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

  /** @param {string} value @returns {MDArchiveDate | null} */
  function parsedArchiveDate(value) {
    const parsed = dates.parse(value);
    return parsed ? { value: value.trim(), time: parsed.time, year: parsed.year, month: parsed.month, day: parsed.day } : null;
  }

  /** @param {Array<{startDay: number, endExclusive: number}>} activity */
  function mergedActivity(activity) {
    activity.sort((left, right) => left.startDay - right.startDay || left.endExclusive - right.endExclusive);
    /** @type {Array<{startDay: number, endExclusive: number}>} */
    const unions = [];
    for (const item of activity) {
      const current = unions.at(-1);
      if (current && item.startDay <= current.endExclusive) current.endExclusive = Math.max(current.endExclusive, item.endExclusive);
      else unions.push({ ...item });
    }
    return unions;
  }

  /** @param {MDFeature} feature @returns {number | null} */
  function recordedFeatureDays(feature) {
    if (!feature.dates.length) return null;
    const activity = [];
    for (const range of feature.dates) {
      const from = parsedArchiveDate(range.from);
      const to = range.to.trim() ? parsedArchiveDate(range.to) : from;
      if (!from || !to || to.time < from.time) return null;
      activity.push({ startDay: from.time / dayMs, endExclusive: to.time / dayMs + 1 });
    }
    return mergedActivity(activity).reduce((total, range) => total + range.endExclusive - range.startDay, 0);
  }

  /** The Archive writes DD.MM.YY, so a daily ruler fits a label on every line. @param {number} day */
  function archiveDayLabel(day) {
    const key = dates.fromTime(day * dayMs);
    return `${key.slice(8, 10)}.${key.slice(5, 7)}.${key.slice(2, 4)}`;
  }

  /** @param {string} value @param {boolean} [short] DD.MM.YY as in the Archive instead of DD.MM.YYYY */
  function archiveDisplayDate(value, short = false) {
    const parsed = parsedArchiveDate(value);
    if (!parsed) return value;
    return short ? archiveDayLabel(parsed.time / dayMs) : dates.format(dates.fromTime(parsed.time));
  }

  /** @param {MDArchiveUnit} unit @param {number} step @param {number} time @returns {number} */
  function archiveUnitStart(unit, step, time) {
    return dates.periodStart(time, unit, step);
  }

  /** @param {MDArchiveUnit} unit @param {number} step @param {number} time @returns {number} */
  function archiveUnitNext(unit, step, time) {
    return dates.addPeriod(time, unit, step);
  }

  /** @param {{unit: MDArchiveUnit, step: number}} interval @param {number} index @param {number} origin @returns {number} */
  function archiveAnchoredTime(interval, index, origin) {
    return dates.addPeriod(origin, interval.unit, index * interval.step);
  }

  /**
   * Ruler positions counted off the first archived date rather than off a calendar boundary, so the
   * opening line marks the day the work actually started and every later line is a whole number of
   * steps from it.
   * @param {{unit: MDArchiveUnit, step: number}} interval @param {number} origin @param {number} first @param {number} last @returns {number[]}
   */
  function archiveAnchoredTimes(interval, origin, first, last) {
    /** @type {number[]} */
    const times = [];
    // The plot can open before the first archived date. The rhythm still counts off that date, so
    // the steps before it are the same steps with a negative index rather than a second sequence.
    for (let index = -1; index > -400; index -= 1) {
      const time = archiveAnchoredTime(interval, index, origin);
      if (time < first) break;
      times.unshift(time);
    }
    for (let index = 0; index < 400; index += 1) {
      const time = archiveAnchoredTime(interval, index, origin);
      if (time >= last) break;
      if (time >= first) times.push(time);
    }
    return times;
  }

  /** @param {{unit: MDArchiveUnit, step: number}} interval @param {number} first @param {number} last @returns {number[]} */
  function archiveUnitBoundaries(interval, first, last) {
    /** @type {number[]} */
    const times = [];
    for (let time = archiveUnitStart(interval.unit, interval.step, first); time < last; time = archiveUnitNext(interval.unit, interval.step, time)) {
      if (time > first) times.push(time);
    }
    return times;
  }

  /** @param {MDArchiveScale} scale @param {number} spanDays @returns {{minor: {unit: MDArchiveUnit, step: number}, major: {unit: MDArchiveUnit, step: number}}} */
  function archiveTickIntervals(scale, spanDays) {
    if (scale === "day") return { minor: { unit: "day", step: 1 }, major: { unit: "week", step: 1 } };
    if (scale === "week") return { minor: { unit: "day", step: 1 }, major: { unit: "month", step: 1 } };
    if (scale === "month") return { minor: { unit: "week", step: 1 }, major: { unit: "quarter", step: 1 } };
    if (spanDays <= 3653) return { minor: { unit: "quarter", step: 1 }, major: { unit: "year", step: 1 } };
    if (spanDays <= 18263) return { minor: { unit: "year", step: 1 }, major: { unit: "year", step: 5 } };
    return { minor: { unit: "year", step: 5 }, major: { unit: "year", step: 10 } };
  }

  /** @param {MDArchiveUnit} unit @param {number} time */
  function archiveCellLabel(unit, time) {
    const date = new Date(time);
    if (unit === "week") return `KW ${dates.isoWeek(dates.fromTime(time))}`;
    if (unit === "month") return `${archiveMonthNames[date.getUTCMonth()]} ${String(date.getUTCFullYear()).slice(-2)}`;
    if (unit === "quarter") return `Q${Math.floor(date.getUTCMonth() / 3) + 1} ${date.getUTCFullYear()}`;
    return String(date.getUTCFullYear());
  }

  /** @param {MDArchiveScale} scale @param {number} first @param {number} last @param {number} startDay @param {number} spanDays @param {number} [origin] @param {{unit: MDArchiveUnit, step: number} | null} [subdivision] @returns {MDArchiveTick[]} */
  function archiveTicks(scale, first, last, startDay, spanDays, origin = first, subdivision = null) {
    if (!(last > first)) return [];
    const intervals = archiveTickIntervals(scale, spanDays);
    const majorTimes = archiveUnitBoundaries(intervals.major, first, last);
    // The coarse row names the periods, so a boundary tick only draws a line. The fine row carries
    // the short labels instead, which is where a reader looks for the exact position.
    /** @type {MDArchiveTick[]} */
    const ticks = majorTimes.map(time => {
      const tickPosition = (time / dayMs - startDay) / spanDays * 100;
      return { time, level: /** @type {MDArchiveTickLevel} */ ("major"), label: "", position: tickPosition, labelPosition: tickPosition };
    });
    // A subdivided cell cuts on its own calendar boundaries, so every cell is ruled identically and
    // a line never lands at some arbitrary fraction of one. Everything else counts off the first
    // archived date.
    const fineTimes = subdivision ? archiveUnitBoundaries(subdivision, first, last) : archiveAnchoredTimes(intervals.minor, origin, first, last);
    const majors = new Set(majorTimes);
    for (const time of fineTimes) {
      // A step that is also a boundary is already drawn as one; emitting it twice would stack two
      // strokes on one position. The rhythm is unaffected, because the boundary rules that position.
      if (majors.has(time)) continue;
      const tickPosition = (time / dayMs - startDay) / spanDays * 100;
      ticks.push({ time, level: "minor", label: archiveDayLabel(time / dayMs), position: tickPosition, labelPosition: tickPosition });
    }
    ticks.sort((left, right) => left.time - right.time);
    if (ticks.length <= 200) return ticks;
    // Keep the ruler bounded without discarding its tail. Extreme but valid four-digit year spans
    // can produce more calendar boundaries than the browser can use; sampling the complete sorted
    // sequence preserves coverage at both ends instead of concentrating every line at the start.
    return Array.from({ length: 200 }, (_, index) => ticks[Math.round(index * (ticks.length - 1) / 199)]);
  }

  /**
   * How a cell is divided. A quarter reads in months and a year in quarters, so the ruler lands on
   * the boundaries a reader already has names for and every cell is cut the same way. Shorter cells
   * keep the date-anchored ruler, which counts off the first archived day instead.
   * @param {{unit: MDArchiveUnit, step: number}} cell @returns {{unit: MDArchiveUnit, step: number} | null}
   */
  function archiveCellSubdivision(cell) {
    if (cell.unit === "quarter") return { unit: "month", step: 1 };
    if (cell.unit === "year") return cell.step === 1 ? { unit: "quarter", step: 1 } : { unit: "year", step: cell.step === 5 ? 1 : 5 };
    return null;
  }

  /**
   * How many ruler steps one cell holds. Thinning the ruler may only drop whole multiples of this,
   * otherwise one cell would keep a line where its neighbour lost one.
   * @param {{unit: MDArchiveUnit, step: number}} cell
   */
  function archiveCellRulerCount(cell) {
    const subdivision = archiveCellSubdivision(cell);
    if (!subdivision) return 0;
    const cellDays = cell.unit === "quarter" ? 3 : 12 * cell.step;
    const stepDays = subdivision.unit === "month" ? 1 : subdivision.unit === "quarter" ? 3 : 12 * subdivision.step;
    // Interior lines only: the two ends of a cell are its own boundaries.
    return Math.round(cellDays / stepDays) - 1;
  }

  /** @param {MDArchiveScale} scale @param {number} spanDays @returns {{unit: MDArchiveUnit, step: number}} */
  function archiveCellInterval(scale, spanDays) {
    if (scale === "day") return { unit: "week", step: 1 };
    if (scale === "week") return { unit: "month", step: 1 };
    if (scale === "month") return { unit: "quarter", step: 1 };
    if (spanDays <= 3653) return { unit: "year", step: 1 };
    if (spanDays <= 18263) return { unit: "year", step: 5 };
    return { unit: "year", step: 10 };
  }

  /**
   * Splits the domain into the calendar periods the header names. Only whole calendar containers
   * qualify, so the coarse row always groups by something a reader can name. The cells tile the
   * domain end to end, including the partial periods it opens and closes with. How wide a cell
   * renders, and whether its name fits, is a pixel question the layout answers.
   * @param {MDArchiveScale} scale @param {number} first @param {number} last @param {number} startDay @param {number} spanDays
   * @returns {MDArchiveHeaderCell[]}
   */
  function archiveHeaderCells(scale, first, last, startDay, spanDays) {
    if (!(last > first)) return [];
    const interval = archiveCellInterval(scale, spanDays);
    /** @param {number} time */
    const position = time => (time / dayMs - startDay) / spanDays * 100;
    const edges = [first, ...archiveUnitBoundaries(interval, first, last), last];
    /** @type {MDArchiveHeaderCell[]} */
    const cells = [];
    for (let index = 0; index < edges.length - 1; index += 1) {
      const from = position(edges[index]);
      cells.push({ label: archiveCellLabel(interval.unit, archiveUnitStart(interval.unit, interval.step, edges[index])), position: from, width: position(edges[index + 1]) - from });
    }
    return cells;
  }

  /** @param {MDFeature[]} features @returns {MDArchiveTimeline} */
  function archiveTimeline(features) {
    /** @type {MDFeature[]} */
    const unmatched = [];
    /** @type {MDArchiveTimelineLane[]} */
    const lanes = [];
    for (const feature of features) {
      /** @type {MDArchiveTimelineSegment[]} */
      const ranges = [];
      /** @type {MDArchiveTimelinePoint[]} */
      const points = [];
      for (const range of feature.dates) {
        const from = parsedArchiveDate(range.from);
        if (!from) continue;
        const startDay = from.time / dayMs;
        const parsedTo = parsedArchiveDate(range.to);
        if (range.to.trim() && parsedTo && parsedTo.time > from.time) {
          const endDay = parsedTo.time / dayMs;
          ranges.push({ startDay, endDay, endExclusive: endDay + 1, durationDays: endDay - startDay + 1, position: 0, width: 0 });
        } else {
          points.push({ day: startDay, label: archiveDayLabel(startDay), position: 0 });
        }
      }
      if (!ranges.length && !points.length) {
        unmatched.push(feature);
        continue;
      }

      points.sort((left, right) => left.day - right.day);
      ranges.sort((left, right) => left.startDay - right.startDay || left.endExclusive - right.endExclusive);
      const startDay = Math.min(ranges[0]?.startDay ?? Number.POSITIVE_INFINITY, points[0]?.day ?? Number.POSITIVE_INFINITY);
      let endExclusive = Number.NEGATIVE_INFINITY;
      for (const range of ranges) endExclusive = Math.max(endExclusive, range.endExclusive);
      for (const point of points) endExclusive = Math.max(endExclusive, point.day + 1);
      lanes.push({
        feature,
        startDay,
        endExclusive,
        ranges,
        points,
        pauses: [],
        metrics: {
          recordedDays: 0,
          spanDays: endExclusive - startDay,
          pauseDays: 0
        },
        accessibleSummary: ""
      });
    }

    lanes.sort((left, right) => left.startDay - right.startDay || left.endExclusive - right.endExclusive || compareArchivedFeatures(left.feature, right.feature));
    if (!lanes.length) return { scale: "day", from: "", to: "", plotStartDay: 0, spanDays: 0, lanes, headerCells: [], rulerPerCell: 0, ticks: [], unmatched };
    const domainStartDay = lanes[0].startDay;
    let domainEndExclusive = Number.NEGATIVE_INFINITY;
    for (const lane of lanes) domainEndExclusive = Math.max(domainEndExclusive, lane.endExclusive);
    // A little room on both sides keeps the opening and closing marks off the table edge and gives
    // their labels somewhere to sit. The reported range stays the real one.
    const dataSpan = Math.max(1, domainEndExclusive - domainStartDay);
    /** @type {MDArchiveScale} */
    const scale = dataSpan <= 32 ? "day" : dataSpan <= 184 ? "week" : dataSpan <= 732 ? "month" : "year";
    const cell = archiveCellInterval(scale, dataSpan);
    // The plot opens and closes on whole cells wherever the cell is the unit the reader counts in, so
    // no period is shown as a stump: a week view starts on its Monday even when the work does not,
    // and a quarter or year view shows the whole period. Only a month cell keeps a proportional
    // margin instead, because rounding out to a whole month would visibly shrink the work.
    const wholeCells = cell.unit === "week" || cell.unit === "quarter" || cell.unit === "year";
    const padding = Math.max(1, Math.round(dataSpan * 0.04));
    const cellStartDay = archiveUnitStart(cell.unit, cell.step, domainStartDay * dayMs) / dayMs;
    // Work that starts on the first day of its cell would sit on the table edge, where its opening
    // mark and label are cut off. Only then does the plot keep the proportional margin instead.
    const plotStartDay = wholeCells && cellStartDay < domainStartDay ? cellStartDay : domainStartDay - padding;
    const plotEndExclusive = wholeCells
      ? archiveUnitNext(cell.unit, cell.step, archiveUnitStart(cell.unit, cell.step, (domainEndExclusive - 1) * dayMs)) / dayMs
      : domainEndExclusive + padding;
    const span = plotEndExclusive - plotStartDay;
    /** @param {number} day */
    const position = day => (day - plotStartDay) / span * 100;
    for (const lane of lanes) {
      for (const range of lane.ranges) {
        range.position = position(range.startDay);
        range.width = (range.endExclusive - range.startDay) / span * 100;
      }
      // A date is one instant, not a cell: the day it names begins there. A range already opens at
      // that instant, so anchoring a single day to it as well puts both on the ruler line that
      // carries the same date, and stops one calendar date from rendering in two places.
      for (const point of lane.points) point.position = position(point.day);
      const activeUnions = mergedActivity([
        ...lane.ranges.map(range => ({ startDay: range.startDay, endExclusive: range.endExclusive })),
        ...lane.points.map(point => ({ startDay: point.day, endExclusive: point.day + 1 }))
      ]);
      for (let index = 0; index < activeUnions.length - 1; index += 1) {
        const previous = activeUnions[index];
        const next = activeUnions[index + 1];
        const durationDays = next.startDay - previous.endExclusive;
        if (durationDays > 0) {
          lane.pauses.push({ startDay: previous.endExclusive, endExclusive: next.startDay, durationDays, label: `${durationDays} day${durationDays === 1 ? "" : "s"} pause`, position: position(previous.endExclusive), width: durationDays / span * 100 });
        }
      }
      const rangeSummary = lane.ranges.map(range => `${archiveDayLabel(range.startDay)} to ${archiveDayLabel(range.endDay)}`);
      const pointSummary = lane.points.map(point => archiveDayLabel(point.day));
      const pauses = lane.pauses.map(pause => pause.label);
      lane.metrics.pauseDays = lane.pauses.reduce((total, pause) => total + pause.durationDays, 0);
      lane.metrics.recordedDays = lane.metrics.spanDays - lane.metrics.pauseDays;
      lane.accessibleSummary = `${lane.feature.title}. ${[...rangeSummary, ...pointSummary, ...pauses].join("; ")}.`;
    }
    const firstTime = plotStartDay * dayMs;
    const lastTime = plotEndExclusive * dayMs;
    return {
      scale,
      from: archiveDayLabel(domainStartDay),
      to: archiveDayLabel(domainEndExclusive - 1),
      plotStartDay,
      spanDays: span,
      lanes,
      headerCells: archiveHeaderCells(scale, firstTime, lastTime, plotStartDay, span),
      rulerPerCell: archiveCellRulerCount(cell),
      ticks: archiveTicks(scale, firstTime, lastTime, plotStartDay, span, domainStartDay * dayMs, archiveCellSubdivision(cell)),
      unmatched
    };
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

  app.archive = { timeline: archiveTimeline, displayDate: archiveDisplayDate, dayLabel: archiveDayLabel, recordedDays: recordedFeatureDays };
  app.domain = {
    featureComplete,
    canArchiveFeature,
    workspaceFeatures,
    archiveTimelineFeatures,
    tabRange,
    visibleTabs,
    tabTitleProblem,
    /**
     * Moves a regular feature to the end of another tab. A pin is dropped when that tab already has one;
     * the result is what returnFeatureToTab needs.
     * @param {MDProject} project @param {number} fromIndex @param {MDTab} tab
     */
    moveFeatureToTab(project, fromIndex, tab) {
      const feature = project.features[fromIndex];
      if (!feature || feature.isBacklog || feature.isArchived || !project.tabs.includes(tab) || feature.tab === tab) return null;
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
    /** Reorders tabs; their features follow in file order. @param {MDProject} project @param {number} fromIndex @param {number} toIndex */
    moveTab(project, fromIndex, toIndex) {
      if (!moveItem(project.tabs, fromIndex, toIndex)) return false;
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
        headerLines: (feature.headerLines || []).slice(),
        dates: (feature.dates || []).map(date => ({ ...date })),
        notes: (feature.notes || []).map(note => ({ ...note, items: note.items.map(item => typeof item === "string" ? item : { ...item }) })),
        tasks: feature.tasks.map(copyTask),
        isBacklog: false,
        isArchived: false,
        isPinned: false
      };
    },
    /** Inserts a feature inside its tab, before the backlog. @param {MDProject} project @param {number} index @param {MDFeature} feature */
    insertFeature(project, index, feature) {
      const range = tabRange(project, feature.tab || null);
      project.features.splice(Math.max(range.start, Math.min(index, range.end)), 0, feature);
      return true;
    },
    /** @param {MDProject} project @param {number} featureIndex @param {number} index @param {MDTask} task */
    insertTask(project, featureIndex, index, task) {
      const tasks = project.features[featureIndex].tasks;
      tasks.splice(Math.max(0, Math.min(index, tasks.length)), 0, task);
      return true;
    },
    /** @param {MDProject} project @param {number} featureIndex @param {string} title @param {MDFeature} metadata */
    updateFeature(project, featureIndex, title, metadata) {
      const feature = project.features[featureIndex];
      const nextHeader = metadata.headerLines;
      if (feature.title === title && feature.headerLines.length === nextHeader.length && feature.headerLines.every((line, index) => line === nextHeader[index])) return false;
      feature.title = title;
      feature.headerLines = metadata.headerLines.slice();
      feature.version = metadata.version;
      feature.dates = metadata.dates.map(date => ({ ...date }));
      feature.notes = metadata.notes.map(note => ({ ...note, items: note.items.map(item => ({ ...item })) }));
      return true;
    },
    /** @param {MDProject} project @param {number} featureIndex @param {number} taskIndex @param {{title: string, lines: string[]}} draft */
    updateTask(project, featureIndex, taskIndex, draft) {
      const task = project.features[featureIndex].tasks[taskIndex];
      if (task.title === draft.title && task.lines.length === draft.lines.length && task.lines.every((line, index) => line === draft.lines[index])) return false;
      task.title = draft.title;
      task.lines = draft.lines.slice();
      return true;
    },
    /** @param {MDProject} project @param {number} fromIndex @param {number} toIndex */
    moveFeature(project, fromIndex, toIndex) {
      const feature = project.features[fromIndex];
      if (!feature || feature.isBacklog || feature.isArchived) return false;
      const range = tabRange(project, feature.tab || null);
      return moveItem(project.features, fromIndex, Math.max(range.start, Math.min(toIndex, range.end - 1)));
    },
    /** @param {MDProject} project @param {number} featureIndex */
    archiveFeature(project, featureIndex) {
      const feature = project.features[featureIndex];
      if (!canArchiveFeature(feature)) return false;
      feature.isArchived = true;
      feature.isPinned = false;
      return true;
    },
    /** @param {MDProject} project @param {number} featureIndex */
    unarchiveFeature(project, featureIndex) {
      const feature = project.features[featureIndex];
      if (!feature?.isArchived) return false;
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
    /** @param {MDProject} project @param {number} featureIndex @param {boolean} pinned */
    setFeaturePinned(project, featureIndex, pinned) {
      const feature = project.features[featureIndex];
      const sameTab = project.features.filter(item => inTab(item, feature?.tab || null));
      if (!feature || feature.isBacklog || feature.isArchived || Boolean(feature.isPinned) === pinned && (!pinned || sameTab.filter(item => item.isPinned).length === 1)) return false;
      if (pinned) sameTab.forEach(item => { item.isPinned = item === feature; });
      else feature.isPinned = false;
      return true;
    },
    /** @param {MDProject} project @param {number} fromFeature @param {number} fromIndex @param {number} toFeature @param {number} toIndex */
    moveTask(project, fromFeature, fromIndex, toFeature, toIndex) {
      if (fromFeature === toFeature && fromIndex === toIndex) return false;
      if (project.features[toFeature]?.isArchived) return false;
      const task = project.features[fromFeature].tasks.splice(fromIndex, 1)[0];
      if (!task) return false;
      project.features[toFeature].tasks.splice(toIndex, 0, task);
      return true;
    },
    emptyBacklog,
    /** @param {MDProject} project @returns {number} */
    createBacklog(project) {
      project.features.push(emptyBacklog());
      return project.features.length - 1;
    },
    /** @param {MDProject} project @param {number} featureIndex */
    deleteFeature(project, featureIndex) {
      if (!project.features[featureIndex]) return false;
      project.features.splice(featureIndex, 1);
      return true;
    },
    /** @param {MDProject} project @param {number} featureIndex @param {number} taskIndex */
    deleteTask(project, featureIndex, taskIndex) {
      if (!project.features[featureIndex]?.tasks[taskIndex]) return false;
      project.features[featureIndex].tasks.splice(taskIndex, 1);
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
    // extent of #Info and #Warn blocks stays decided by the Markdown parser alone. Without
    // neighbours the todo follows the anchor; the unnamed group (anchor -1) appends after the
    // task content, separated by a blank line that ends a preceding note block.
    /** @param {MDProject} project @param {number} fromFeature @param {number} fromTask @param {number} fromLine @param {number} toFeature @param {number} toTask @param {number} toAnchorLine @param {number | null} nextLine @param {number | null} previousLine */
    moveTodo(project, fromFeature, fromTask, fromLine, toFeature, toTask, toAnchorLine, nextLine, previousLine) {
      const source = project.features[fromFeature].tasks[fromTask];
      const target = project.features[toFeature].tasks[toTask];
      const todo = source.lines.splice(fromLine, 1)[0];
      if (todo === undefined) return false;
      /** @param {number} line */
      const shifted = line => source === target && fromLine < line ? line - 1 : line;
      if (nextLine !== null) target.lines.splice(shifted(nextLine), 0, todo);
      else if (previousLine !== null) target.lines.splice(shifted(previousLine) + 1, 0, todo);
      else if (toAnchorLine >= 0) target.lines.splice(shifted(toAnchorLine) + 1, 0, todo);
      else {
        const heading = target.lines.findIndex(line => /^####\s+.+?\s*#*\s*$/.test(line));
        let end = heading >= 0 ? heading : target.lines.length;
        while (end > 0 && !target.lines[end - 1].trim()) end--;
        if (!end) target.lines.splice(0, 0, todo);
        else if (end < target.lines.length && !target.lines[end].trim()) target.lines.splice(end + 1, 0, todo);
        else target.lines.splice(end, 0, "", todo);
      }
      return true;
    },
    /** @param {MDTask} task @param {number} lineIndex @param {boolean} checked */
    setTodo(task, lineIndex, checked) {
      const match = task.lines[lineIndex].match(/^\s*[-*+]\s+(?:\[[ xX]\]\s+)?(.*)$/);
      if (!match) return false;
      const text = match[1].replace(/^~(.*)~$/, "$1");
      const next = `- [${checked ? "x" : " "}] ${checked ? `~${text}~` : text}`;
      if (task.lines[lineIndex] === next) return false;
      task.lines[lineIndex] = next;
      return true;
    }
  };
})(window.MDManager);
