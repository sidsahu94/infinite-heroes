import type { Config } from 'tailwindcss';

/**
 * INFINITE HEROES - Sovereign Obsidian & Tactical Steel Theme
 * Portable Tailwind v3/v4 configuration.
 */
const config: Config = {
  content: ['./client/**/*.{html,js,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        void: '#050608',
        obsidian: '#0B0D12',
        elevated: '#12161F',
        tactical: {
          sky: '#38BDF8',
          emerald: '#10B981',
          gold: '#D4A13E',
          crimson: '#E11D48',
          copper: '#D97706',
          amber: '#EA580C',
        },
      },
      fontFamily: {
        display: ['Rajdhani', 'system-ui', 'sans-serif'],
        sans: ['Plus Jakarta Sans', 'Segoe UI', 'system-ui', 'sans-serif'],
        mono: ['IBM Plex Mono', 'ui-monospace', 'monospace'],
      },
      transitionTimingFunction: {
        drawer: 'cubic-bezier(0.16, 1, 0.3, 1)',
        spring: 'cubic-bezier(0.22, 1.15, 0.36, 1)',
      },
    },
  },
  plugins: [],
};

export default config;
