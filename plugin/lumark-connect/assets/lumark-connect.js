(function () {
  "use strict";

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

  document.addEventListener("click", function (event) {
    var target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    var control = target.closest("[data-lumark-step], [data-lumark-index]");
    if (!control) return;
    var carousel = control.closest("[data-lumark-carousel]");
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
})();
