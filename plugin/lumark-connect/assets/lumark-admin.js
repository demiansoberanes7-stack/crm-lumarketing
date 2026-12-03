(function () {
  "use strict";

  function setAction(value) {
    var input = document.querySelector('input[name="lc_action"]');
    if (input) input.value = value;
  }

  function submit() {
    var form = document.querySelector(".lumark-form");
    if (form) form.submit();
  }

  function setPreviewSetting(key, value) {
    var preview = document.querySelector("#lumark-preview .lumark-inventory");
    if (key === "button_text") {
      var button = document.querySelector("#lumark-preview .lumark-card__link");
      if (button) button.textContent = value;
      return;
    }
    if (!preview) return;
    var variables = {
      primary_color: "--lm-primary",
      secondary_color: "--lm-secondary",
      price_color: "--lm-price",
      title_color: "--lm-title-color",
      text_color: "--lm-text",
      font_family: "--lm-font",
      title_font_family: "--lm-title-font",
      font_size: "--lm-size",
      image_ratio: "--lm-ratio",
      border_radius: "--lm-radius",
      spacing: "--lm-gap",
      box_shadow: "--lm-shadow",
    };
    if (variables[key]) preview.style.setProperty(variables[key], value);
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
    var device = event.target.closest("[data-device]");
    if (device) {
      var preview = document.getElementById("lumark-preview");
      if (preview) {
        preview.classList.remove("is-tablet", "is-mobile");
        preview.classList.add("is-" + device.getAttribute("data-device"));
      }
      return;
    }

    var button = event.target.closest(".lumark-action");
    if (!button) return;
    var action = button.getAttribute("data-action");
    if (action === "build_shortcode") { shortcode(); return; }
    if (action === "copy_shortcode") {
      var code = document.getElementById("lumark-shortcode-output");
      if (code && navigator.clipboard) navigator.clipboard.writeText(code.textContent);
      return;
    }
    var confirmations = {
      disconnect: "¿Desconectar la integración? El inventario local se conservará.",
      sync: "¿Sincronizar el inventario ahora?",
      register_webhook: "¿Registrar y verificar el webhook?",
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
      setPreviewSetting(key, input.value);
      return;
    }
    if (input.matches("[data-color-text]")) {
      var colorKey = input.getAttribute("data-color-text");
      if (!/^#[0-9a-fA-F]{6}$/.test(input.value)) return;
      var picker = document.querySelector('[data-design-color="' + colorKey + '"]');
      if (picker) picker.value = input.value;
      setPreviewSetting(colorKey, input.value);
      return;
    }
    var rangeKey = input.getAttribute("data-design-range");
    if (rangeKey) {
      var unit = input.getAttribute("data-unit") || "";
      var output = document.querySelector('[data-range-output="' + rangeKey + '"]');
      if (output) output.textContent = input.value + unit;
      setPreviewSetting(rangeKey, input.value + unit);
      return;
    }
    var settingKey = input.getAttribute("data-design-setting");
    if (settingKey) setPreviewSetting(settingKey, input.value);

    if (input.matches("[data-whatsapp-number]")) {
      var number = input.value.replace(/\D/g, "");
      var link = document.querySelector("[data-whatsapp-preview]");
      if (link) link.href = number ? "https://wa.me/" + number : "#";
    }
  });
})();
