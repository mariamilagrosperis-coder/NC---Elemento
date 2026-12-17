import type { Config } from "tailwindcss";
export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Rojo corporativo: valor de referencia. Reemplazar por el código oficial del manual de marca.
        brand: { 50: "#fdf2f2", 100: "#fbe0e0", 200: "#f6bcbc", 500: "#d71920", 600: "#c1121f", 700: "#9e0e19", 800: "#7f0d16" },
      },
      fontFamily: { sans: ["Inter", "Segoe UI", "system-ui", "sans-serif"] },
    },
  },
  plugins: [],
} satisfies Config;
