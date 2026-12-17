(function () {
  "use strict";

  var designPalettes = {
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

  function updatePreview() {
    var root = document.querySelector("[data-lumark-preview-root]");
    if (!root) return;
    function value(name, fallback) {
      var control = document.querySelector('[name="' + name + '"]');
      return control ? control.value : fallback;
    }
    var theme = value("style_mode", "custom") === "theme";
    document.querySelectorAll("[data-custom-style-settings]").forEach(function (panel) {
      panel.hidden = theme;
    });
    var colors = {
      primary_color: "--lm-primary", secondary_color: "--lm-secondary", price_color: "--lm-price",
      title_color: "--lm-title-color", text_color: "--lm-text", button_text_color: "--lm-button-text",
      card_border_color: "--lm-border-color"
    };
    Object.keys(colors).forEach(function (name) {
      var fallback = theme ? "inherit" : "";
      var control = document.querySelector('[name="' + name + '"]');
      if (control) root.style.setProperty(colors[name], theme && name === "primary_color" ? "currentColor" : (theme && name !== "card_border_color" ? fallback : control.value));
    });
    root.style.setProperty("--lm-card-bg", theme ? "transparent" : "#ffffff");
    root.style.setProperty("--lm-card-text", theme ? "inherit" : "#17202b");
    root.style.setProperty("--lm-font", theme ? "inherit" : value("font_family", "inherit"));
    root.style.setProperty("--lm-title-font", theme ? "inherit" : value("title_font_family", "inherit"));
    root.style.setProperty("--lm-size", value("font_size", "15") + "px");
    root.style.setProperty("--lm-gap", value("spacing", "16") + "px");
    root.style.setProperty("--lm-radius", value("border_radius", "8") + "px");
    root.style.setProperty("--lm-shadow", value("box_shadow", "none"));
    root.style.setProperty("--lm-ratio", value("image_ratio", "4 / 3"));
    root.style.setProperty("--lm-border-width", value("card_border_width", "1") + "px");
    root.style.setProperty("--lm-border-style", value("card_border_style", "solid"));
    root.style.setProperty("--lm-card-padding", value("card_padding", "20") + "px");
    root.style.setProperty("--lm-content-width", value("content_width", "1240") + "px");
    root.style.setProperty("--lm-cols-tablet", value("tablet_columns", "2"));
    root.style.setProperty("--lm-cols-mobile", value("mobile_columns", "1"));
    var inventory = root.querySelector(".lumark-inventory");
    if (inventory) {
      inventory.className = inventory.className.replace(/\blumark-cols-\d\b/g, "").trim() + " lumark-cols-" + value("columns", "3");
    }
  }

  document.addEventListener("click", function (event) {
    var device = event.target.closest("[data-preview-device-button]");
    if (device) {
      var frame = document.querySelector("[data-preview-frame]");
      if (frame) frame.setAttribute("data-preview-device", device.getAttribute("data-preview-device-button"));
      document.querySelectorAll("[data-preview-device-button]").forEach(function (button) {
        button.setAttribute("aria-pressed", button === device ? "true" : "false");
      });
      return;
    }
    var palette = event.target.closest("[data-design-palette]");
    if (palette) { applyPalette(palette.getAttribute("data-design-palette")); updatePreview(); return; }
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
    updatePreview();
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
      updatePreview();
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
  document.addEventListener("change", updatePreview);
  document.addEventListener("DOMContentLoaded", updatePreview);
})();
