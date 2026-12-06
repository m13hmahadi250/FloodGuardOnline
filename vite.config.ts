// Configure the development server, React and CSS compilation, and local asset handling for the production build.
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('.', import.meta.url));
import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import { validateDeploymentEnvironment } from './scripts/check-deployment.mjs';

export default defineConfig(({ command, mode }) => {
  if (command === 'build') validateDeploymentEnvironment({ ...loadEnv(mode, root, ''), ...process.env });
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(root, 'dist');
          const srcAssets = path.resolve(root, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    resolve: {
      alias: [{ find: /^three$/, replacement: path.join(root, 'node_modules/three/src/Three.js') }, { find: '@', replacement: root }],
    },
    build: {
      assetsDir: 'build',
      // Modern WebGL2 browsers; runtime capability checks handle optional effects.
      target: ['chrome111', 'edge111', 'firefox114', 'safari16.4'],
      rolldownOptions: { output: { codeSplitting: { groups: [
        { name: 'three-shaders', test: /three\/src\/renderers\/shaders\//, priority: 4 },
        { name: 'three-renderer', test: /three\/src\/renderers\//, priority: 3 },
        { name: 'three-core', test: /three\/src\//, priority: 2 },
        { name: 'react-runtime', test: /node_modules\/(react|react-dom|scheduler)\// },
      ] } } },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
