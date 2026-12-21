/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#0f172a',
        canvas: '#f8fafc',
        surface: '#ffffff',
        accent: '#0f766e',
      },
    },
  },
  plugins: [],
};
