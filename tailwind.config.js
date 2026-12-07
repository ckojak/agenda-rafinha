/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#fdf2f4',
          100: '#fbe4e8',
          200: '#f6c9d1',
          300: '#efa2b0',
          400: '#e0788b',
          500: '#d96a7c',
          600: '#c24e62',
          700: '#a63a4c',
          800: '#8a3040',
          900: '#6e2836',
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
