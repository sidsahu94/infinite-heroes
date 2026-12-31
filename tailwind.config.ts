import type { Config } from 'tailwindcss';

/**
 * INFINITE HEROES - Obsidian & Champagne Gold Military-Fantasy Theme
 * Aligned with client/css/theme.css, client/css/components.css, and DESIGN.md.
 */
const config: Config = {
  content: ['./client/**/*.{html,js,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        void: '#050505',
        obsidian: '#080B12',
        navy: '#101827',
        charcoal: '#191E28',
        gunmetal: '#303945',
        silver: '#B8C2CE',
        ice: '#E8E9E6',
        tactical: {
          cyan: '#28D7FF',
          emerald: '#34D399',
          gold: '#D9AD55',
          amber: '#F5A623',
          coral: '#FF6B4A',
          crimson: '#A52D42',
          burgundy: '#3D121E',
          violet: '#9278C8',
        },
      },
      fontFamily: {
        display: ['Cinzel', 'Palatino Linotype', 'Georgia', 'serif'],
        sans: ['Rajdhani', 'Plus Jakarta Sans', 'Segoe UI', 'system-ui', 'sans-serif'],
        mono: ['IBM Plex Mono', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
};

export default config;
