import type { Config } from "tailwindcss";
import animate from "tailwindcss-animate";

/**
 * Los nombres semánticos existentes (background, primary, muted…) se remapean
 * a los tokens del sistema de diseño de Vocero (la marca de vocerocrm.com) para
 * que toda la app comparta el tema activo (claro u oscuro, ver globals.css);
 * la escala `brand-*` expone el acento white-label y las escalas de estado
 * exponen la tríada tint/soft/text.
 *
 * Dos reglas para no romper el tema oscuro:
 * 1. Nada de colores literales en la UI (`text-white`, `bg-black`, hex suelto).
 *    Excepción deliberada: la paleta de identidad (avatares, puntos de etapa,
 *    palomita azul de WhatsApp) son tonos medios legibles en ambos temas.
 * 2. Nada de modificador de opacidad (`bg-brand/20`) sobre estos nombres:
 *    Tailwind 3 no sabe aplicarlo a un color `var(--x)` y descarta la regla en
 *    silencio. Usa un token propio (p. ej. `--accent-veil`) o `opacity-*`.
 */
const config: Config = {
  // En pantallas táctiles `hover:` se queda pegado al último botón tocado.
  future: { hoverOnlyWhenSupported: true },
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        border: "var(--border)",
        "border-strong": "var(--border-strong)",
        input: "var(--border-strong)",
        ring: "var(--accent)",
        background: "var(--bg)",
        app: "var(--bg-app)",
        foreground: "var(--text)",
        subtle: "var(--bg-subtle)",
        primary: {
          DEFAULT: "var(--accent)",
          foreground: "var(--accent-fg)",
        },
        secondary: {
          DEFAULT: "var(--bg-panel)",
          foreground: "var(--text-2)",
        },
        destructive: {
          DEFAULT: "var(--danger)",
          foreground: "var(--danger-fg)",
        },
        muted: {
          DEFAULT: "var(--bg-panel)",
          foreground: "var(--text-3)",
        },
        accent: {
          DEFAULT: "var(--bg-hover)",
          foreground: "var(--text)",
        },
        card: {
          DEFAULT: "var(--bg)",
          foreground: "var(--text)",
        },
        popover: {
          DEFAULT: "var(--bg)",
          foreground: "var(--text)",
        },
        brand: {
          DEFAULT: "var(--accent)",
          hover: "var(--accent-hover)",
          soft: "var(--accent-soft)",
          tint: "var(--accent-tint)",
          text: "var(--accent-text)",
          fg: "var(--accent-fg)",
          veil: "var(--accent-veil)",
        },
        "text-2": "var(--text-2)",
        "text-3": "var(--text-3)",
        "text-4": "var(--text-4)",
        "field-label": "var(--field-label)",
        chat: "var(--chat-bg)",
        "bubble-in": "var(--bubble-in)",
        "bubble-in-border": "var(--bubble-in-border)",
        "bubble-out": "var(--bubble-out)",
        "bubble-out-border": "var(--bubble-out-border)",
        "bubble-out-text": "var(--bubble-out-text)",
        success: {
          DEFAULT: "var(--success)",
          tint: "var(--success-tint)",
          soft: "var(--success-soft)",
          text: "var(--success-text)",
        },
        warning: {
          DEFAULT: "var(--warning)",
          tint: "var(--warning-tint)",
          soft: "var(--warning-soft)",
          text: "var(--warning-text)",
        },
        danger: {
          DEFAULT: "var(--danger)",
          tint: "var(--danger-tint)",
          soft: "var(--danger-soft)",
          text: "var(--danger-text)",
        },
        info: {
          DEFAULT: "var(--info)",
          tint: "var(--info-tint)",
          soft: "var(--info-soft)",
          text: "var(--info-text)",
        },
        overlay: "var(--overlay)",
        knob: "var(--knob)",
        surface: "var(--color-surface)",
        "surface-bright": "var(--color-surface-bright)",
        "surface-container-lowest": "var(--color-surface-container-lowest)",
        "surface-container-low": "var(--color-surface-container-low)",
        "surface-container": "var(--color-surface-container)",
        "surface-container-high": "var(--color-surface-container-high)",
        "surface-container-highest": "var(--color-surface-container-highest)",
        "surface-dim": "var(--color-surface-dim)",
        "primary-container": "var(--color-primary-container)",
        "primary-accent": "var(--color-primary-accent)",
        "brand-text": "var(--color-brand-text)",
        "on-primary": "var(--color-on-primary)",
        "on-primary-container": "var(--color-on-primary-container)",
        "primary-fixed": "var(--color-primary-fixed)",
        "on-primary-fixed": "var(--color-on-primary-fixed)",
        "secondary-text": "var(--color-secondary-text)",
        "secondary-container": "var(--color-secondary-container)",
        "on-secondary": "var(--color-on-secondary)",
        "on-secondary-container": "var(--color-on-secondary-container)",
        "secondary-fixed": "var(--color-secondary-fixed)",
        "on-secondary-fixed": "var(--color-on-secondary-fixed)",
        tertiary: "var(--color-tertiary)",
        "tertiary-container": "var(--color-tertiary-container)",
        "on-tertiary-container": "var(--color-on-tertiary-container)",
        "tertiary-fixed": "var(--color-tertiary-fixed)",
        "tertiary-fixed-dim": "var(--color-tertiary-fixed-dim)",
        "on-tertiary-fixed": "var(--color-on-tertiary-fixed)",
        "error-container": "var(--color-error-container)",
        "on-error-container": "var(--color-on-error-container)",
        "on-surface": "var(--color-on-surface)",
        "on-surface-variant": "var(--color-on-surface-variant)",
        outline: "var(--color-outline)",
        "outline-variant": "var(--color-outline-variant)",
        "inverse-surface": "var(--color-inverse-surface)",
        "inverse-on-surface": "var(--color-inverse-on-surface)",
      },
      borderRadius: {
        sm: "var(--radius-sm)",
        md: "var(--radius)",
        lg: "var(--radius-lg)",
        // Separación deliberada entre controles y superficies: `lg` es el
        // renglón de menú, el botón y el campo; `xl`/`2xl` son tarjetas. Antes
        // los tres apuntaban al mismo token y no se podía subir el radio de
        // las tarjetas sin redondear también los botones.
        xl: "var(--radius-card)",
        "2xl": "var(--radius-card-lg)",
      },
      boxShadow: {
        xs: "var(--shadow-xs)",
        sm: "var(--shadow-sm)",
        md: "var(--shadow-md)",
        pop: "var(--shadow-pop)",
      },
      // Las tres voces de la marca (ver src/app/layout.tsx, donde next/font
      // las descarga en build y las sirve self-hosted, sin CDN en runtime).
      fontFamily: {
        sans: ["var(--font-poppins)", "system-ui", "sans-serif"],
        display: ["var(--font-poppins)", "system-ui", "sans-serif"],
        serif: ["var(--font-poppins)", "system-ui", "sans-serif"],
        mono: ["var(--font-poppins)", "ui-monospace", "monospace"],
      },
    },
  },
  plugins: [animate],
};

export default config;
