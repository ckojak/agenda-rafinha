/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#fbf7e8',
          100: '#f6ecd0',
          200: '#eeddab',
          300: '#e3c878',
          400: '#d4af4e',
          500: '#c9a227',
          600: '#a98720',
          700: '#86691a',
          800: '#6b5315',
          900: '#4a3a10',
        },
        sand: {
          50: '#faf7f2',
          100: '#f3ede3',
          200: '#e9ddc9',
        },
      },
      fontFamily: {
        display: ['Fraunces', 'Georgia', 'serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
