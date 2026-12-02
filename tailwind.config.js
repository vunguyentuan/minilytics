/** Colors are CSS variables (see styles.css) so the whole dashboard switches to dark mode by swapping them. */
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;
const stone = Object.fromEntries([50, 100, 200, 300, 400, 500, 600, 700, 800, 900].map((n) => [n, v(`stone-${n}`)]));

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./src/dashboard/**/*.{ts,tsx,html}'],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: { sans: ['"Bricolage Grotesque"', 'ui-sans-serif', 'system-ui', 'sans-serif'] },
      colors: {
        white: v('surface'),
        stone,
        paper: v('paper'),
        ink: v('ink'),
        visitors: '#8dbdf0',
        revenue: '#e07b5f',
        revenueSoft: v('revenue-soft'),
        visitorsSoft: v('visitors-soft'),
      },
      boxShadow: {
        card: 'var(--shadow-card)',
        pop: 'var(--shadow-pop)',
      },
      keyframes: {
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'pop-in': { from: { opacity: '0', transform: 'translateY(-4px) scale(.98)' }, to: { opacity: '1', transform: 'none' } },
        'sheet-up': { from: { transform: 'translateY(100%)' }, to: { transform: 'none' } },
        'toast-in': { from: { opacity: '0', transform: 'translateY(8px)' }, to: { opacity: '1', transform: 'none' } },
      },
      animation: {
        'fade-in': 'fade-in .15s ease-out',
        'pop-in': 'pop-in .14s ease-out',
        'sheet-up': 'sheet-up .22s cubic-bezier(.2,.8,.2,1)',
        'toast-in': 'toast-in .2s ease-out',
      },
    },
  },
  plugins: [],
};
