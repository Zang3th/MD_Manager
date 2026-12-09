window.MDManager = window.MDManager || /** @type {MDApp} */ ({});

// The pointer feedback of the archive timeline: the day crosshair and the label of the hovered segment or point.
(function (app) {
  /** @param {{schedulePosition: () => void}} options `schedulePosition` places the label in the next frame. */
  function create({ schedulePosition }) {
    /** @type {{anchor: HTMLElement, label: HTMLElement} | null} */
    let archiveObjectLabel = null;
    /** @type {number | null} */
    let archiveCrosshairFrame = null;
    /** @type {{timeline: HTMLElement, scroller: HTMLElement, scrollLeft: number, plotLeft: number, plotWidth: number, plotStartDay: number, spanDays: number, readoutWidth: number, minorWidth: number, day: number | null, clientX: number, line: SVGPathElement, readout: HTMLElement, readoutText: Text} | null} */
    let archiveCrosshairState = null;

    function hideArchiveObjectLabel() {
      if (archiveObjectLabel) {
        const label = archiveObjectLabel.label;
        label.classList.remove("is-positioned");
        label.style.removeProperty("--archive-object-left");
        label.style.removeProperty("--archive-object-top");
        label.style.removeProperty("--archive-object-width");
        label.style.removeProperty("--archive-object-height");
      }
      archiveObjectLabel = null;
    }

    function positionArchiveObjectLabel() {
      const current = archiveObjectLabel;
      if (!current) return;
      if (!current.anchor.isConnected || !current.anchor.matches(":hover")) { hideArchiveObjectLabel(); return; }
      const anchor = current.anchor.getBoundingClientRect();
      const plot = current.anchor.closest(".archive-swimlane-plot").getBoundingClientRect();
      const frozen = current.anchor.closest(".archive-swimlane-row").querySelector(".archive-swimlane-label").getBoundingClientRect();
      const axisBottom = document.querySelector("#archive .archive-date-axis").getBoundingClientRect().bottom;
      const grouped = current.anchor.classList.contains("archive-collision-group");
      const left = Math.max(plot.left, frozen.right + 4);
      const right = Math.min(plot.right + 8, window.innerWidth - 12);
      if (right <= left || anchor.bottom <= axisBottom || anchor.top >= window.innerHeight - 12) { hideArchiveObjectLabel(); return; }
      const available = right - left;
      const label = current.label.getBoundingClientRect();
      const width = Math.min(label.width, available);
      const center = Math.max(left + width / 2, Math.min(right - width / 2, anchor.left + anchor.width / 2));
      const height = Math.min(label.height, window.innerHeight - axisBottom - 24);
      let top = anchor.top - height - 8;
      if (frozen.top <= axisBottom + .01 || top < axisBottom + 6) top = anchor.bottom + 8;
      if (grouped) top = Math.max(axisBottom + 6, Math.min(top, window.innerHeight - height - 12));
      current.label.style.setProperty("--archive-object-left", `${grouped ? center : center - anchor.left}px`);
      current.label.style.setProperty("--archive-object-top", `${grouped ? top : top - anchor.top}px`);
      current.label.style.setProperty("--archive-object-width", `${available}px`);
      current.label.style.setProperty("--archive-object-height", `${Math.max(0, window.innerHeight - top - 12)}px`);
      current.label.classList.add("is-positioned");
    }

    /** @param {PointerEvent} event */
    function moveArchiveObjectLabel(event) {
      const anchor = /** @type {HTMLElement | null} */ (/** @type {Element} */ (event.target).closest(".archive-active-segment,.archive-pause-segment,.archive-date-point"));
      if (archiveObjectLabel?.anchor === anchor) return;
      hideArchiveObjectLabel();
      if (anchor?.matches(".archive-date-point:not(.archive-collision-group)")) return;
      const label = /** @type {HTMLElement | null} */ (anchor?.querySelector(".archive-object-label"));
      if (!anchor || !label) return;
      archiveObjectLabel = { anchor, label };
      schedulePosition();
    }

    function hideArchiveCrosshair() {
      if (archiveCrosshairFrame !== null) cancelAnimationFrame(archiveCrosshairFrame);
      archiveCrosshairFrame = null;
      archiveCrosshairState?.timeline.classList.remove("archive-crosshair-active");
      archiveCrosshairState = null;
    }

    function updateArchiveCrosshair() {
      archiveCrosshairFrame = null;
      const state = archiveCrosshairState;
      if (!state?.timeline.isConnected || !state.plotWidth || !state.spanDays) {
        hideArchiveCrosshair();
        return;
      }
      const position = Math.max(0, Math.min(state.plotWidth, state.clientX - state.plotLeft));
      const lastDay = state.plotStartDay + state.spanDays - 1;
      const day = Math.max(state.plotStartDay, Math.min(lastDay, Math.round(state.plotStartDay + position / state.plotWidth * state.spanDays)));
      if (state.day === day) return;
      state.day = day;
      const gridLine = app.layout.archiveGridLine(state.timeline, day);
      const lineX = gridLine?.x ?? (day - state.plotStartDay) / state.spanDays * state.plotWidth;
      const lineWidth = gridLine?.width ?? state.minorWidth;
      const badgeInset = state.readoutWidth / 2 + 4;
      const badgeX = Math.max(badgeInset, Math.min(lineX, state.plotWidth - badgeInset));
      state.line.setAttribute("d", `M${lineX} 0V100`);
      const strokeWidth = `${lineWidth}px`;
      if (state.line.style.strokeWidth !== strokeWidth) state.line.style.strokeWidth = strokeWidth;
      state.readout.style.transform = `translate3d(${badgeX}px,0,0) translateX(-50%)`;
      state.readoutText.data = app.archive.dayLabel(day);
      if (!state.timeline.classList.contains("archive-crosshair-active")) state.timeline.classList.add("archive-crosshair-active");
    }

    /** @param {PointerEvent} event */
    function moveArchiveCrosshair(event) {
      if (event.pointerType !== "mouse") {
        hideArchiveCrosshair();
        return;
      }
      const plot = /** @type {HTMLElement | null} */ (/** @type {Element} */ (event.target).closest(".archive-swimlane-plot"));
      const rows = /** @type {HTMLElement | null} */ (plot?.closest(".archive-swimlane-rows"));
      const timeline = /** @type {HTMLElement | null} */ (rows?.closest(".archive-date-timeline"));
      const scroller = /** @type {HTMLElement | null} */ (timeline?.closest(".archive-content"));
      if (!plot || !rows || !timeline || !scroller) {
        hideArchiveCrosshair();
        return;
      }
      if (archiveCrosshairState?.timeline !== timeline) {
        const axis = /** @type {HTMLElement | null} */ (timeline.querySelector(".archive-date-axis"));
        const line = /** @type {SVGPathElement | null} */ (rows.querySelector(".archive-crosshair-line"));
        const readout = /** @type {HTMLElement | null} */ (axis?.querySelector(".archive-crosshair-readout"));
        const plotStartDay = Number(axis?.dataset.archivePlotStart);
        const spanDays = Number(axis?.dataset.archivePlotSpan);
        const bounds = plot.getBoundingClientRect();
        if (!line || !readout || !Number.isFinite(plotStartDay) || !(spanDays > 0) || !bounds.width) {
          hideArchiveCrosshair();
          return;
        }
        // Replacing the badge's child nodes invalidates relational styles throughout the archive.
        // Keep one text node and update its data when the selected day changes.
        const readoutText = readout.firstChild instanceof Text ? readout.firstChild : document.createTextNode("");
        if (!readoutText.parentNode) readout.append(readoutText);
        archiveCrosshairState = {
          timeline,
          scroller,
          scrollLeft: scroller.scrollLeft,
          plotLeft: bounds.left,
          plotWidth: bounds.width,
          plotStartDay,
          spanDays,
          readoutWidth: readout.offsetWidth,
          minorWidth: parseFloat(getComputedStyle(timeline).getPropertyValue("--archive-grid-minor-width")),
          day: null,
          clientX: event.clientX,
          line,
          readout,
          readoutText
        };
      } else archiveCrosshairState.clientX = event.clientX;
      if (archiveCrosshairFrame === null) archiveCrosshairFrame = requestAnimationFrame(updateArchiveCrosshair);
    }

    /** Hides the crosshair when the timeline scrolls sideways under it. @param {EventTarget | null} target */
    function scrolled(target) {
      if (archiveCrosshairState && target === archiveCrosshairState.scroller && archiveCrosshairState.scroller.scrollLeft !== archiveCrosshairState.scrollLeft) hideArchiveCrosshair();
    }

    function resized() {
      hideArchiveCrosshair();
      if (archiveObjectLabel) {
        archiveObjectLabel.label.style.removeProperty("--archive-object-width");
        archiveObjectLabel.label.style.removeProperty("--archive-object-height");
      }
    }

    function hide() {
      hideArchiveCrosshair();
      hideArchiveObjectLabel();
    }

    /** @param {PointerEvent} event */
    function move(event) {
      moveArchiveObjectLabel(event);
      moveArchiveCrosshair(event);
    }

    return { hide, move, moveLabel: moveArchiveObjectLabel, positionLabel: positionArchiveObjectLabel, scrolled, resized };
  }

  app.archivePointer = { create };
})(window.MDManager);
