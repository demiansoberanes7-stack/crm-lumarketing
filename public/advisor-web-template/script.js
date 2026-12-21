const slides = [...document.querySelectorAll('.hero-slide')];
window.addEventListener('load', () => window.scrollTo(0, 0));
const dots = document.querySelector('.hero-dots');
if (slides.length && dots) {
  let current = 0;
  slides.forEach((_, index) => { const dot = document.createElement('i'); if (!index) dot.classList.add('active'); dots.append(dot); });
  const setSlide = (index) => { current = (index + slides.length) % slides.length; slides.forEach((slide, i) => slide.classList.toggle('active', i === current)); [...dots.children].forEach((dot, i) => dot.classList.toggle('active', i === current)); };
  document.querySelector('.hero-next')?.addEventListener('click', () => setSlide(current + 1));
  document.querySelector('.hero-prev')?.addEventListener('click', () => setSlide(current - 1));
  setInterval(() => setSlide(current + 1), 5000);
}

const watsiTabs = [...document.querySelectorAll('.watsi-tab')];
if (watsiTabs.length) {
  const topLine = document.querySelector('.watsi-line-top');
  const bottomLine = document.querySelector('.watsi-line-bottom');
  const lead = document.querySelector('.watsi-lead');
  const cta = document.querySelector('.watsi-cta-dark');
  const modes = {
    comprar: {
      top: 'ELEVA TU',
      bottom: 'PATRIMONIO',
      lead: 'Invierte en preventa etapa 0 y maximiza tu plusvalía.',
      ctaText: 'Ver propiedades ↗',
      ctaHref: '#proyectos'
    },
    desarrollos: {
      top: 'SOLUCIONES',
      bottom: 'DIGITALES',
      lead: 'Proyectos residenciales con ubicación estratégica y alta demanda.',
      ctaText: 'Explorar catálogo ↗',
      ctaHref: 'propiedades.html'
    }
  };
  watsiTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      const mode = modes[tab.dataset.mode];
      if (!mode) return;
      watsiTabs.forEach(t => {
        const active = t === tab;
        t.classList.toggle('active', active);
        t.setAttribute('aria-selected', String(active));
      });
      if (topLine) topLine.textContent = mode.top;
      if (bottomLine) bottomLine.textContent = mode.bottom;
      if (lead) lead.textContent = mode.lead;
      if (cta) {
        cta.innerHTML = mode.ctaText.replace('↗', '<span>↗</span>');
        cta.setAttribute('href', mode.ctaHref);
      }
      const invSection = document.getElementById('inventario');
      const teamSection = document.getElementById('nosotros');
      const srvSection = document.getElementById('servicios');
      const heroImg = document.querySelector('.watsi-hero-img');
      const isDesarrollos = tab.dataset.mode === 'desarrollos';
      if (invSection) invSection.classList.toggle('is-hidden', isDesarrollos);
      if (teamSection) teamSection.classList.toggle('is-hidden', isDesarrollos);
      if (srvSection) srvSection.classList.toggle('is-hidden', !isDesarrollos);
      if (heroImg) heroImg.src = isDesarrollos ? 'assets/zorrito.jpg' : 'assets/hero-person.png';
      document.body.classList.toggle('theme-dark', isDesarrollos);
    });
  });
}

const arrowIcon = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="7" y1="17" x2="17" y2="7"/><polyline points="7 7 17 7 17 17"/></svg>';
const catalogUrl = new URLSearchParams(window.location.search).get('catalog');
const leadUrl = catalogUrl ? `${catalogUrl}/lead` : null;
const escapeTemplateHtml = value => String(value ?? '').replace(/[&<>\"]/g, character => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[character]));
const formatCatalogPrice = item => item.priceCents == null ? 'Consultar' : new Intl.NumberFormat('es-MX', { style: 'currency', currency: item.currency || 'MXN', maximumFractionDigits: 0 }).format(item.priceCents / 100);
const invGrid = document.getElementById('watsi-inventory-grid');
if (invGrid && catalogUrl) {
  fetch(catalogUrl)
    .then(async response => response.ok ? await response.json() : null)
    .then(snapshot => {
      if (!snapshot || !Array.isArray(snapshot.properties)) throw new Error('No se pudo leer el catálogo.');
      const advisorName = snapshot.advisor?.displayName || snapshot.advisor?.name || 'Asesor inmobiliario';
      const headline = String(snapshot.branding?.headline || 'Tu próxima propiedad');
      const headlineWords = headline.split(/\s+/).filter(Boolean);
      const midpoint = Math.max(1, Math.ceil(headlineWords.length / 2));
      const topLine = document.querySelector('.watsi-line-top');
      const bottomLine = document.querySelector('.watsi-line-bottom');
      if (topLine) topLine.textContent = headlineWords.slice(0, midpoint).join(' ');
      if (bottomLine) bottomLine.textContent = headlineWords.slice(midpoint).join(' ');
      const lead = document.querySelector('.watsi-lead');
      const description = document.querySelector('.watsi-desc');
      if (lead) lead.textContent = snapshot.branding?.subtitle || snapshot.branding?.description || `Explora el inventario de ${advisorName}.`;
      if (description) description.textContent = snapshot.branding?.description || 'Propiedades disponibles, actualizadas automáticamente desde el CRM.';
      const bio = document.querySelector('[data-advisor-bio]');
      if (bio) bio.textContent = snapshot.advisor?.bio || snapshot.branding?.description || `Asesoría personalizada con ${advisorName}.`;
      document.title = `${headline} | ${advisorName}`;

      const logo = document.querySelector('[data-business-logo]');
      if (logo && snapshot.branding?.logoUrl) logo.src = snapshot.branding.logoUrl;
      const footerLogo = document.querySelector('[data-footer-logo]');
      if (footerLogo && snapshot.branding?.logoUrl) footerLogo.src = snapshot.branding.logoUrl;
      const hero = document.querySelector('[data-business-hero]');
      if (hero) hero.src = snapshot.advisor?.photoUrl || 'assets/hero-person.png';
      const advisor = document.querySelector('[data-advisor-name]');
      if (advisor) advisor.textContent = advisorName;
      const advisorFooterName = document.querySelector('[data-advisor-name-footer]');
      if (advisorFooterName) advisorFooterName.textContent = advisorName;
      const year = document.querySelector('[data-current-year]');
      if (year) year.textContent = String(new Date().getFullYear());
      const count = document.querySelector('[data-property-count]');
      if (count) count.textContent = String(snapshot.properties.length);
      const countLabel = document.querySelector('[data-property-count-label]');
      if (countLabel) countLabel.textContent = `${snapshot.properties.length} propiedades`;
      const visitAddress = document.querySelector('[data-visit-address]');
      if (visitAddress) visitAddress.textContent = snapshot.advisor?.visitAddress || '';
      const contactDigits = String(snapshot.whatsapp?.number || '').replace(/\D/g, '');
      const contactUrl = contactDigits.length >= 10
        ? `https://wa.me/${contactDigits}?text=${encodeURIComponent('Hola, me interesa conocer las propiedades disponibles.')}`
        : snapshot.advisor?.email ? `mailto:${snapshot.advisor.email}`
          : snapshot.advisor?.phone ? `tel:${String(snapshot.advisor.phone).replace(/[^\d+]/g, '')}` : '#contacto';
      document.querySelectorAll('.nav-cta, .whatsapp-float, .detail-contact').forEach(link => link.setAttribute('href', contactUrl));
      const socials = snapshot.advisor?.socialLinks || {};
      for (const [key, url] of Object.entries({ facebook: socials.facebook, instagram: socials.instagram, tiktok: socials.tiktok })) {
        const link = document.querySelector(`[data-social-${key}]`);
        if (!link) continue;
        if (url) {
          link.href = url;
          link.target = '_blank';
          link.rel = 'noreferrer noopener';
          link.hidden = false;
        } else {
          link.hidden = true;
        }
      }
      for (const [selector, url] of [
        ['[data-social-email]', snapshot.advisor?.email ? `mailto:${snapshot.advisor.email}` : ''],
        ['[data-advisor-phone]', snapshot.advisor?.phone ? `tel:${String(snapshot.advisor.phone).replace(/[^\d+]/g, '')}` : ''],
        ['[data-advisor-email]', snapshot.advisor?.email ? `mailto:${snapshot.advisor.email}` : ''],
        ['[data-visit-phone]', snapshot.advisor?.phone ? `tel:${String(snapshot.advisor.phone).replace(/[^\d+]/g, '')}` : ''],
        ['[data-visit-email]', snapshot.advisor?.email ? `mailto:${snapshot.advisor.email}` : ''],
      ]) {
        const link = document.querySelector(selector);
        if (!link) continue;
        if (url) {
          link.href = url;
          link.hidden = false;
          if (selector.includes('phone')) link.textContent = snapshot.advisor.phone;
          else if (selector.includes('email')) link.textContent = snapshot.advisor.email;
        } else {
          link.hidden = true;
        }
      }
      const propertiesUrl = `properties.html?catalog=${encodeURIComponent(catalogUrl)}`;
      document.querySelectorAll('a[href="properties.html"]').forEach(link => link.setAttribute('href', propertiesUrl));
      const contactDetails = document.querySelector('.contact-details');
      if (contactDetails) {
        const details = [snapshot.advisor?.phone, snapshot.advisor?.email].filter(Boolean);
        contactDetails.innerHTML = details.map(value => {
          const href = String(value).includes('@') ? `mailto:${value}` : `tel:${String(value).replace(/[^\d+]/g, '')}`;
          return `<a href="${escapeTemplateHtml(href)}">${escapeTemplateHtml(value)}</a>`;
        }).join('');
      }
      if (!snapshot.properties.length) {
        invGrid.innerHTML = '<p class="watsi-inventory-loading">No hay propiedades activas en este momento.</p>';
        return;
      }
      invGrid.innerHTML = snapshot.properties.map(item => {
        const title = item.name || 'Propiedad';
        const subtitle = [item.operation, item.zone, item.code].filter(Boolean).join(' · ');
        const detailUrl = `${propertiesUrl}#${encodeURIComponent(item.id)}`;
        return `<article class="watsi-dev-card"><a href="${escapeTemplateHtml(detailUrl)}"><div class="watsi-dev-media"><img src="${escapeTemplateHtml(item.imageUrl || 'assets/hero.png')}" alt="${escapeTemplateHtml(title)}" loading="lazy" decoding="async"></div><h3>${escapeTemplateHtml(title)}</h3><p>${escapeTemplateHtml(subtitle || item.type || '')} · ${escapeTemplateHtml(formatCatalogPrice(item))}</p><span class="watsi-dev-link">Ver detalle ${arrowIcon}</span></a></article>`;
      }).join('');
    })
    .catch(() => { invGrid.innerHTML = '<p class="watsi-inventory-loading">No se pudo cargar el inventario de la instancia. Recarga la página para intentar de nuevo.</p>'; });
} else if (invGrid) {
  invGrid.innerHTML = '<p class="watsi-inventory-loading">Abre la web desde el enlace publicado en el CRM para cargar el inventario.</p>';
}

const galleryImages = [...document.querySelectorAll('.gallery-item img')].map(image => image.src);
let galleryIndex = 0;
const lightbox = document.querySelector('.lightbox');
const lightboxImage = lightbox.querySelector('img');
const showLightbox = index => { galleryIndex = (index + galleryImages.length) % galleryImages.length; lightboxImage.src = galleryImages[galleryIndex]; lightbox.classList.add('open'); lightbox.setAttribute('aria-hidden', 'false'); };
document.querySelectorAll('.gallery-item').forEach(item => item.addEventListener('click', () => showLightbox(Number(item.dataset.index))));
document.querySelector('.lightbox-close').addEventListener('click', () => { lightbox.classList.remove('open'); lightbox.setAttribute('aria-hidden', 'true'); });
document.querySelector('.lightbox-prev').addEventListener('click', () => showLightbox(galleryIndex - 1));
document.querySelector('.lightbox-next').addEventListener('click', () => showLightbox(galleryIndex + 1));
const galleryTrack = document.querySelector('.gallery-track');
const moveGallery = direction => galleryTrack.scrollBy({ left: direction * (galleryTrack.querySelector('.gallery-item').getBoundingClientRect().width + 40), behavior: 'smooth' });
document.querySelector('#gallery-prev').addEventListener('click', () => moveGallery(-1));
document.querySelector('#gallery-next').addEventListener('click', () => moveGallery(1));
document.addEventListener('keydown', event => { if (event.key === 'Escape') lightbox.querySelector('.lightbox-close').click(); if (lightbox.classList.contains('open') && event.key === 'ArrowRight') showLightbox(galleryIndex + 1); if (lightbox.classList.contains('open') && event.key === 'ArrowLeft') showLightbox(galleryIndex - 1); });

const teamGrid = document.getElementById('team-grid');
if (teamGrid) {
  fetch('/api/equipo')
    .then(r => r.ok ? r.json() : null)
    .then(res => {
      if (!res || !Array.isArray(res.data) || !res.data.length) return;
      teamGrid.innerHTML = res.data.map(m => {
        const initials = (m.nombre || 'GE').split(' ').slice(0, 2).map(w => w[0]).join('').toUpperCase();
        const avatar = m.foto ? `<img src="${m.foto}" alt="${m.nombre}">` : initials;
        return `
          <article class="team-card">
            <div class="team-avatar">${avatar}</div>
            <h3>${m.nombre}</h3>
            <p class="team-role">${m.rol}</p>
            <a class="team-contact" href="mailto:${m.correo}">${m.correo}</a>
          </article>
        `;
      }).join('');
    })
    .catch(() => {});
}

document.querySelector('#contact-form')?.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const status = form.querySelector('.form-status');
  if (!leadUrl) {
    status.textContent = 'No se pudo identificar el catálogo del asesor. Abre el formulario desde la web publicada.';
    return;
  }
  status.textContent = 'Enviando solicitud...';
  const payload = Object.fromEntries(new FormData(form).entries());
  try {
    const res = await fetch(leadUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      status.textContent = data?.error?.message || 'No se pudo enviar la solicitud. Revisa tus datos e intenta de nuevo.';
      return;
    }
    status.textContent = data?.message || 'Gracias. Tu solicitud quedó registrada y el asesor te contactará.';
    form.reset();
  } catch {
    status.textContent = 'No se pudo conectar con el CRM. Intenta de nuevo en unos momentos.';
  }
});

const servicesGrid = document.getElementById('services-grid');
if (servicesGrid) {
  const defaultServices = [
    {
      foto: 'assets/srv-meta.png',
      titulo: 'Campañas de Meta Business',
      descripcion: 'Segmentación estratégica y anuncios en Facebook e Instagram para generar prospectos calificados.',
      costo: 'Desde $4,500 MXN / mes',
      cta: 'Cotizar campaña ↗',
      whatsapp: 'https://wa.link/3eb1xh'
    },
    {
      foto: 'assets/srv-web.png',
      titulo: 'Desarrollo Web',
      descripcion: 'Sitios web, landing pages y portafolios inmobiliarios de alto impacto conectados a tu CRM.',
      costo: 'Desde $8,500 MXN',
      cta: 'Cotizar sitio web ↗',
      whatsapp: 'https://wa.link/3eb1xh'
    },
    {
      foto: 'assets/srv-content.png',
      titulo: 'Producción de Contenidos',
      descripcion: 'Fotografía, video vertical, recorridos y piezas creativas diseñadas para convertir.',
      costo: 'A medida',
      cta: 'Agendar producción ↗',
      whatsapp: 'https://wa.link/3eb1xh'
    }
  ];
  const renderServices = (items) => {
    servicesGrid.innerHTML = items.map(s => `
      <article class="service-card">
        <div class="service-media"><img src="${s.foto || 'assets/preventa.png'}" alt="${s.titulo || 'Servicio'}" loading="lazy"></div>
        <div class="service-body">
          <h3>${s.titulo || 'Servicio'}</h3>
          <p class="service-desc">${s.descripcion || ''}</p>
          <div class="service-footer">
            <span class="service-cost">${s.costo || ''}</span>
            <a class="service-cta" href="${s.whatsapp || 'https://wa.link/3eb1xh'}" target="_blank" rel="noreferrer">${(s.cta || 'Solicitar información').replace('↗', '').trim()} ${arrowIcon}</a>
          </div>
        </div>
      </article>
    `).join('');
  };
  renderServices(defaultServices);
  fetch('/api/servicios')
    .then(r => r.ok ? r.json() : null)
    .then(res => {
      if (res && Array.isArray(res.data) && res.data.length) renderServices(res.data);
    })
    .catch(() => {});
}

const setupScrollReveal = () => {
  const targets = document.querySelectorAll(
    '.watsi-bottom-left, .watsi-bottom-right, .watsi-trust-bar, .watsi-inventory-head, .watsi-dev-card, .team-head, .team-card, .services-section .team-head, .service-card, .contact-grid > div, #contact-form, .footer-grid > div'
  );
  if (!targets.length) return;

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.12, rootMargin: '0px 0px -30px 0px' }
  );

  targets.forEach((el, idx) => {
    el.classList.add('reveal');
    el.style.transitionDelay = `${(idx % 4) * 70}ms`;
    observer.observe(el);
  });
};

setupScrollReveal();
