/**
 * De qué campaña llegó la visita (CRM). Se instala en el sitio del negocio:
 *
 *   <script src="https://lumarketing.digital/widget/origen.js" async></script>
 *
 * Al enviar el formulario, el sitio agrega `tracking: window.ArveoOrigen.datos()`.
 *
 * Sin permiso de cookies recuerda la campaña solo mientras la pestaña sigue
 * abierta. Con permiso (`ArveoOrigen.permitir()`, o `data-permiso="si"` en la
 * etiqueta si el sitio ya lo pidió) la conserva 90 días en ese navegador.
 * `ArveoOrigen.negar()` borra lo guardado. No manda nada por su cuenta.
 */
(function () {
  "use strict";
  if (window.ArveoOrigen) return;

  var KEY = "arveo_origen";
  var PERMISO = "arveo_origen_permiso";
  var DIAS = 90;
  var UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];
  var CLIC = ["gclid", "gbraid", "wbraid", "fbclid", "ttclid", "msclkid"];
  var script = document.currentScript;
  var memoria = null;

  // En navegación privada o dentro de un marco el almacenamiento puede no existir.
  function guardar(tipo, clave, valor) { try { window[tipo].setItem(clave, valor); } catch (error) { /* sigue en memoria */ } }
  function leer(tipo, clave) { try { return window[tipo].getItem(clave); } catch (error) { return null; } }
  function borrar(tipo, clave) { try { window[tipo].removeItem(clave); } catch (error) { /* nada que borrar */ } }

  function deLaDireccion() {
    var params = new URLSearchParams(window.location.search);
    var datos = {};
    UTM.forEach(function (clave) {
      var valor = (params.get(clave) || "").trim();
      if (valor) datos[clave] = valor.slice(0, 255);
    });
    CLIC.some(function (clave) {
      var valor = (params.get(clave) || "").trim();
      if (!valor) return false;
      datos.click_id = valor.slice(0, 255);
      datos.click_id_type = clave;
      return true;
    });
    if (!Object.keys(datos).length) return null;
    datos.path = window.location.pathname.slice(0, 512);
    return datos;
  }

  function permitido() { return leer("localStorage", PERMISO) === "si"; }

  function recordado() {
    try {
      var pestana = JSON.parse(leer("sessionStorage", KEY) || "null");
      if (pestana) return pestana;
      if (!permitido()) return null;
      var largo = JSON.parse(leer("localStorage", KEY) || "null");
      if (largo && largo.vence > Date.now()) return largo.datos;
      borrar("localStorage", KEY);
    } catch (error) { /* guardado dañado: como si no hubiera */ }
    return null;
  }

  function conservar(datos) {
    if (datos && permitido()) guardar("localStorage", KEY, JSON.stringify({ datos: datos, vence: Date.now() + DIAS * 86400000 }));
  }

  // Una campaña nueva reemplaza a la anterior; navegar sin campaña no la borra.
  var nueva = deLaDireccion();
  if (nueva) {
    memoria = nueva;
    guardar("sessionStorage", KEY, JSON.stringify(nueva));
    conservar(nueva);
  }

  window.ArveoOrigen = {
    datos: function () { return memoria || recordado(); },
    permitir: function () { guardar("localStorage", PERMISO, "si"); conservar(memoria || recordado()); },
    negar: function () { borrar("localStorage", PERMISO); borrar("localStorage", KEY); }
  };
  if (script && script.getAttribute("data-permiso") === "si") window.ArveoOrigen.permitir();
})();
