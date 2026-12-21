const grid = document.querySelector('#property-grid');
const detail = document.querySelector('#property-detail');
const status = document.querySelector('#properties-status');
const form = document.querySelector('#property-filters');
const prevButton = document.querySelector('#property-prev');
const nextButton = document.querySelector('#property-next');
const dots = document.querySelector('#property-dots');
const catalogUrl = new URLSearchParams(window.location.search).get('catalog');
let allProperties = [];
let visibleProperties = [];
let carouselIndex = 0;
let contactUrl = '';

const escapeHtml = value => String(value ?? '').replace(/[&<>\"]/g, character => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[character]));
const money = property => property.priceCents == null ? 'Precio disponible bajo consulta' : new Intl.NumberFormat('es-MX', { style: 'currency', currency: property.currency || 'MXN', maximumFractionDigits: 0 }).format(property.priceCents / 100);
const characteristic = (property, names) => {
  const normalize = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const match = Object.entries(property.characteristics || {}).find(([key]) => names.some(name => normalize(name) === normalize(key)));
  return match?.[1] ?? '';
};
const imageFor = property => property.imageUrl || 'assets/hero.png';

function mapProperty(item) {
  return {
    ...item,
    titulo: item.name,
    tipo: characteristic(item, ['subtipo', 'tipo de propiedad']) || item.type || 'Propiedad',
    operacion: item.operation || '',
    estatus: item.status || 'Disponible',
    ubicacion: item.zone || characteristic(item, ['ubicación', 'ubicacion', 'ciudad']),
    direccion: characteristic(item, ['calle', 'dirección', 'direccion']),
    recamaras: characteristic(item, ['recámaras', 'recamaras', 'recs']),
    banos: characteristic(item, ['baños', 'banos']),
    estacionamientos: characteristic(item, ['autos', 'estacionamiento']),
    construccion_m2: item.surfaceM2 ?? characteristic(item, ['construcción', 'construccion', 'superficie', 'm2']),
    descripcion: item.description || item.shortDescription || '',
    propietario: item.owner || characteristic(item, ['propietario', 'dueño', 'dueno', 'owner']),
  };
}

function visibleSlides() { return window.innerWidth <= 600 ? 1 : window.innerWidth <= 900 ? 2 : 3; }
function updateCarousel() {
  if (!grid) return;
  const cards = [...grid.querySelectorAll('.property-card')];
  const maxIndex = Math.max(0, cards.length - visibleSlides());
  carouselIndex = Math.min(Math.max(0, carouselIndex), maxIndex);
  const offset = cards[0] ? (cards[0].getBoundingClientRect().width + 18) * carouselIndex : 0;
  grid.style.transform = `translate3d(${-offset}px,0,0)`;
  if (prevButton) prevButton.disabled = carouselIndex === 0;
  if (nextButton) nextButton.disabled = carouselIndex >= maxIndex;
  dots?.querySelectorAll('.property-dot').forEach((dot, index) => dot.classList.toggle('is-active', index === carouselIndex));
}

function renderCards(properties) {
  carouselIndex = 0;
  if (!grid || !dots) return;
  visibleProperties = properties;
  if (!properties.length) {
    grid.innerHTML = '<p class="empty">No encontramos propiedades activas con esos filtros.</p>';
    dots.innerHTML = '';
    updateCarousel();
    return;
  }
  grid.innerHTML = properties.map(property => `<article class="property-card">
    <img src="${escapeHtml(imageFor(property))}" alt="${escapeHtml(property.titulo)}" loading="lazy">
    <div class="property-card-content">
      <p class="eyebrow">${escapeHtml(property.estatus || property.operacion || 'Disponible')}</p>
      <h2>${escapeHtml(property.titulo)}</h2>
      <p>${escapeHtml(property.ubicacion)}</p>
      ${property.propietario ? `<p class="property-owner">Propiedad de ${escapeHtml(property.propietario)}</p>` : ''}
      <div class="property-meta"><span>${escapeHtml(property.recamaras || '—')} recámaras</span><span>${escapeHtml(property.banos || '—')} baños</span><span>${escapeHtml(property.construccion_m2 || '—')} m²</span></div>
      <strong class="property-price">${escapeHtml(money(property))}</strong>
      <button data-property-id="${escapeHtml(property.id)}" type="button" class="detail-button">Ver detalle</button>
    </div>
  </article>`).join('');
  grid.querySelectorAll('[data-property-id]').forEach(button => button.addEventListener('click', () => showDetail(button.dataset.propertyId)));
  dots.innerHTML = properties.map((_, index) => `<button class="property-dot${index === 0 ? ' is-active' : ''}" type="button" aria-label="Ir a propiedades ${index + 1}" data-slide="${index}"></button>`).join('');
  dots.querySelectorAll('[data-slide]').forEach(dot => dot.addEventListener('click', () => { carouselIndex = Number(dot.dataset.slide); updateCarousel(); }));
  updateCarousel();
}

function fillFilters(properties) {
  if (!form) return;
  for (const [name, values] of [['tipo', [...new Set(properties.map(item => item.tipo).filter(Boolean))]], ['operacion', [...new Set(properties.map(item => item.operacion).filter(Boolean))]]]) {
    const select = form.elements[name];
    values.forEach(value => select.insertAdjacentHTML('beforeend', `<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`));
  }
}

function loadProperties(filters = {}) {
  const q = String(filters.q || '').trim().toLowerCase();
  const tipo = filters.tipo || '';
  const operacion = filters.operacion || '';
  const filtered = allProperties.filter(item => {
    const matchesQ = !q || `${item.titulo} ${item.ubicacion} ${item.code}`.toLowerCase().includes(q);
    return matchesQ && (!tipo || item.tipo === tipo) && (!operacion || item.operacion === operacion);
  });
  renderCards(filtered);
  if (status) status.textContent = `${filtered.length} propiedad${filtered.length === 1 ? '' : 'es'} disponible${filtered.length === 1 ? '' : 's'}.`;
}

function showDetail(id) {
  const property = visibleProperties.find(item => item.id === id);
  if (!property || !detail) return;
  const features = [
    ['Recámaras', property.recamaras], ['Baños', property.banos],
    ['Estacionamientos', property.estacionamientos], ['Construcción', property.construccion_m2 ? `${property.construccion_m2} m²` : ''],
  ].filter(([, value]) => value);
  detail.hidden = false;
  detail.innerHTML = `<button class="detail-back" type="button">Volver al listado</button><div class="detail-layout"><img src="${escapeHtml(imageFor(property))}" alt="${escapeHtml(property.titulo)}"><div class="detail-copy"><p class="eyebrow">${escapeHtml(property.estatus || 'Disponible')}</p><h2>${escapeHtml(property.titulo)}</h2><p class="detail-price">${escapeHtml(money(property))}</p><p>${escapeHtml([property.ubicacion, property.direccion].filter(Boolean).join(' · '))}</p>${property.propietario ? `<p class="property-owner">Propiedad de ${escapeHtml(property.propietario)}</p>` : ''}<p class="detail-description">${escapeHtml(property.descripcion || 'Solicita más información sobre esta propiedad.')}</p><div class="property-meta">${features.map(([label, value]) => `<span>${escapeHtml(label)}: ${escapeHtml(value)}</span>`).join('')}</div>${contactUrl ? `<a class="detail-contact" href="${escapeHtml(contactUrl)}" target="_blank" rel="noreferrer">Solicitar información ↗</a>` : ''}</div></div>`;
  detail.querySelector('.detail-back').addEventListener('click', () => { detail.hidden = true; window.scrollTo({ top: 0, behavior: 'smooth' }); });
  detail.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

if (form) form.addEventListener('submit', event => {
  event.preventDefault();
  const data = new FormData(form);
  loadProperties({ q: data.get('q'), tipo: data.get('tipo'), operacion: data.get('operacion') });
});
prevButton?.addEventListener('click', () => { carouselIndex -= 1; updateCarousel(); });
nextButton?.addEventListener('click', () => { carouselIndex += 1; updateCarousel(); });
window.addEventListener('resize', updateCarousel);

async function boot() {
  if (!catalogUrl) {
    if (status) status.textContent = 'Este enlace no contiene un catálogo publicado.';
    renderCards([]);
    return;
  }
  try {
    const response = await fetch(catalogUrl, { cache: 'no-store' });
    const data = response.ok ? await response.json() : null;
    if (!Array.isArray(data?.properties)) throw new Error('No se pudo leer el inventario.');
    allProperties = data.properties.map(mapProperty);
    const digits = String(data.whatsapp?.number || '').replace(/\D/g, '');
    contactUrl = digits.length >= 10 ? `https://wa.me/${digits}?text=${encodeURIComponent('Hola, me interesa conocer las propiedades disponibles.')}` : data.advisor?.email ? `mailto:${data.advisor.email}` : data.advisor?.phone ? `tel:${String(data.advisor.phone).replace(/[^\d+]/g, '')}` : '';
    const businessName = document.querySelector('[data-business-name]');
    if (businessName) businessName.textContent = data.advisor?.displayName || data.advisor?.name || 'Catálogo inmobiliario';
    fillFilters(allProperties);
    loadProperties();
    const requested = decodeURIComponent(window.location.hash.slice(1));
    if (requested) showDetail(requested);
  } catch {
    if (status) status.textContent = 'No se pudo cargar el inventario de la instancia. Recarga la página para intentarlo de nuevo.';
    renderCards([]);
  }
}

void boot();
