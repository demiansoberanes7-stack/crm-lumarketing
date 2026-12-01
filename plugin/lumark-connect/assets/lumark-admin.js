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
})();
