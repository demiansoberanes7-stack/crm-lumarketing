(function () {
  "use strict";
  var touchStart = new WeakMap();
  var suppressTap = new WeakSet();
  var autoPlayTimers = new WeakMap();

  function setSlide(carousel, index) {
    var thumbs = Array.prototype.slice.call(carousel.querySelectorAll("[data-lumark-index]"));
    var main = carousel.querySelector("[data-lumark-main]");
    var counter = carousel.querySelector("[data-lumark-counter]");
    if (!thumbs.length || !main) return;

    var safeIndex = ((index % thumbs.length) + thumbs.length) % thumbs.length;
    var active = thumbs[safeIndex];
    main.src = active.getAttribute("data-lumark-src") || "";
    main.alt = active.getAttribute("data-lumark-alt") || "";
    thumbs.forEach(function (thumb, position) {
      thumb.setAttribute("aria-pressed", position === safeIndex ? "true" : "false");
    });
    if (counter) counter.textContent = (safeIndex + 1) + " / " + thumbs.length;
  }

  function startAutoPlay(carousel) {
    if (autoPlayTimers.has(carousel)) return;
    var thumbs = carousel.querySelectorAll("[data-lumark-index]");
    if (thumbs.length < 2) return;
    var timer = window.setInterval(function () {
      if (carousel.matches(":hover") || carousel.contains(document.activeElement)) return;
      var currentThumbs = Array.prototype.slice.call(carousel.querySelectorAll("[data-lumark-index]"));
      var current = currentThumbs.findIndex(function (thumb) {
        return thumb.getAttribute("aria-pressed") === "true";
      });
      setSlide(carousel, current + 1);
    }, 3000);
    autoPlayTimers.set(carousel, timer);
  }

  function startCarousels() {
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    Array.prototype.forEach.call(document.querySelectorAll("[data-lumark-carousel]"), startAutoPlay);
  }

  startCarousels();
  document.addEventListener("DOMContentLoaded", startCarousels);

  document.addEventListener("click", function (event) {
    var target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    var carousel = target.closest("[data-lumark-carousel]");
    if (carousel && suppressTap.has(carousel)) {
      suppressTap.delete(carousel);
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    var control = target.closest("[data-lumark-step], [data-lumark-index]");
    if (!control) return;
    carousel = control.closest("[data-lumark-carousel]");
    if (!carousel) return;

    var thumbs = Array.prototype.slice.call(carousel.querySelectorAll("[data-lumark-index]"));
    var current = thumbs.findIndex(function (thumb) {
      return thumb.getAttribute("aria-pressed") === "true";
    });
    if (control.hasAttribute("data-lumark-step")) {
      setSlide(carousel, current + Number(control.getAttribute("data-lumark-step") || 0));
    } else {
      setSlide(carousel, Number(control.getAttribute("data-lumark-index") || 0));
    }
  });

  document.addEventListener("keydown", function (event) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    var target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    var carousel = target.closest("[data-lumark-carousel]");
    if (!carousel) return;
    var control = carousel.querySelector(event.key === "ArrowLeft" ? '[data-lumark-step="-1"]' : '[data-lumark-step="1"]');
    if (control) {
      event.preventDefault();
      control.click();
    }
  });

  document.addEventListener("touchstart", function (event) {
    var target = event.target instanceof Element ? event.target : null;
    var carousel = target ? target.closest("[data-lumark-carousel]") : null;
    var touch = event.changedTouches && event.changedTouches[0];
    if (carousel && touch) touchStart.set(carousel, touch.clientX);
  }, { passive: true });

  document.addEventListener("touchend", function (event) {
    var target = event.target instanceof Element ? event.target : null;
    var carousel = target ? target.closest("[data-lumark-carousel]") : null;
    var touch = event.changedTouches && event.changedTouches[0];
    if (!carousel || !touch || !touchStart.has(carousel)) return;
    var delta = touch.clientX - touchStart.get(carousel);
    touchStart.delete(carousel);
    if (Math.abs(delta) < 45) return;
    var thumbs = Array.prototype.slice.call(carousel.querySelectorAll("[data-lumark-index]"));
    var current = thumbs.findIndex(function (thumb) {
      return thumb.getAttribute("aria-pressed") === "true";
    });
    setSlide(carousel, current + (delta < 0 ? 1 : -1));
    suppressTap.add(carousel);
  }, { passive: true });

  // Solo hay a dónde volver si la visita llegó desde otra página del mismo sitio.
  document.querySelectorAll("[data-lumark-back]").forEach(function (link) {
    if (!document.referrer || new URL(document.referrer).origin !== window.location.origin || document.referrer === window.location.href) return;
    link.href = document.referrer;
    link.hidden = false;
  });

  document.addEventListener("submit", function (event) {
    var form = event.target;
    if (!form.matches("[data-lumark-form]")) return;
    event.preventDefault();
    var button = form.querySelector("[type=submit]");
    var status = form.querySelector("[role=status]");
    if (button.disabled) return;
    button.disabled = true;
    button.setAttribute("aria-busy", "true");

    function show(message, whatsapp) {
      status.textContent = message;
      status.classList.toggle("is-error", whatsapp !== null);
      if (whatsapp) {
        var link = document.createElement("a");
        link.href = whatsapp;
        link.target = "_blank";
        link.rel = "noopener";
        link.textContent = "Escríbenos por WhatsApp";
        status.appendChild(link);
      }
      status.focus({ preventScroll: true });
      status.scrollIntoView({ block: "nearest" });
      button.disabled = false;
      button.removeAttribute("aria-busy");
    }

    var body = new FormData(form);
    var origin = window.ArveoOrigen && window.ArveoOrigen.datos();
    if (origin) body.append("origen", JSON.stringify(origin));
    fetch(form.getAttribute("action"), { method: "POST", body: body, credentials: "same-origin" })
      .then(function (response) { return response.json(); })
      .then(function (result) {
        var data = (result && result.data) || {};
        if (!result || !result.success) return show(data.message || "No pudimos enviar tu solicitud. Inténtalo de nuevo.", data.whatsapp || "");
        // Los datos se borran solo cuando el CRM confirmó que los tiene.
        form.reset();
        show(data.message, null);
      })
      .catch(function () { show("No hubo respuesta del sitio. Revisa tu conexión e inténtalo de nuevo.", ""); });
  });
})();
