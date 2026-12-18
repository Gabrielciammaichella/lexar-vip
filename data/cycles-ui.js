(function () {
  const formatMoney = cents => "$ " + new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 }).format((Number(cents) || 0) / 100);
  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  window.renderCycleCards = function (container, cycles, { detailLinks = false } = {}) {
    container.replaceChildren();
    const dayMs = 86400000;
    for (const cycle of cycles) {
      const totalDays = Math.max(1, Number(cycle.dias) || 100);
      const paidDays = Math.min(totalDays, Math.max(0, Number(cycle.diasPagados) || 0));
      const active = cycle.estado === "ACTIVE";
      const card = element("article", "cycle-card");
      const head = element("div", "cycle-head");
      head.append(element("div", "cycle-name", cycle.nombre || "Alquiler"));
      head.append(element("span", "cycle-badge" + (active ? "" : " finished"), active ? "Generando rendimiento" : "Ciclo completado"));

      const stats = element("div", "cycle-stats");
      const addStat = (label, value, highlight = false) => {
        const stat = element("div", "cycle-stat");
        stat.append(element("span", "", label), element("strong", highlight ? "cycle-yield" : "", value));
        stats.append(stat);
      };
      addStat("Rendimiento diario", formatMoney(cycle.rentaDiariaCents), true);
      addStat("Rendimiento acreditado", formatMoney((Number(cycle.rentaDiariaCents) || 0) * paidDays), true);
      addStat("Progreso del ciclo", paidDays + " de " + totalDays + " días");
      addStat("Valor del equipo", formatMoney(cycle.montoCents));

      const progress = element("div", "cycle-progress");
      progress.setAttribute("role", "progressbar");
      progress.setAttribute("aria-label", "Días acreditados del ciclo");
      progress.setAttribute("aria-valuemin", "0");
      progress.setAttribute("aria-valuemax", String(totalDays));
      progress.setAttribute("aria-valuenow", String(paidDays));
      const fill = element("i");
      fill.style.width = (paidDays / totalDays * 100) + "%";
      progress.append(fill);

      const foot = element("div", "cycle-foot");
      if (active) {
        const startAt = Date.parse(cycle.inicioAt || "");
        if (Number.isFinite(startAt)) {
          const remaining = Math.max(0, startAt + (paidDays + 1) * dayMs - Date.now());
          const hours = Math.floor(remaining / 3600000);
          const minutes = Math.floor((remaining % 3600000) / 60000);
          foot.textContent = "Próxima acreditación en " + hours + " h " + minutes + " min";
        } else foot.textContent = "Ciclo activo";
      } else {
        foot.textContent = cycle.capitalDevuelto ? "Ciclo finalizado · valor del equipo devuelto" : "Ciclo finalizado";
      }
      card.append(head, stats, progress, foot);
      if (detailLinks && cycle.alquilerId) {
        const link = element("a", "cycle-detail-link", "Ver este ciclo");
        link.href = "alquiler.html?id=" + encodeURIComponent(cycle.alquilerId);
        card.append(link);
      }
      container.append(card);
    }
  };
})();
