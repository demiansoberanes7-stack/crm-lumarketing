(function () {
  "use strict";

  function showView(app, key) {
    var item = app.querySelector('[data-wppc-view="' + key + '"]');
    if (!item) return;
    app.querySelectorAll("[data-wppc-section]").forEach(function (section) {
      section.hidden = section.getAttribute("data-wppc-section") !== key;
    });
    app.querySelectorAll("[data-wppc-view]").forEach(function (button) {
      var active = button === item;
      button.classList.toggle("wppc-active", active);
      if (active) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    app.querySelector("[data-wppc-crumb]").textContent = item.querySelector("span:nth-child(2)").textContent;
    app.querySelector("[data-wppc-sidebar]").classList.remove("wppc-open");
    if (app.getBoundingClientRect().top < 0) app.scrollIntoView();
  }

  function normalize(value) {
    return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  }

  function setupList(list) {
    var items = Array.from(list.querySelectorAll("[data-wppc-item]"));
    var search = list.querySelector("[data-wppc-search]");
    var filters = Array.from(list.querySelectorAll("[data-wppc-filter]"));
    var pager = list.querySelector("[data-wppc-pager]");
    var pages = list.querySelector("[data-wppc-pages]");
    var checkAll = list.querySelector("[data-wppc-check-all]");
    var size = Number(list.getAttribute("data-page-size"));
    var page = 0;
    var matching = items;

    function pageButton(label, target, options) {
      var button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.setAttribute("aria-label", options.name || "Página " + label);
      button.disabled = Boolean(options.disabled);
      if (options.current) {
        button.className = "wppc-page-current";
        button.setAttribute("aria-current", "page");
      }
      button.addEventListener("click", function () { page = target; render(); });
      pages.appendChild(button);
    }

    function render() {
      var count = Math.max(1, Math.ceil(matching.length / size));
      var visible = matching.slice(page * size, (page + 1) * size);
      items.forEach(function (item) { item.hidden = visible.indexOf(item) === -1; });
      list.querySelector("[data-wppc-shown]").textContent = String(visible.length);
      list.querySelector("[data-wppc-total]").textContent = String(matching.length);
      list.querySelector("[data-wppc-empty]").hidden = matching.length > 0;
      pager.hidden = matching.length === 0;
      pages.textContent = "";
      if (count === 1) return;
      pageButton("←", page - 1, { name: "Página anterior", disabled: page === 0 });
      var first = Math.max(0, Math.min(page - 2, count - 5));
      for (var i = first; i < Math.min(count, first + 5); i += 1) pageButton(String(i + 1), i, { current: i === page });
      pageButton("→", page + 1, { name: "Página siguiente", disabled: page === count - 1 });
    }

    function filter() {
      var query = normalize(search ? search.value.trim() : "");
      matching = items.filter(function (item) {
        return normalize(item.getAttribute("data-search") || "").indexOf(query) !== -1 && filters.every(function (select) {
          return !select.value || item.getAttribute("data-" + select.getAttribute("data-wppc-filter")) === select.value;
        });
      });
      page = 0;
      render();
    }

    // Una celda que empieza con = + - @ se ejecutaría como fórmula en Excel; un teléfono, no.
    function csvCell(node) {
      var value = node.textContent.trim();
      if (/^[=+\-@\t\r]/.test(value) && !/^\+[\d\s()-]+$/.test(value)) value = "'" + value;
      return '"' + value.replace(/"/g, '""') + '"';
    }

    function exportCsv(name) {
      var checked = matching.filter(function (item) { return item.querySelector("[data-wppc-check]").checked; });
      var rows = [Array.from(list.querySelectorAll("[data-wppc-csv-head]"))].concat((checked.length ? checked : matching).map(function (item) {
        return Array.from(item.querySelectorAll("[data-wppc-csv]"));
      }));
      var csv = "\ufeff" + rows.map(function (cells) { return cells.map(csvCell).join(","); }).join("\r\n");
      var link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      link.download = name + ".csv";
      link.click();
      setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
    }

    if (search) search.addEventListener("input", filter);
    filters.forEach(function (select) { select.addEventListener("change", filter); });
    if (checkAll) checkAll.addEventListener("change", function () {
      items.forEach(function (item) {
        item.querySelector("[data-wppc-check]").checked = checkAll.checked && matching.indexOf(item) !== -1;
      });
    });
    var exporter = list.querySelector("[data-wppc-export]");
    if (exporter) exporter.addEventListener("click", function () { exportCsv(exporter.getAttribute("data-wppc-export")); });
    render();
  }

  document.querySelectorAll("[data-wppc-app]").forEach(function (app) {
    app.addEventListener("click", function (event) {
      var target = event.target.closest("[data-wppc-view],[data-wppc-go]");
      if (target) showView(app, target.getAttribute("data-wppc-view") || target.getAttribute("data-wppc-go"));
      else if (event.target.closest("[data-wppc-menu]")) app.querySelector("[data-wppc-sidebar]").classList.toggle("wppc-open");
      else if (!event.target.closest("[data-wppc-sidebar]")) app.querySelector("[data-wppc-sidebar]").classList.remove("wppc-open");
    });
    app.querySelectorAll("[data-wppc-list]").forEach(setupList);
  });
})();
