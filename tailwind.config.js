/** @type {import('tailwindcss').Config} */
// Tokens de identidade — os valores hex vivem em src/index.css (:root).
// Trocar a paleta = editar só o :root; nenhum componente usa cor solta.
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: 'var(--espresso-50)',
          100: 'var(--espresso-100)',
          200: 'var(--espresso-200)',
          300: 'var(--espresso-300)',
          400: 'var(--espresso-400)',
          500: 'var(--espresso-500)',
          600: 'var(--espresso-600)',
          700: 'var(--espresso-700)',
          800: 'var(--espresso-800)',
          900: 'var(--espresso-900)',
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
          500: 'var(--sand-500)',
        },
      },
      fontFamily: {
        display: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
