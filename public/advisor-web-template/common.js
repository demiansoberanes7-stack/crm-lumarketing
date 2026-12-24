/* Piezas compartidas por la portada (index.html) y el listado (properties.html). */
/* eslint-disable @typescript-eslint/no-unused-vars -- son globales que usan script.js y properties.js */
const catalogUrl = new URLSearchParams(window.location.search).get('catalog');

/**
 * El catálogo del asesor viaja en la URL. Un enlace interno que lo pierda abre
 * la plantilla vacía, sin foto, marca ni propiedades.
 */
const withCatalog = page => catalogUrl ? `${page}?catalog=${encodeURIComponent(catalogUrl)}` : page;
document.querySelectorAll('a[href="index.html"], a[href="properties.html"]').forEach(link => {
  link.setAttribute('href', withCatalog(link.getAttribute('href')));
});

/** Muestra `src`; si no hay o no carga, usa la imagen de respaldo. */
function setImage(image, src, fallback) {
  if (!image) return;
  image.onerror = () => { image.onerror = null; image.src = fallback; };
  image.src = src || fallback;
}

const telUrl = phone => `tel:${String(phone).replace(/[^\d+]/g, '')}`;

/** WhatsApp del portal o, si no hay, el teléfono del asesor. '' si ninguno sirve. */
function whatsappUrl(snapshot) {
  const digits = [snapshot.whatsapp?.number, snapshot.advisor?.phone]
    .map(value => String(value || '').replace(/\D/g, ''))
    .find(value => value.length >= 10);
  if (!digits) return '';
  // wa.me exige lada de país; un número de 10 dígitos es nacional (México).
  const international = digits.length === 10 ? `52${digits}` : digits;
  return `https://wa.me/${international}?text=${encodeURIComponent('Hola, me interesa conocer las propiedades disponibles.')}`;
}

/** Mejor medio de contacto disponible: WhatsApp, correo o teléfono. */
function contactUrlFor(snapshot) {
  if (whatsappUrl(snapshot)) return whatsappUrl(snapshot);
  if (snapshot.advisor?.email) return `mailto:${snapshot.advisor.email}`;
  return snapshot.advisor?.phone ? telUrl(snapshot.advisor.phone) : '';
}

const socialHosts = {
  facebook: ['facebook.com', 'fb.com', 'fb.me'],
  instagram: ['instagram.com', 'instagr.am'],
  tiktok: ['tiktok.com'],
};

/** Devuelve el enlace solo si de verdad apunta a esa red social. */
function socialUrl(network, value) {
  try {
    const url = new URL(value);
    const known = socialHosts[network].some(host => url.hostname === host || url.hostname.endsWith(`.${host}`));
    return known && /^https?:$/.test(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}
