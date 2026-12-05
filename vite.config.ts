import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    build: { rollupOptions: { input: {
      institucional: path.resolve(__dirname, 'index.html'),
      evaluadores: path.resolve(__dirname, 'evaluadores.html'),
    },
      output: {
        // Las librerías cambian poco: en archivos aparte, el navegador las reutiliza
        // de su caché aunque publiquemos una versión nueva de SIGUE (software verde).
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react';
          if (id.includes('node_modules/@supabase/')) return 'supabase';
          if (id.includes('node_modules/@clerk/')) return 'clerk';
          return undefined;
        },
      },
    } },
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
