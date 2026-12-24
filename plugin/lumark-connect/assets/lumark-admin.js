(function () {
  "use strict";

  function plain(text) {
    return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  }

  function markPalette(selected) {
    document.querySelectorAll("[data-design-palette]").forEach(function (button) {
      button.setAttribute("aria-pressed", button === selected ? "true" : "false");
    });
  }

  function setColor(input, color) {
    input.value = color;
    input.parentElement.querySelector("small").textContent = color;
  }

  function applyPalette(button) {
    var palette = JSON.parse(button.getAttribute("data-design-palette"));
    Object.keys(palette).forEach(function (key) {
      setColor(document.querySelector('[data-design-color][name="' + key + '"]'), palette[key]);
    });
    markPalette(button);
  }

  function copy(button) {
    var label = button.textContent;
    var code = button.getAttribute("data-lumark-copy");
    var done = function () {
      button.textContent = "Copiado";
      setTimeout(function () { button.textContent = label; }, 1800);
    };
    // El portapapeles solo existe en sitios https.
    if (navigator.clipboard) navigator.clipboard.writeText(code).then(done, function () { window.prompt("Copia este código:", code); });
    else window.prompt("Copia este código:", code);
  }

  // En teléfono las secciones se deslizan: la actual debe quedar a la vista.
  var active = document.querySelector(".lumark-tabs .active");
  if (active) active.parentElement.scrollLeft = active.offsetLeft - active.parentElement.offsetLeft - 40;

  document.addEventListener("click", function (event) {
    var palette = event.target.closest("[data-design-palette]");
    if (palette) return applyPalette(palette);
    var copier = event.target.closest("[data-lumark-copy]");
    if (copier) return copy(copier);
    var risky = event.target.closest("[data-confirm]");
    if (risky && !window.confirm(risky.getAttribute("data-confirm"))) event.preventDefault();
  });

  document.addEventListener("input", function (event) {
    var input = event.target;
    if (input.matches("[data-design-color]")) {
      setColor(input, input.value);
      markPalette(null);
    } else if (input.matches("[data-design-range]")) {
      input.parentElement.querySelector("output").textContent = input.value + "px";
    } else if (input.matches("[data-whatsapp-number]")) {
      var number = input.value.replace(/\D/g, "");
      var link = document.querySelector("[data-whatsapp-preview]");
      link.href = "https://wa.me/" + number;
      link.hidden = !number;
    } else if (input.matches("[data-lumark-search]")) {
      var wanted = plain(input.value.trim());
      var found = 0;
      document.querySelectorAll("[data-lumark-item]").forEach(function (row) {
        row.hidden = plain(row.textContent).indexOf(wanted) === -1;
        if (!row.hidden) found++;
      });
      document.querySelector("[data-lumark-none]").hidden = found > 0;
    }
  });
})();
