import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// base "./" + HashRouter = works under any GitHub Pages path (https://<user>.github.io/<repo>/)
export default defineConfig({
  base: "./",
  plugins: [react()],
});
