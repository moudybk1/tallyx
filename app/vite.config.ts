import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import preact from '@preact/preset-vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Builds a single self-contained HTML file (fonts inlined) ready for X Layer DeWEB (TapeKit)
// The fonts are inlined into the page, so their licence has to travel inside it too (SIL OFL 1.1, section 2).
const fontLicence = (): Plugin => ({
  name: 'tally-font-licence',
  apply: 'build',
  transformIndexHtml: (html) =>
    html.replace('<head>', `<head>\n<!--\n${readFileSync(new URL('./src/fonts/OFL.txt', import.meta.url), 'utf8').replace(/--/g, '- -')}\n-->`),
});

export default defineConfig({
  plugins: [preact(), viteSingleFile(), fontLicence()],
  build: {
    target: 'es2022',
    minify: 'esbuild',
    cssCodeSplit: false,
    assetsInlineLimit: 100000000,
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
});
