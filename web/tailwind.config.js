/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        rust: {
          bg: '#0c0f14',
          panel: '#141923',
          line: '#273041',
          accent: '#f97316',
          accent2: '#fb923c',
          ok: '#4ade80',
          warn: '#fbbf24',
          danger: '#f87171',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
