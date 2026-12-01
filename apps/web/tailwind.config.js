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
      fontFamily: {
        sans: ['"Instrument Sans"', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      boxShadow: {
        xs: '0 1px 2px rgba(31, 27, 22, 0.05)',
        card: '0 1px 2px rgba(31, 27, 22, 0.04), 0 1px 3px rgba(31, 27, 22, 0.03)',
        float: '0 8px 24px rgba(31, 27, 22, 0.08)',
      },
      transitionTimingFunction: {
        unslop: 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
      colors: {
        // Core Toko Kopi Koncoku palette tuned to warm paper & espresso ink
        forest: '#0d4715',
        tangerine: '#ed7a32',
        'broken-white': '#F7F4EE',
        coffee: {
          50: '#F8F4EE',
          100: '#EFE9DF',
          200: '#DFD3C3',
          300: '#C8B49E',
          400: '#A98B6F',
          500: '#8A694D',
          600: '#6F4E37',
          700: '#5C3D28',
          800: '#4A3020',
          900: '#352216',
        },
        stone: {
          50: '#FDFBF7',
          100: '#F7F4EE',
          200: '#E7E0D5',
          300: '#D4C9B8',
          400: '#A69887',
          500: '#7B7266',
          600: '#5E554A',
          700: '#463E35',
          800: '#2E2821',
          900: '#1F1B16',
          950: '#12110F',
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
