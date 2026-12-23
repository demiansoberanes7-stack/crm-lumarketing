(function () {
  "use strict";

  var designPalettes = {
    arveo: {
      primary_color: "#111111", secondary_color: "#c9a24b", price_color: "#8a6516",
      title_color: "#111111", text_color: "#55524b", button_text_color: "#f3d88f"
    },
    lumark: {
      primary_color: "#0f3d3e", secondary_color: "#b98a4b", price_color: "#9a7134",
      title_color: "#0f3d3e", text_color: "#5b6670", button_text_color: "#b98a4b"
    },
    oceano: {
      primary_color: "#174a7e", secondary_color: "#d29b3d", price_color: "#a65e28",
      title_color: "#16324f", text_color: "#56697a", button_text_color: "#ffffff"
    },
    olivo: {
      primary_color: "#405a34", secondary_color: "#c87d3a", price_color: "#a95032",
      title_color: "#30442a", text_color: "#576354", button_text_color: "#ffffff"
    }
  };

  function applyPalette(name) {
    var palette = designPalettes[name];
    if (!palette) return;
    Object.keys(palette).forEach(function (key) {
      var color = palette[key];
      var picker = document.querySelector('[data-design-color="' + key + '"]');
      var text = document.querySelector('[data-color-text="' + key + '"]');
      if (picker) picker.value = color;
      if (text) text.value = color.toUpperCase();
    });
    document.querySelectorAll("[data-design-palette]").forEach(function (button) {
      button.setAttribute("aria-pressed", button.getAttribute("data-design-palette") === name ? "true" : "false");
    });
  }

  function setAction(value) {
    var input = document.querySelector('input[name="lc_action"]');
    if (input) input.value = value;
  }

  function submit() {
    var form = document.querySelector(".lumark-form");
    if (form) form.submit();
  }

  function shortcode() {
    var parts = ["[lumark_inventory"];
    var form = document.querySelector(".lumark-form");
    if (!form) return;
    Array.prototype.forEach.call(form.querySelectorAll(".lumark-generator input, .lumark-generator select"), function (input) {
      var name = input.getAttribute("name");
      if (!name) return;
      var value = input.type === "checkbox" ? (input.checked ? "true" : "") : input.value;
      if (value) parts.push(name.replace("preset_", "") + '="' + value + '"');
    });
    parts.push("]");
    var output = document.getElementById("lumark-shortcode-output");
    if (output) output.textContent = parts.join(" ");
  }

  document.addEventListener("click", function (event) {
    var palette = event.target.closest("[data-design-palette]");
    if (palette) { applyPalette(palette.getAttribute("data-design-palette")); return; }
    var button = event.target.closest(".lumark-action");
    if (!button) return;
    var action = button.getAttribute("data-action");
    var connectionId = document.querySelector('input[name="lc_connection_id"]');
    if (connectionId) connectionId.value = button.getAttribute("data-connection-id") || "";
    if (action === "build_shortcode") { shortcode(); return; }
    if (action === "copy_shortcode") {
      var code = document.getElementById("lumark-shortcode-output");
      if (code && navigator.clipboard) navigator.clipboard.writeText(code.textContent);
      return;
    }
    var confirmations = {
      disconnect: "¿Desconectar la integración? El inventario local se conservará.",
      disconnect_connection: "¿Desconectar este inventario de WordPress? Dejará de publicarse en el sitio.",
      sync: "¿Sincronizar el inventario ahora?",
      sync_connection: "¿Sincronizar este inventario ahora?",
      register_webhook: "¿Registrar y verificar el webhook?",
      register_connection_webhook: "¿Registrar y verificar el webhook de este inventario?",
    };
    if (confirmations[action] && !window.confirm(confirmations[action])) return;
    setAction(action);
    submit();
  });

  document.addEventListener("input", function (event) {
    var input = event.target;
    if (!(input instanceof HTMLInputElement || input instanceof HTMLSelectElement)) return;
    if (input.matches("[data-design-color]")) {
      var key = input.getAttribute("data-design-color");
      var text = document.querySelector('[data-color-text="' + key + '"]');
      if (text) text.value = input.value.toUpperCase();
      return;
    }
    if (input.matches("[data-color-text]")) {
      var colorKey = input.getAttribute("data-color-text");
      if (!/^#[0-9a-fA-F]{6}$/.test(input.value)) return;
      var picker = document.querySelector('[data-design-color="' + colorKey + '"]');
      if (picker) picker.value = input.value;
      return;
    }
    var rangeKey = input.getAttribute("data-design-range");
    if (rangeKey) {
      var unit = input.getAttribute("data-unit") || "";
      var output = document.querySelector('[data-range-output="' + rangeKey + '"]');
      if (output) output.textContent = input.value + unit;
      return;
    }
    if (input.matches("[data-whatsapp-number]")) {
      var number = input.value.replace(/\D/g, "");
      var link = document.querySelector("[data-whatsapp-preview]");
      if (link) link.href = number ? "https://wa.me/" + number : "#";
    }
  });
})();
