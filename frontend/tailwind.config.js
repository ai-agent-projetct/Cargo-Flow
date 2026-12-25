/** @type {import('tailwindcss').Config} */
// The CargoFlo theme on Astryx's token scales (@astryxdesign/core 0.7): cool ink
// neutrals, its radii, elevation and easing, with a deep-sea accent of our own.
// Every screen uses Tailwind's slate/gray and blue/primary names, so the theme
// is applied here once. Surface roles live as CSS variables in src/index.css.
const ink = {
  50: '#f6f8fa', 100: '#edf1f5', 200: '#dfe5eb', 300: '#ccd3db', 400: '#6f7d8b', 500: '#5a6b7a', 600: '#445564', 700: '#2e3d4a', 800: '#1a2832', 900: '#0a1317', 950: '#050a0d',
};
const sea = {
  50: '#eff8fb', 100: '#daeff5', 200: '#b4deea', 300: '#7fc4d8', 400: '#3fa3be', 500: '#127a96', 600: '#0b5c73', 700: '#094a5e', 800: '#0a3b4b', 900: '#0a2c38', 950: '#061d26',
};

module.exports = {
  content: [
    "./src/**/*.{js,jsx,ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        slate: ink,
        gray: ink,
        blue: sea,
        primary: sea,
        signal: '#e8572f',
        dark: '#0a1317',
        background: 'var(--color-background-body)',
      },
      fontFamily: {
        sans: ['Figtree', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
      },
      borderRadius: { DEFAULT: '6px', md: '8px', lg: '10px', xl: '12px', '2xl': '18px' },
      boxShadow: {
        sm: '0 1px 1px rgba(5, 54, 89, 0.04), 0 1px 3px rgba(5, 54, 89, 0.05)',
        DEFAULT: '0 1px 1px rgba(5, 54, 89, 0.05), 0 2px 8px rgba(5, 54, 89, 0.07)',
        md: '0 1px 2px rgba(5, 54, 89, 0.06), 0 2px 12px rgba(5, 54, 89, 0.09)',
        lg: '0 2px 2px rgba(5, 54, 89, 0.05), 0 8px 24px rgba(5, 54, 89, 0.12)',
        xl: '0 2px 4px rgba(5, 54, 89, 0.05), 0 16px 40px rgba(5, 54, 89, 0.16)',
      },
      transitionTimingFunction: { DEFAULT: 'cubic-bezier(0.24, 1, 0.4, 1)' },
    },
  },
  plugins: [],
}
