(function () {
  "use strict";

  function setAction(value) {
    var input = document.querySelector('input[name="lumark_action"]');
    if (input) input.value = value;
  }

  function submit() {
    var form = document.querySelector(".lumark-form");
    if (form) form.submit();
  }

  document.addEventListener("click", function (event) {
    var button = event.target.closest(".lumark-action");
    if (!button) return;
    var action = button.getAttribute("data-action");

    if (action === "build_shortcode") {
      var parts = ["[lumark_inventory"];
      document.querySelectorAll(".lumark-generator input").forEach(function (input) {
        var name = input.getAttribute("name");
        if (!name) return;
        var value = input.type === "checkbox" ? (input.checked ? "true" : "") : input.value;
        if (value) parts.push(name + '="' + value + '"');
      });
      parts.push("]");
      var output = document.getElementById("lumark-shortcode-output");
      if (output) output.textContent = parts.join(" ");
      return;
    }

    if (action === "copy_webhook") {
      var code = document.querySelector("code");
      if (code && navigator.clipboard) navigator.clipboard.writeText(code.textContent);
      return;
    }

    var messages = {
      disconnect: "¿Desconectar la integración? Se conservarán los datos ya sincronizados.",
      sync: "¿Sincronizar el inventario ahora?",
      test: "¿Probar la conexión con el CRM?",
    };
    if (messages[action] && !window.confirm(messages[action])) return;
    setAction(action);
    submit();
  });
})();
