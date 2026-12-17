import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  optimizeDeps: {
    exclude: ['replicad-opencascadejs', 'eecircuit-engine'],
    include: ['three', 'esptool-js', 'replicad'],
  },
  worker: {
    format: 'es',
  },
  server: {
    port: Number(process.env.BENCHPASS_WEB_PORT ?? 5173),
    proxy: {
      '/api': `http://localhost:${process.env.BENCHPASS_API_PORT ?? '4000'}`,
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom'],
        },
      },
    },
  },
});
