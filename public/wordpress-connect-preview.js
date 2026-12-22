(() => {
  const data = [
    { name: "Sofía Contreras", initials: "SC", tone: "pink", interest: "Casa · Valle de Guadalupe", source: "Formulario web", advisor: "María Ramírez", owner: "maria", stage: "Nuevo", date: "Hoy · 10:42" },
    { name: "Andrés Salgado", initials: "AS", tone: "blue", interest: "Departamento · Zona Río", source: "Formulario web", advisor: "María Ramírez", owner: "maria", stage: "Contactado", date: "Hoy · 09:18" },
    { name: "Daniela López", initials: "DL", tone: "green", interest: "Terreno · El Sauzal", source: "Formulario web", advisor: "Ana Torres", stage: "Visita", date: "Ayer · 16:31" },
    { name: "Pablo Rivera", initials: "PR", tone: "amber", interest: "Casa · Playas de Tijuana", source: "Formulario web", advisor: "María Ramírez", owner: "maria", stage: "Nuevo", date: "Ayer · 13:07" },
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
  let currentRole = "admin";
  let currentUser = { name: "Axel Soberanes", initials: "AS", owner: "admin" };

  const visibleToUser = (item) => currentRole === "admin" || item.owner === currentUser.owner;
  const visibleRows = () => data.filter(visibleToUser);

  function renderRows(filter = "") {
    const query = filter.trim().toLocaleLowerCase("es-MX");
    const scoped = visibleRows();
    const matching = scoped.filter((lead) => `${lead.name} ${lead.interest} ${lead.advisor}`.toLocaleLowerCase("es-MX").includes(query));
    if (recent) recent.innerHTML = scoped.slice(0, 4).map((lead) => row(lead)).join("");
    if (table) table.innerHTML = matching.map((lead) => row(lead, true)).join("");
    const count = document.getElementById("shown-count");
    if (count) count.textContent = String(matching.length);
    const total = document.getElementById("lead-total");
    if (total) total.textContent = String(scoped.filter((lead) => lead.stage === "Nuevo").length);
    const totalLabel = document.getElementById("total-leads-label");
    if (totalLabel) totalLabel.textContent = String(scoped.length);
    const navCount = document.getElementById("nav-lead-count");
    if (navCount) navCount.textContent = String(scoped.length);
  }

  function applyUserScope() {
    const isAdmin = currentRole === "admin";
    document.body.classList.toggle("advisor-mode", !isAdmin);
    document.querySelectorAll("[data-assignee]").forEach((item) => {
      item.classList.toggle("hidden", !isAdmin && item.dataset.assignee !== currentUser.owner);
    });
    const appointments = [...document.querySelectorAll(".appointment-row")].filter((item) => !item.classList.contains("hidden"));
    const activities = [...document.querySelectorAll(".activity-row")].filter((item) => !item.classList.contains("hidden"));
    const appointmentCount = document.getElementById("appointments-count");
    if (appointmentCount) appointmentCount.textContent = String(appointments.length);
    const activityCount = document.getElementById("metric-responses");
    if (activityCount) activityCount.textContent = "0";

    const greeting = document.getElementById("summary-greeting");
    if (greeting) greeting.textContent = `Buenas noches, ${currentUser.name}`;
    const scope = document.getElementById("scope-label");
    if (scope) scope.textContent = isAdmin ? "Administrador · Todos los datos" : "Asesora · Mis datos";
    const subtitle = document.getElementById("summary-subheading");
    if (subtitle) subtitle.textContent = isAdmin
      ? "0 respuestas del agente y 0 del equipo en las últimas 24 h."
      : `${activities.length} actividades asignadas a ti en el período seleccionado.`;
    const taskLabel = document.getElementById("task-scope-label");
    if (taskLabel) taskLabel.textContent = isAdmin ? "1 tarea pendiente" : "Sin tareas vencidas";
    const sidebarName = document.getElementById("sidebar-user-name");
    if (sidebarName) sidebarName.textContent = currentUser.name;
    const sidebarAvatar = document.getElementById("sidebar-avatar");
    if (sidebarAvatar) sidebarAvatar.textContent = currentUser.initials;
    const sidebarRole = document.getElementById("sidebar-user-role");
    if (sidebarRole) sidebarRole.textContent = isAdmin ? "Administrador del CRM" : "Asesora del CRM";
    const taskEmpty = document.getElementById("advisor-task-empty");
    if (taskEmpty) taskEmpty.classList.toggle("hidden", isAdmin);
    const task = document.querySelector(".tasks-panel [data-assignee]");
    if (task) task.classList.toggle("hidden", !isAdmin);
    document.querySelectorAll("[data-advisor-task-empty]").forEach((emptyState) => {
      const visibleTasks = [...(emptyState.parentElement?.querySelectorAll(".list-row") ?? [])].filter((item) => !item.classList.contains("hidden"));
      emptyState.classList.toggle("hidden", isAdmin || visibleTasks.length > 0);
    });
    const prospectsSubtitle = document.getElementById("prospects-subheading");
    if (prospectsSubtitle) prospectsSubtitle.textContent = isAdmin
      ? "Consulta y administra los prospectos autorizados de toda la organización."
      : "Consulta únicamente los prospectos asignados a tu cuenta del CRM.";
    const periodConversations = document.getElementById("conversation-scope");
    if (periodConversations) periodConversations.textContent = `${isAdmin ? 0 : activities.length} actividades visibles`;
    renderRows(search?.value ?? "");
  }

  function showToast(message) {
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("show");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("show"), 3000);
  }

  function showView(key) {
    if (key === "finanzas" && currentRole !== "admin") {
      showToast("Tu cuenta de asesor no tiene permiso para consultar Finanzas.");
      return;
    }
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
    const intro = document.getElementById("modal-intro");
    if (intro) intro.textContent = `El registro se asignará a ${currentUser.name} y entrará en la primera etapa de Prospectos.`;
    modal?.classList.remove("hidden");
    modal?.querySelector("input")?.focus();
  }

  function closeModal() {
    modal?.classList.add("hidden");
  }

  renderRows();
  applyUserScope();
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
  function applyDemoSession(role, message) {
    const isAdmin = role === "admin";
    currentRole = isAdmin ? "admin" : "advisor";
    currentUser = isAdmin
      ? { name: "Axel Soberanes", initials: "AS", owner: "admin" }
      : { name: "María Ramírez", initials: "MR", owner: "maria" };
    applyUserScope();
    const feedback = document.getElementById("login-feedback");
    if (feedback) feedback.textContent = message;
    showView("inicio");
  }

  document.getElementById("crm-login-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const token = String(document.getElementById("crm-session-token")?.value ?? "").trim();
    const feedback = document.getElementById("login-feedback");
    let payload;
    try {
      if (!token.startsWith("lmkp1.")) throw new Error("prefix");
      const encoded = token.slice(6).replaceAll("-", "+").replaceAll("_", "/");
      payload = JSON.parse(window.atob(encoded + "=".repeat((4 - encoded.length % 4) % 4)));
      if (payload.v !== 1 || typeof payload.u !== "string" || !String(payload.k ?? "").startsWith("lmk_u_")) throw new Error("payload");
    } catch {
      if (feedback) feedback.textContent = "La clave debe tener el formato lmkp1.… generado desde Ajustes → Conexiones → WordPress Panel CRM.";
      return;
    }
    const isAdmin = String(payload.k).toLowerCase().includes("admin");
    applyDemoSession(isAdmin ? "admin" : "advisor", `Sesión de demostración aplicada como ${isAdmin ? "administrador" : "asesora"}. El token no se envía ni se guarda.`);
    form.reset();
  });
  document.querySelectorAll("[data-demo-role]").forEach((button) => button.addEventListener("click", () => {
    const isAdmin = button.dataset.demoRole === "admin";
    applyDemoSession(isAdmin ? "admin" : "advisor", `Vista de demostración como ${isAdmin ? "administrador" : "asesora"}: el CRM decidiría el alcance al validar el token.`);
  }));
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
      advisor: currentUser.name,
      owner: currentUser.owner,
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
    const csv = ["Nombre,Telefono,Interes,Origen,Asesor,Etapa", ...visibleRows().map((lead) => [lead.name, lead.phone || "+52 664 123 4567", lead.interest, lead.source, lead.advisor, lead.stage].map((value) => `"${String(value).replaceAll('"', '""')}"`).join(","))].join("\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    link.download = "prospectos-demo.csv";
    link.click();
    URL.revokeObjectURL(link.href);
    showToast("Se descargó el CSV de ejemplo.");
  });
})();
