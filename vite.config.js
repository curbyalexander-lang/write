import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig(({ mode }) => ({
  // Relative paths work under https://<user>.github.io/<repository>/.
  base: './',
  plugins: mode === 'preview-file' ? [viteSingleFile()] : [],
  build: { outDir: mode === 'preview-file' ? 'dist-preview' : 'dist' },
}));
