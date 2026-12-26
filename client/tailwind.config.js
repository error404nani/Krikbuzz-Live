/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: '#090D16',
        surface: '#111827',
        emerald: {
          live: '#10B981',
        },
        gold: {
          boundary: '#F59E0B',
        },
        lime: {
          electric: '#BEF264',
        },
        cyan: {
          electric: '#06B6D4',
        },
        crimson: {
          wicket: '#EF4444',
        },
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      animation: {
        'pulse-live': 'pulseLive 1.8s ease-in-out infinite',
        'wicket-flash': 'wicketFlash 0.9s ease-out',
        'boundary-glow': 'boundaryGlow 1.1s ease-out',
      },
      keyframes: {
        pulseLive: {
          '0%, 100%': { opacity: '1', transform: 'scale(1)' },
          '50%': { opacity: '0.45', transform: 'scale(1.18)' },
        },
        wicketFlash: {
          '0%': { boxShadow: '0 0 0 0 rgba(239, 68, 68, 0.75)', borderColor: 'rgba(239,68,68,0.9)' },
          '50%': { boxShadow: '0 0 42px 6px rgba(239, 68, 68, 0.45)', borderColor: 'rgba(239,68,68,0.85)' },
          '100%': { boxShadow: '0 0 0 0 rgba(239, 68, 68, 0)', borderColor: 'rgba(255,255,255,0.08)' },
        },
        boundaryGlow: {
          '0%': { boxShadow: '0 0 0 0 rgba(245, 158, 11, 0.65)', borderColor: 'rgba(250,204,21,0.9)' },
          '50%': { boxShadow: '0 0 36px 4px rgba(6, 182, 212, 0.35)', borderColor: 'rgba(6,182,212,0.8)' },
          '100%': { boxShadow: '0 0 0 0 rgba(6, 182, 212, 0)', borderColor: 'rgba(255,255,255,0.08)' },
        },
      },
    },
  },
  plugins: [],
};
