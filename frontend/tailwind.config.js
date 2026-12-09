/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        serif: ['Newsreader', 'Georgia', 'serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      colors: {
        // Clinical red: warm and legible, softer than a consumer-brand red.
        brand: {
          50: '#FDF2F3', 100: '#FBE3E5', 200: '#F6C3C8', 300: '#EE959D', 400: '#E4646F',
          500: '#D63A47', 600: '#BE2D3A', 700: '#9E2430', 800: '#7E1F29', 900: '#5E1820',
        },
        ink: { DEFAULT: '#17181C', 2: '#3A3D45', 3: '#6B6F7A', 4: '#9A9EA8' },
        line: '#E3E5E9',
        canvas: '#F3F4F6',
        night: { DEFAULT: '#1B1B1F', 2: '#232328', 3: '#2E2E35', 4: '#3B3B44' },
      },
      boxShadow: {
        card: '0 1px 2px rgba(23,24,28,.06), 0 0 0 1px rgba(23,24,28,.05)',
        pop: '0 12px 32px -8px rgba(23,24,28,.18), 0 0 0 1px rgba(23,24,28,.06)',
      },
      keyframes: {
        float: { '0%,100%': { transform: 'translateY(0)' }, '50%': { transform: 'translateY(-6px)' } },
        pulseRing: { '0%': { boxShadow: '0 0 0 0 rgba(214,58,71,.45)' }, '100%': { boxShadow: '0 0 0 14px rgba(214,58,71,0)' } },
        fadeUp: { from: { opacity: 0, transform: 'translateY(6px)' }, to: { opacity: 1, transform: 'none' } },
      },
      animation: {
        float: 'float 6s ease-in-out infinite',
        pulseRing: 'pulseRing 1.6s ease-out infinite',
        fadeUp: 'fadeUp .35s ease-out both',
      },
    },
  },
  plugins: [],
}
