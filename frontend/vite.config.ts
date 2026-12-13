import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The dev server forwards API calls, so the browser sees one origin and the API needs no CORS.
const API_ORIGIN = "http://localhost:3000";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/api": API_ORIGIN,
      "/health": API_ORIGIN,
    },
  },
});
