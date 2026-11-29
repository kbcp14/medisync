import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const route = (name, port) => ({
  [`/api/${name}`]: {
    target: `http://localhost:${port}`,
    changeOrigin: true,
    rewrite: (p) => p.replace(`/api/${name}`, ""),
  },
});

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      ...route("patient", 8001),
      ...route("doctor", 8002),
      ...route("appointment", 8003),
      ...route("billing", 8004),
    },
  },
});