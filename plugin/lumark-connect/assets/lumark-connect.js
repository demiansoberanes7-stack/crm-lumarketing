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
})();
