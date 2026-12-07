/** @type {import('tailwindcss').Config} */
module.exports = {
  theme: {
    extend: {
      colors: {
        tally: {
          slate: '#0F172A',
          cobalt: '#2563EB',
          'cobalt-hover': '#1D4ED8',
          sky: '#38BDF8',
          'sky-soft': '#7DD3FC',
          canvas: '#F8FAFC',
          panel: '#FFFFFF',
          rail: '#F1F5F9',
          rule: '#E2E8F0',
        },
        verdict: {
          'approve-fg': '#0D5C3E',
          'approve-bg': '#E9F5EF',
          'wait-fg': '#854D0E',
          'wait-bg': '#FEF7E6',
          'reject-fg': '#991B1B',
          'reject-bg': '#FCEAEA',
        },
      },
      fontFamily: {
        sans: ['-apple-system', 'BlinkMacSystemFont', 'Inter', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['SFMono-Regular', 'IBM Plex Mono', 'ui-monospace', 'Menlo', 'monospace'],
      },
      borderRadius: {
        sharp: '2px',
        control: '4px',
      },
    },
  },
};
