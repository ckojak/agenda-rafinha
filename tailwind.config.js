/** @type {import('tailwindcss').Config} */
// Tokens de identidade — os valores hex vivem em src/index.css (:root).
// Trocar a paleta = editar só o :root; nenhum componente usa cor solta.
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: 'var(--wine-50)',
          100: 'var(--wine-100)',
          200: 'var(--wine-200)',
          300: 'var(--wine-300)',
          400: 'var(--wine-400)',
          500: 'var(--wine-500)',
          600: 'var(--wine-600)',
          700: 'var(--wine-700)',
          800: 'var(--wine-800)',
          900: 'var(--wine-900)',
        },
        gold: {
          50: 'var(--gold-50)',
          100: 'var(--gold-100)',
          200: 'var(--gold-200)',
          300: 'var(--gold-300)',
          400: 'var(--gold-400)',
          500: 'var(--gold-500)',
          600: 'var(--gold-600)',
          700: 'var(--gold-700)',
          800: 'var(--gold-800)',
          900: 'var(--gold-900)',
        },
        rose: {
          50: 'var(--rose-50)',
          100: 'var(--rose-100)',
          500: 'var(--rose-500)',
          600: 'var(--rose-600)',
          700: 'var(--rose-700)',
        },
        cream: {
          DEFAULT: 'var(--cream)',
          dark: 'var(--cream-dark)',
          soft: 'var(--cream-soft)',
        },
        ink: 'var(--ink)',
        sand: {
          50: '#faf7f2',
          100: '#f3ede3',
          200: '#e9ddc9',
        },
      },
      fontFamily: {
        display: ['"Playfair Display"', 'Georgia', 'serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
