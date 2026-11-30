import { defineConfig } from 'vite';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const OG_PATH = fileURLToPath(new URL('./public/og-image.jpg', import.meta.url));
const JPEG_SIG = Buffer.from([0xff, 0xd8, 0xff]);

// Dev server only: lets the `/?og` page save the link-preview card it renders
// to public/og-image.jpg. Accepts a JPEG from this machine only; never part of
// the production build.
function saveOgImage() {
  return {
    name: 'shhnake-save-og-image',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__save-og', (req, res) => {
        const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
        if (req.method !== 'POST' || !local) { res.statusCode = 403; res.end(); return; }
        const chunks = [];
        let size = 0;
        req.on('data', (c) => { size += c.length; if (size <= 8e6) chunks.push(c); });
        req.on('end', () => {
          const buf = Buffer.concat(chunks);
          if (size > 8e6 || !buf.subarray(0, 3).equals(JPEG_SIG)) { res.statusCode = 400; res.end('expected a JPEG'); return; }
          writeFileSync(OG_PATH, buf);
          res.end(`saved public/og-image.jpg (${buf.length} bytes)`);
        });
      });
    },
  };
}

// base must stay '/' so the manifest's absolute start_url/scope resolve.
export default defineConfig({
  base: '/',
  build: { outDir: 'dist', chunkSizeWarningLimit: 900 },
  server: { host: true },
  plugins: [saveOgImage()],
});
