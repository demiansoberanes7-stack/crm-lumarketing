/** Tema estático incorporado para las landing públicas de asesores. */
export const ADVISOR_LANDING_THEME_KEY = "asesor-editorial";

export const ADVISOR_LANDING_THEME_CSS = `
:root{--ink:#111827;--muted:#64748b;--paper:#fff;--soft:#f4f6fa;--line:#e2e8f0;--blue:#0b4fc5;--blue-dark:#073b98;--sky:#4a8df0}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;background:var(--paper);color:var(--ink);font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-size:15px;line-height:1.55}
a{color:inherit;text-decoration:none}
.site-header{position:absolute;z-index:5;top:0;left:0;right:0;display:flex;align-items:center;justify-content:space-between;gap:24px;padding:22px clamp(20px,5vw,72px);color:#fff}
.brand{display:flex;align-items:center;gap:12px;min-width:0;font-size:14px;font-weight:800;letter-spacing:.02em}
.brand-logo{display:block;max-width:132px;max-height:44px;object-fit:contain;filter:brightness(0) invert(1)}
.brand-name{max-width:210px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.main-nav{display:flex;align-items:center;gap:clamp(14px,2.5vw,34px);font-size:11px;font-weight:700;letter-spacing:.09em;text-transform:uppercase}
.main-nav a{opacity:.9;transition:opacity .2s}
.main-nav a:hover{opacity:1}
.nav-cta{border:1px solid rgba(255,255,255,.55);border-radius:2px;padding:12px 16px}
.hero{position:relative;display:flex;min-height:min(850px,100svh);align-items:center;overflow:hidden;padding:112px clamp(24px,9vw,140px) 88px;background:linear-gradient(180deg,#00359e 0%,#0a52cc 42%,#4a8df0 70%,#dbeafe 100%);color:#fff}
.hero:before{position:absolute;inset:0;background:linear-gradient(90deg,rgba(0,25,85,.2),transparent 65%);content:""}
.hero-inner{position:relative;z-index:1;display:grid;width:min(1220px,100%);margin:0 auto;grid-template-columns:minmax(0,1.2fr) minmax(250px,.8fr);align-items:center;gap:clamp(28px,6vw,90px)}
.hero-copy{max-width:700px}
.eyebrow{margin:0 0 14px;color:#dbeafe;font-size:11px;font-weight:700;letter-spacing:.2em;text-transform:uppercase}
.hero h1{margin:18px 0 24px;font-size:clamp(48px,8vw,104px);font-weight:800;letter-spacing:-.065em;line-height:.9;text-transform:uppercase}
.hero h1 span{display:block}
.hero h1 span:last-child{color:#9ec5ff}
.hero-lead{max-width:550px;margin:0;font-size:clamp(18px,2.1vw,25px);font-weight:600;line-height:1.35}
.hero-description{max-width:520px;margin:18px 0 28px;color:rgba(255,255,255,.84);font-size:14px;line-height:1.75}
.button{display:inline-flex;align-items:center;justify-content:center;min-height:48px;border:1px solid #fff;background:#fff;color:#0f172a;padding:12px 20px;font-size:11px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;transition:transform .2s,background .2s}
.button:hover{transform:translateY(-2px);background:#eaf2ff}
.hero-visual{position:relative;display:grid;min-height:360px;place-items:center}
.hero-halo{position:absolute;width:min(34vw,390px);aspect-ratio:1;border-radius:50%;background:rgba(255,255,255,.2);box-shadow:0 0 90px rgba(255,255,255,.18)}
.advisor-photo,.advisor-initial{position:relative;width:min(30vw,350px);height:min(30vw,350px);min-width:220px;min-height:220px;border:8px solid rgba(255,255,255,.25);border-radius:50%;object-fit:cover;box-shadow:0 24px 60px rgba(0,24,80,.25)}
.advisor-initial{display:grid;place-items:center;background:rgba(255,255,255,.9);color:var(--blue-dark);font-size:clamp(64px,10vw,118px);font-weight:800}
.hero-bottom{position:absolute;right:clamp(24px,9vw,140px);bottom:26px;left:clamp(24px,9vw,140px);z-index:1;display:flex;justify-content:space-between;gap:20px;border-top:1px solid rgba(255,255,255,.45);padding-top:14px;color:#fff;font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase}
.inventory{padding:88px 24px 104px;background:radial-gradient(120% 70% at 50% 0%,#fff 0%,#f5f8ff 65%,#fff 100%)}
.inventory-inner{width:min(1220px,100%);margin:0 auto}
.inventory-head{max-width:680px;margin:0 auto 48px;text-align:center}
.inventory-eyebrow{margin:0 0 10px;color:#64748b;font-size:12px;font-weight:700;letter-spacing:.14em;text-transform:uppercase}
.inventory h2{margin:0 0 12px;color:#0f172a;font-size:clamp(34px,4.6vw,58px);font-weight:800;letter-spacing:-.055em;line-height:1.05}
.inventory-sub{margin:0;color:#475569;font-size:15px}
.property-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:22px}
.property-card{display:flex;min-width:0;flex-direction:column;overflow:hidden;border:1px solid var(--line);background:#fff;box-shadow:0 12px 30px rgba(15,23,42,.055);transition:transform .25s,box-shadow .25s}
.property-card:hover{transform:translateY(-4px);box-shadow:0 18px 42px rgba(15,23,42,.11)}
.property-image{display:block;width:100%;aspect-ratio:16/10;object-fit:cover;background:#e2e8f0}
.property-image-empty{display:grid;place-items:center;color:#64748b;font-size:12px;font-weight:700;text-transform:uppercase}
.property-card-content{display:flex;flex:1;flex-direction:column;padding:22px}
.property-status{margin:0 0 10px;color:#64748b;font-size:10px;font-weight:800;letter-spacing:.14em;text-transform:uppercase}
.property-card h3{margin:0 0 8px;font-size:21px;font-weight:750;letter-spacing:-.035em;line-height:1.18}
.property-zone{margin:0 0 14px;color:#64748b;font-size:13px}
.property-owner{margin:0 0 12px;color:#334155;font-size:13px;font-weight:700}
.property-meta{display:flex;flex-wrap:wrap;gap:7px;margin:0 0 16px}
.property-meta span{border:1px solid #e2e8f0;background:#f8fafc;padding:5px 8px;color:#475569;font-size:10px;font-weight:700;text-transform:uppercase}
.property-price{display:block;margin-top:auto;color:#0f172a;font-size:20px;font-weight:850;letter-spacing:-.03em}
.property-card .button{align-self:flex-start;margin-top:16px;border-color:#0b4fc5;background:#0b4fc5;color:#fff}
.property-card .button:hover{background:#073b98}
.empty{grid-column:1/-1;padding:48px 20px;border:1px solid var(--line);background:#fff;color:#64748b;text-align:center}
.advisor-footer{display:flex;align-items:center;justify-content:space-between;gap:24px;border-top:1px solid var(--line);padding:26px clamp(24px,6vw,84px);background:#fff;color:#475569;font-size:12px}
.footer-brand{display:flex;align-items:center;gap:12px;font-weight:800;color:#111827}
.footer-logo{max-width:110px;max-height:38px;object-fit:contain}
.footer-note{margin:0;text-align:right}
@media(max-width:900px){.property-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.hero{min-height:720px}.hero-inner{grid-template-columns:minmax(0,1fr) minmax(210px,.7fr);gap:24px}.hero-visual{min-height:280px}}
@media(max-width:650px){.site-header{align-items:flex-start;padding:18px 20px}.main-nav{gap:12px;font-size:9px}.main-nav a:nth-child(1),.main-nav a:nth-child(2){display:none}.nav-cta{padding:9px 10px}.brand-logo{max-width:100px;max-height:36px}.brand-name{max-width:130px}.hero{min-height:760px;align-items:flex-start;padding:122px 24px 95px}.hero-inner{display:flex;flex-direction:column;align-items:flex-start;gap:20px}.hero-copy{order:1}.hero-visual{order:2;align-self:center;min-height:220px}.advisor-photo,.advisor-initial{width:220px;height:220px;min-width:220px;min-height:220px}.hero-halo{width:240px}.hero h1{font-size:clamp(48px,14vw,76px)}.hero-bottom{right:24px;left:24px;font-size:9px}.inventory{padding:64px 18px 76px}.property-grid{grid-template-columns:1fr;gap:16px}.property-card-content{padding:18px}.advisor-footer{align-items:flex-start;flex-direction:column;padding:22px 20px}.footer-note{text-align:left}}
`;

export const ADVISOR_LANDING_THEME_TEMPLATE = `
<header class="site-header" id="top">
  <a class="brand" href="#top">{{logo_markup}}</a>
  <div class="main-nav"><a href="#top">Inicio</a><a href="#asesor">Asesor</a><a href="#inventario">Propiedades</a><a class="nav-cta" href="{{contact_url}}">{{contact_label}}</a></div>
</header>
<main>
  <section class="hero" id="inicio">
    <div class="hero-inner">
      <div class="hero-copy">
        <p class="eyebrow">Portafolio personal · {{advisor_name}}</p>
        <h1><span>{{headline_top}}</span><span>{{headline_bottom}}</span></h1>
        <p class="hero-lead">{{subtitle}}</p>
        <p class="hero-description">{{description}}</p>
        <a class="button" href="#inventario">Explorar propiedades</a>
      </div>
      <div class="hero-visual" id="asesor"><span class="hero-halo"></span>{{advisor_visual}}</div>
    </div>
    <div class="hero-bottom"><span>Asesoría personalizada · {{advisor_name}}</span><span>{{properties_count}} propiedades disponibles</span></div>
  </section>
  <section class="inventory" id="inventario">
    <div class="inventory-inner">
      <div class="inventory-head"><p class="inventory-eyebrow">Inventario personal</p><h2>Propiedades disponibles</h2><p class="inventory-sub">Explora las opciones y contacta directamente a tu asesor.</p></div>
      <div class="property-grid">{{properties}}</div>
    </div>
  </section>
</main>
<footer class="advisor-footer"><a class="footer-brand" href="#top">{{footer_logo_markup}}<span>{{advisor_name}} · Catálogo digital</span></a><p class="footer-note">{{advisor_role}} · Atención personalizada</p></footer>
`;
