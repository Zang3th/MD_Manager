import { modal, popover as floating } from "@zang3th/md-libs/ui";

window.MDManager = window.MDManager || /** @type {MDApp} */ ({});

// The statistics dialog: charts of the workspace, their detail popup, and the dialog's focus ring.
(function (app) {
  /**
   * @param {{prepare: () => {project: MDProject, features: MDFeature[]} | null}} options
   * `prepare` closes what the dialog would cover and returns the charted project, or null while the dialog may not open.
   */
  function create({ prepare }) {
    const statisticsDialog = /** @type {HTMLDialogElement} */ (document.getElementById("statisticsDialog"));
    const chartDetails = document.getElementById("chartDetails");
    /** @type {MDStatisticsCharts | null} */
    let statisticsData = null;
    /** @type {Array<{element: Element, kind: "scatter" | "histogram", width: number, height: number}>} */
    let statisticsPlots = [];
    /** @type {Element | null} */
    let chartMark = null;
    /** @type {number | null} */
    let statisticsFrame = null;
    /** @type {number | null} */
    let chartHideTimer = null;
    const statisticsObserver = new ResizeObserver(scheduleStatisticsLayout);

    function hideChartDetails() {
      if (chartHideTimer !== null) window.clearTimeout(chartHideTimer);
      chartHideTimer = null;
      chartMark?.setAttribute("aria-expanded", "false");
      chartMark?.removeAttribute("aria-describedby");
      chartMark = null;
      chartDetails.hidden = true;
    }

    function layoutStatistics() {
      statisticsFrame = null;
      if (!statisticsDialog.open || !statisticsData) return;
      // Read both plots together, then render only the geometries that actually changed.
      const sizes = statisticsPlots.map(plot => ({ plot, width: Math.floor(plot.element.clientWidth), height: Math.floor(plot.element.clientHeight) }));
      const resized = sizes.filter(size => size.width !== size.plot.width || size.height !== size.plot.height);
      if (resized.length) {
        hideChartDetails();
        for (const { plot, width, height } of resized) {
          plot.width = width;
          plot.height = height;
          app.render.statisticsPlot(statisticsData, plot.kind, width, height, plot.element);
        }
        return;
      }
      if (!chartMark || chartDetails.hidden) return;
      const anchor = chartMark.getBoundingClientRect();
      const popup = chartDetails.getBoundingClientRect();
      const bounds = statisticsDialog.getBoundingClientRect();
      const { left, top } = floating.place(anchor, popup, bounds, { side: "right", gap: 10, margin: 12 });
      chartDetails.style.left = `${Math.round(left)}px`;
      chartDetails.style.top = `${Math.round(top)}px`;
      chartDetails.classList.add("is-positioned");
    }

    function scheduleStatisticsLayout() {
      if (statisticsDialog.open && statisticsFrame === null) statisticsFrame = requestAnimationFrame(layoutStatistics);
    }

    /** @param {Element} mark */
    function showChartDetails(mark) {
      if (!statisticsData || !statisticsDialog.open) return;
      if (mark.hasAttribute("data-chart-bin")) {
        hideChartDetails();
        return;
      }
      if (chartHideTimer !== null) window.clearTimeout(chartHideTimer);
      chartHideTimer = null;
      if (chartMark === mark) return;
      hideChartDetails();
      chartMark = mark;
      app.render.chartDetails(statisticsData, mark);
      mark.setAttribute("aria-expanded", "true");
      mark.setAttribute("aria-describedby", "chartDetails");
      chartDetails.classList.remove("is-positioned");
      chartDetails.hidden = false;
      scheduleStatisticsLayout();
    }

    function scheduleChartHide() {
      if (chartHideTimer !== null) window.clearTimeout(chartHideTimer);
      chartHideTimer = window.setTimeout(() => {
        chartHideTimer = null;
        if (chartDetails.matches(":hover") || chartDetails.contains(document.activeElement)) return;
        const focused = document.activeElement?.closest(".chart-mark");
        if (focused) showChartDetails(focused);
        else hideChartDetails();
      }, 120);
    }

    function open() {
      const source = prepare();
      if (!source) return;
      if (!statisticsData) {
        statisticsData = app.status.charts(source.features, (/** @type {MDTask} */ task) => app.render.taskContent(task).todos);
        app.render.statistics(source.project, statisticsData);
        statisticsPlots = Array.from(/** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll("#statisticsContent .statistics-plot")), element => ({ element, kind: /** @type {"scatter" | "histogram"} */ (element.dataset.chart), width: 0, height: 0 }));
      }
      statisticsDialog.showModal();
      statisticsDialog.focus({ preventScroll: true });
      for (const plot of statisticsPlots) statisticsObserver.observe(plot.element);
      scheduleStatisticsLayout();
    }

    function invalidate() {
      if (statisticsDialog.open) statisticsDialog.close();
      hideChartDetails();
      statisticsObserver.disconnect();
      if (statisticsFrame !== null) cancelAnimationFrame(statisticsFrame);
      statisticsFrame = null;
      statisticsData = null;
      statisticsPlots = [];
      document.getElementById("statisticsContent").replaceChildren();
      chartDetails.replaceChildren();
    }

    statisticsDialog.addEventListener("close", () => {
      hideChartDetails();
      statisticsObserver.disconnect();
      if (statisticsFrame !== null) cancelAnimationFrame(statisticsFrame);
      statisticsFrame = null;
      if (!document.body.classList.contains("start-view")) document.querySelector("#projectStats .stats-menu-button")?.focus({ preventScroll: true });
    });
    document.getElementById("closeStatistics").addEventListener("click", () => statisticsDialog.close());
    modal.closeOnBackdrop({ dialog: statisticsDialog, close: () => statisticsDialog.close(), dismiss: "click" });
    statisticsDialog.addEventListener("pointerover", event => {
      const mark = /** @type {Element} */ (event.target).closest(".chart-mark");
      if (mark) showChartDetails(mark);
      else if (chartDetails.contains(event.target instanceof Node ? event.target : null) && chartHideTimer !== null) {
        window.clearTimeout(chartHideTimer);
        chartHideTimer = null;
      }
    });
    statisticsDialog.addEventListener("pointerout", event => {
      if (/** @type {Element} */ (event.target).closest(".chart-mark,.chart-details")) scheduleChartHide();
    });
    statisticsDialog.addEventListener("focusin", event => {
      const mark = /** @type {Element} */ (event.target).closest(".chart-mark");
      if (mark) showChartDetails(mark);
      else if (!chartDetails.contains(event.target instanceof Node ? event.target : null)) hideChartDetails();
    });
    statisticsDialog.addEventListener("keydown", event => {
      if (event.key === "Tab") {
        const first = document.getElementById("closeStatistics");
        const last = !chartDetails.hidden ? chartDetails : statisticsDialog.querySelector(`[data-chart-bin="${(statisticsData?.bins.length || 0) - 1}"]`) || first;
        if ((event.shiftKey && (document.activeElement === first || document.activeElement === statisticsDialog)) || (!event.shiftKey && document.activeElement === last)) {
          event.preventDefault();
          (/** @type {HTMLElement | SVGElement} */ (event.shiftKey ? last : first)).focus({ preventScroll: true });
          return;
        }
      }
      const mark = /** @type {Element} */ (event.target).closest(".chart-mark");
      if (mark && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        showChartDetails(mark);
      }
    });
    statisticsDialog.addEventListener("scroll", event => {
      if (chartDetails.contains(event.target instanceof Node ? event.target : null)) return;
      const focused = document.activeElement?.closest(".chart-mark");
      if (focused) { showChartDetails(focused); scheduleStatisticsLayout(); }
      else hideChartDetails();
    }, true);

    return { open, invalidate, isOpen: () => statisticsDialog.open };
  }

  app.statistics = { create };
})(window.MDManager);
