(() => {
  const data = [
    { name: "Sofía Contreras", initials: "SC", tone: "pink", interest: "Casa · Valle de Guadalupe", source: "Formulario web", advisor: "María Ramírez", stage: "Nuevo", date: "Hoy · 10:42" },
    { name: "Andrés Salgado", initials: "AS", tone: "blue", interest: "Departamento · Zona Río", source: "Formulario web", advisor: "María Ramírez", stage: "Contactado", date: "Hoy · 09:18" },
    { name: "Daniela López", initials: "DL", tone: "green", interest: "Terreno · El Sauzal", source: "Formulario web", advisor: "Ana Torres", stage: "Visita", date: "Ayer · 16:31" },
    { name: "Pablo Rivera", initials: "PR", tone: "amber", interest: "Casa · Playas de Tijuana", source: "Formulario web", advisor: "María Ramírez", stage: "Nuevo", date: "Ayer · 13:07" },
    { name: "Lucía Mendoza", initials: "LM", tone: "violet", interest: "Departamento · Cacho", source: "Redes sociales", advisor: "Ana Torres", stage: "Negociación", date: "Ayer · 11:49" },
    { name: "Diego Hernández", initials: "DH", tone: "teal", interest: "Casa · Chapultepec", source: "Referencia directa", advisor: "Carlos Medina", stage: "Contactado", date: "20 dic · 17:20" },
  ];

  const labels = {
    inicio: "Resumen",
    prospectos: "Prospectos",
    inventario: "Inventario",
    tareas: "Proyectos y tareas",
    comercial: "Ofertas y contratos",
    finanzas: "Finanzas",
    formularios: "Formularios",
    conexiones: "Conexión CRM",
  };

  const safe = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  const stageClass = (stage) => stage === "Nuevo" ? "blue-pill" : stage === "Visita" || stage === "Negociación" ? "attention" : "available";
  const row = (lead, includeCheckbox = false) => `<tr>${includeCheckbox ? '<td><input type="checkbox" aria-label="Seleccionar prospecto"></td>' : ""}<td><div class="person-cell"><span class="avatar ${safe(lead.tone)}">${safe(lead.initials)}</span><span class="person-info"><strong>${safe(lead.name)}</strong><small>Prospecto</small></span></div></td><td class="muted-cell">${safe(lead.phone || "+52 664 123 4567")}<br>${safe(lead.email || "")}</td><td class="interest-cell">${safe(lead.interest)}</td><td>${safe(lead.source)}</td><td>${safe(lead.advisor)}</td><td><span class="status-pill ${stageClass(lead.stage)}">${safe(lead.stage)}</span></td>${includeCheckbox ? '<td><button class="row-more" type="button" aria-label="Acciones">···</button></td>' : `<td>${safe(lead.date)}</td>`}</tr>`;

  const recent = document.getElementById("recent-leads");
  const table = document.getElementById("leads-table");
  const modal = document.getElementById("lead-modal");
  const toast = document.getElementById("toast");
  const sidebar = document.getElementById("sidebar");
  const search = document.getElementById("lead-search");
  let toastTimer;

  function renderRows(filter = "") {
    const query = filter.trim().toLocaleLowerCase("es-MX");
    const matching = data.filter((lead) => `${lead.name} ${lead.interest} ${lead.advisor}`.toLocaleLowerCase("es-MX").includes(query));
    if (recent) recent.innerHTML = data.slice(0, 4).map((lead) => row(lead)).join("");
    if (table) table.innerHTML = matching.map((lead) => row(lead, true)).join("");
    const count = document.getElementById("shown-count");
    if (count) count.textContent = String(matching.length);
  }

  function showToast(message) {
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("show");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("show"), 3000);
  }

  function showView(key) {
    const target = document.getElementById(`view-${key}`);
    if (!target) return;
    document.querySelectorAll(".view").forEach((view) => view.classList.toggle("hidden", view !== target));
    document.querySelectorAll(".nav-item[data-view]").forEach((item) => {
      const active = item.dataset.view === key;
      item.classList.toggle("active", active);
      if (active) item.setAttribute("aria-current", "page");
      else item.removeAttribute("aria-current");
    });
    const crumb = document.getElementById("breadcrumb-title");
    if (crumb) crumb.textContent = labels[key] ?? "Panel";
    document.title = `${labels[key] ?? "Panel"} · WordPress Connect`;
    sidebar?.classList.remove("open");
    if (key === "prospectos") renderRows(search?.value ?? "");
  }

  function openModal() {
    modal?.classList.remove("hidden");
    modal?.querySelector("input")?.focus();
  }

  function closeModal() {
    modal?.classList.add("hidden");
  }

  renderRows();
  document.querySelectorAll(".nav-item[data-view]").forEach((item) => item.addEventListener("click", () => showView(item.dataset.view)));
  document.querySelectorAll("[data-go]").forEach((button) => button.addEventListener("click", () => showView(button.dataset.go)));
  document.querySelectorAll("[data-open-lead]").forEach((button) => button.addEventListener("click", openModal));
  document.querySelectorAll("[data-toast]").forEach((button) => button.addEventListener("click", () => showToast(button.dataset.toast)));
  document.getElementById("mobile-menu")?.addEventListener("click", () => sidebar?.classList.toggle("open"));
  document.getElementById("close-modal")?.addEventListener("click", closeModal);
  document.getElementById("cancel-modal")?.addEventListener("click", closeModal);
  modal?.addEventListener("click", (event) => { if (event.target === modal) closeModal(); });
  document.addEventListener("keydown", (event) => { if (event.key === "Escape") closeModal(); });
  search?.addEventListener("input", () => renderRows(search.value));
  document.getElementById("copy-shortcode")?.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(document.getElementById("shortcode")?.textContent ?? ""); showToast("Shortcode copiado."); }
    catch { showToast("Selecciona el shortcode y cópialo manualmente."); }
  });
  document.getElementById("public-lead-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    showToast("Vista previa: el formulario real enviará los datos al CRM.");
  });
  document.getElementById("new-lead-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const name = String(values.get("name") ?? "").trim();
    const phone = String(values.get("phone") ?? "").trim();
    if (!name || !phone) return;
    const initials = name.split(/\s+/).slice(0, 2).map((part) => part[0]?.toLocaleUpperCase("es-MX") ?? "").join("");
    data.unshift({
      name,
      initials,
      tone: "blue",
      phone,
      email: String(values.get("email") ?? ""),
      interest: String(values.get("interest") ?? "Sin propiedad seleccionada"),
      source: "Formulario web",
      advisor: "María Ramírez",
      stage: "Nuevo",
      date: "Ahora",
    });
    const total = document.getElementById("lead-total");
    if (total) total.textContent = String(Number(total.textContent ?? "128") + 1);
    renderRows(search?.value ?? "");
    form.reset();
    closeModal();
    showToast("Prospecto de ejemplo agregado al panel de vista previa.");
  });
  document.getElementById("download-leads")?.addEventListener("click", () => {
    const csv = ["Nombre,Telefono,Interes,Origen,Asesor,Etapa", ...data.map((lead) => [lead.name, lead.phone || "+52 664 123 4567", lead.interest, lead.source, lead.advisor, lead.stage].map((value) => `"${String(value).replaceAll('"', '""')}"`).join(","))].join("\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    link.download = "prospectos-demo.csv";
    link.click();
    URL.revokeObjectURL(link.href);
    showToast("Se descargó el CSV de ejemplo.");
  });
})();
