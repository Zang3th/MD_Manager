import { dates } from "@zang3th/md-libs/core";

window.MDManager = window.MDManager || /** @type {MDApp} */ ({});

// The archive timeline: activity days of archived features, the scale and ticks of the plot, and one lane per feature.
(function (app) {
  const archiveMonthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const dayMs = 24 * 60 * 60 * 1000;
  /** Spans up to ten years show quarters under years; up to fifty years, years under five-year steps. */
  const decadeDays = 3653;
  const halfCenturyDays = 18263;
  /** Upper bound of anchored steps searched in each direction from the origin of a tick interval. */
  const maxAnchoredSteps = 400;
  /** At most this many ticks are drawn; longer series are thinned evenly. */
  const maxTicks = 200;
  /** Share of the data span added on both sides of the plot. */
  const plotPadding = 0.04;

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
    for (let index = -1; index > -maxAnchoredSteps; index -= 1) {
      const time = archiveAnchoredTime(interval, index, origin);
      if (time < first) break;
      times.unshift(time);
    }
    for (let index = 0; index < maxAnchoredSteps; index += 1) {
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
    if (spanDays <= decadeDays) return { minor: { unit: "quarter", step: 1 }, major: { unit: "year", step: 1 } };
    if (spanDays <= halfCenturyDays) return { minor: { unit: "year", step: 1 }, major: { unit: "year", step: 5 } };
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
    if (ticks.length <= maxTicks) return ticks;
    // Keep the ruler bounded without discarding its tail. Extreme but valid four-digit year spans
    // can produce more calendar boundaries than the browser can use; sampling the complete sorted
    // sequence preserves coverage at both ends instead of concentrating every line at the start.
    return Array.from({ length: maxTicks }, (_, index) => ticks[Math.round(index * (ticks.length - 1) / (maxTicks - 1))]);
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
    if (spanDays <= decadeDays) return { unit: "year", step: 1 };
    if (spanDays <= halfCenturyDays) return { unit: "year", step: 5 };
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
    const padding = Math.max(1, Math.round(dataSpan * plotPadding));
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

  /** @param {MDFeature} feature */
  function archiveSortKey(feature) {
    const version = feature.version?.trim().match(/^v?(\d+(?:\.\d+)*)(?:[-+].*)?$/i);
    if (version) return { kind: 0, parts: version[1].split(".").map(Number), value: 0 };
    const date = feature.dates?.map(range => parsedArchiveDate(range.from)).find(Boolean);
    if (date) return { kind: 1, parts: [], value: date.time };
    return { kind: 2, parts: [], value: 0 };
  }

  /** Archive order: by version, then by first date, then features without either. @param {MDFeature} left @param {MDFeature} right */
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

  app.archive = { timeline: archiveTimeline, displayDate: archiveDisplayDate, dayLabel: archiveDayLabel, recordedDays: recordedFeatureDays, compare: compareArchivedFeatures };
})(window.MDManager);
