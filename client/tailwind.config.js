/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        ink: {
          DEFAULT: "#14212B",
          light: "#1F2F3B",
          muted: "#3A4B58",
        },
        paper: {
          DEFAULT: "#F2F4F0",
          dim: "#E6EBE4",
        },
        ledger: {
          DEFAULT: "#2E6B50",
          light: "#5E9C80",
          dark: "#1F4D38",
        },
        rust: {
          DEFAULT: "#B8452F",
          light: "#D07A52",
        },
        amber: {
          DEFAULT: "#B7801F",
        },
        slate: {
          DEFAULT: "#5B6A76",
        },
      },
      fontFamily: {
        display: ["Newsreader", "Georgia", "serif"],
        body: ["Geist", "system-ui", "sans-serif"],
        mono: ["Geist Mono", "ui-monospace", "monospace"],
      },
    },
  },
  plugins: [],
}

