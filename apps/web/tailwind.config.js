import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    path.join(__dirname, 'index.html'),
    path.join(__dirname, 'src/**/*.{js,ts,jsx,tsx}'),
  ],
  theme: {
    extend: {
      colors: {
        // Core Toko Kopi Koncoku 5-color palette:
        // Black (#141414), Broken White (#F4F0E8 / #FAF8F4), Coffee Brown (#5C3D28), #0d4715, #ed7a32
        forest: '#0d4715',
        tangerine: '#ed7a32',
        'broken-white': '#F4F0E8',
        coffee: {
          50: '#F8F4EE',
          100: '#EFE7DC',
          200: '#DFCFC0',
          300: '#C8B09A',
          400: '#A9886D',
          500: '#8A674C',
          600: '#6F4E37',
          700: '#5C3D28',
          800: '#4A3020',
          900: '#352216',
        },
        stone: {
          50: '#FAF8F4',
          100: '#F4F0E8',
          200: '#E5DDD0',
          300: '#D2C6B5',
          400: '#A69684',
          500: '#7D6D5E',
          600: '#5C4B3E',
          700: '#4A3020',
          800: '#2E2119',
          900: '#141414',
          950: '#0A0A0A',
        },
        emerald: {
          50: '#EEF5EF',
          100: '#DCEADC',
          200: '#B5D4B8',
          300: '#84B789',
          400: '#4D9156',
          500: '#1D6B29',
          600: '#0d4715',
          700: '#0a3810',
          800: '#082c0d',
          900: '#062009',
          950: '#041405',
        },
        amber: {
          50: '#FEF5EE',
          100: '#FDE7D6',
          200: '#F9CCAC',
          300: '#F4AA79',
          400: '#F09052',
          500: '#ed7a32',
          600: '#d66620',
          700: '#b34f14',
          800: '#8f3f12',
          900: '#5c3d28',
          950: '#3c2516',
        },
      },
    },
  },
  plugins: [],
};
