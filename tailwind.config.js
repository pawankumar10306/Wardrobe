/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Fraunces"', 'Georgia', 'serif'],
        sans: ['"DM Sans"', 'system-ui', '-apple-system', 'sans-serif'],
      },
      colors: {
        linen: '#F6EFE6',
        cream: '#FFFCF7',
        oat: '#EFE4D6',
        sand: '#DFCEBA',
        espresso: '#2D241E',
        taupe: '#746254',
        clay: '#9B8777',
        cognac: {
          DEFAULT: '#7A4B37',
          dark: '#603A2A',
          soft: '#F1E2D7',
        },
        sage: {
          DEFAULT: '#5A6B52',
          soft: '#E7EDE2',
        },
        ochre: {
          DEFAULT: '#A96F2E',
          soft: '#F9EEDB',
        },
        rust: {
          DEFAULT: '#A14232',
          soft: '#F8E7E3',
        },
      },
      boxShadow: {
        cozy: '0 2px 12px -4px rgba(45, 36, 30, 0.10)',
        'cozy-lg': '0 14px 34px -10px rgba(45, 36, 30, 0.20)',
      },
    },
  },
  plugins: [],
};
