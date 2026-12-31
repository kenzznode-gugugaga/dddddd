import { defineConfig } from 'vite';

// Base path is './' for local dev/preview so the sandbox preview works.
// The GitHub Actions workflow sets VITE_BASE=/dddddd/ for GitHub Pages.
const base = process.env.VITE_BASE || './';

export default defineConfig({
  base,
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: false,
    allowedHosts: true,
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    allowedHosts: true,
  },
  build: {
    target: 'es2020',
    outDir: 'dist',
    assetsDir: 'assets',
    chunkSizeWarningLimit: 2500,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
        },
      },
    },
  },
});
