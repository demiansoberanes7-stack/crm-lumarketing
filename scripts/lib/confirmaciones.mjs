/**
 * Responde «sí» a las confirmaciones propias del CRM, como hacía
 * `page.on("dialog", (d) => d.accept())` con las del navegador. Guarda cada
 * pregunta en `window.__confirmaciones` para que el guion compruebe que salió.
 */
export async function aceptarConfirmaciones(target) {
  await target.addInitScript(() => {
    window.__confirmaciones = [];
    const seen = new WeakSet();
    const answer = () => {
      const button = document.querySelector("[role=alertdialog] [data-confirm-accept]");
      if (!button || seen.has(button)) return;
      seen.add(button);
      window.__confirmaciones.push(button.closest("[role=alertdialog]").textContent);
      setTimeout(() => button.click(), 50);
    };
    new MutationObserver(answer).observe(document, { childList: true, subtree: true });
  });
}
