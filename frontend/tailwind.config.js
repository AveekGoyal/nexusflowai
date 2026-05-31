/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./app/**/*.{js,jsx}",
    "./components/**/*.{js,jsx}",
    "./lib/**/*.{js,jsx}",
  ],
  theme: {
    screens: {
      tab: "768px",
      laptop: "1024px",
      desktop: "1280px",
      wide: "1536px",
    },
    extend: {},
  },
  plugins: [require("@tailwindcss/typography")],
};
