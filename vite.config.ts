import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset paths, so the build also works under a sub-folder (GitHub Pages).
  base: './',
  plugins: [react()],
  server: { port: 5173, strictPort: true },
});
