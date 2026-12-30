import { defineConfig } from 'vite';
import { iwsdkDev } from '@iwsdk/vite-plugin-dev';
// IWSDK dev plugin: Quest 2 IWER emulation on localhost + cached self-signed HTTPS.
// base './' so the production build works under the GitHub Pages subpath
// (https://jenochjones.github.io/RhythmatistVR2/) and from any static folder.
export default defineConfig({
  base: './',
  plugins: [iwsdkDev({ emulator: { device: 'metaQuest2' }, https: true, bundle: { fonts: ['roboto'] } })],
  server: { host: '0.0.0.0', port: 5173 },
  build: { target: 'es2022', chunkSizeWarningLimit: 2500 },
});
