import type { Config } from "tailwindcss";
export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
  paper: "#FAF6F0",   // Warm cream/parchment background
  ink: "#1E1916",     // Deep espresso text
  line: "#E5DDD0",    // Warm sand border
  sky: "#C25934",     // Rich terracotta primary accent (buttons, active dots, links)
  sky2: "#F8EAE3",    // Soft peach tint (MCP tool badges, subtle highlights)
  good: "#2E6F40",    // Forest sage (completed steps, match badges)
  warn: "#B45309",    // Warm amber (HITL pause dot, priority tags)
  bad: "#B91C1C",     // Warm crimson (stop/discard)
},
      fontFamily: { display: ["var(--font-display)", "sans-serif"], body: ["var(--font-body)", "sans-serif"] },
    },
  },
  plugins: [],
} satisfies Config;
