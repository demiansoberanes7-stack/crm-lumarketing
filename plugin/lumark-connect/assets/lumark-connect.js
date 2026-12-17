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

  function requestKey() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (char) {
      var random = Math.random() * 16 | 0;
      return (char === "x" ? random : (random & 3 | 8)).toString(16);
    });
  }

  function prepareLeadForms() {
    Array.prototype.forEach.call(document.querySelectorAll("[data-lumark-lead-form]"), function (form) {
      var started = form.querySelector("[data-lumark-form-started]");
      var key = form.querySelector("[data-lumark-idempotency]");
      if (started && started.value === "0") started.value = String(Math.floor(Date.now() / 1000));
      if (key && !key.value) key.value = requestKey();
    });
  }

  startCarousels();
  prepareLeadForms();
  document.addEventListener("DOMContentLoaded", function () {
    startCarousels();
    prepareLeadForms();
  });

  document.addEventListener("submit", function (event) {
    var form = event.target instanceof HTMLFormElement && event.target.matches("[data-lumark-lead-form]")
      ? event.target : null;
    if (!form) return;
    event.preventDefault();
    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }
    var data = new FormData(form);
    var phone = String(data.get("phone") || "").trim();
    var email = String(data.get("email") || "").trim();
    var status = form.querySelector("[data-lumark-form-status]");
    var submit = form.querySelector('button[type="submit"]');
    if (!phone && !email) {
      if (status) status.textContent = "Indica un teléfono o correo electrónico.";
      return;
    }
    var attribution = {};
    var params = new URLSearchParams(window.location.search);
    ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "fbclid"].forEach(function (name) {
      var value = params.get(name);
      if (value) attribution[name] = value.slice(0, 200);
    });
    attribution.landingPage = window.location.pathname.slice(0, 200);
    if (document.referrer) {
      try { attribution.referrer = new URL(document.referrer).origin; } catch { /* omitir URL malformada */ }
    }
    var payload = {
      connection_id: String(data.get("connection_id") || ""),
      property_id: String(data.get("property_id") || ""),
      name: String(data.get("name") || "").trim(),
      phone: phone,
      email: email,
      message: String(data.get("message") || "").trim(),
      privacy_consent: data.get("privacy_consent") === "1",
      website: String(data.get("website") || ""),
      form_started_at: Number(data.get("form_started_at") || 0),
      idempotency_key: String(data.get("idempotency_key") || ""),
      attribution: attribution
    };
    if (submit) submit.disabled = true;
    if (status) status.textContent = "Enviando solicitud…";
    fetch(form.getAttribute("data-endpoint"), {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify(payload)
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (body) {
        if (!response.ok || !body.ok) throw new Error(body.message || "No pudimos enviar tu solicitud. Inténtalo de nuevo.");
        return body;
      });
    }).then(function (body) {
      form.reset();
      prepareLeadForms();
      if (status) status.textContent = body.message || "Gracias. Recibimos tu solicitud.";
    }).catch(function (error) {
      if (status) status.textContent = error.message || "No pudimos enviar tu solicitud. Inténtalo de nuevo.";
    }).finally(function () {
      if (submit) submit.disabled = false;
    });
  });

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
})();
