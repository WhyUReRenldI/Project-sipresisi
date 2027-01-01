import express from 'express';
import path from 'path';
import { config as loadEnv } from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { createAdminUsersRouter } from './server/adminUsers';

// Hanya untuk pengembangan lokal; di container variabelnya sudah tersedia.
loadEnv({ path: ['.env.local', '.env'], quiet: true });

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  // Data register ditulis langsung ke Supabase oleh browser dan dijaga RLS.
  // Server hanya mengurus akun, karena itu butuh service key yang TIDAK BOLEH
  // sampai ke browser (jangan beri awalan VITE_, jangan tulis ke env.js).
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!serviceKey) console.warn('SUPABASE_SERVICE_ROLE_KEY belum diisi: pengelolaan user nonaktif.');
  app.use(
    '/api/admin/users',
    createAdminUsersRouter({
      url: process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '',
      serviceKey,
    })
  );

  app.use(express.json({ limit: '50mb' }));

  // Vite Middleware in Dev, Static serving in Production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
