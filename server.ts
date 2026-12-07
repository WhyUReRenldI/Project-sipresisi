import express from 'express';
import path from 'path';
import fs from 'fs';
import { createServer as createViteServer } from 'vite';

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '50mb' }));

  // API Endpoint: Save current state permanently into src/data/initialData.ts
  app.post('/api/save-initial-data', async (req, res) => {
    try {
      const { users, registers, fields, records, rekapConfigs } = req.body;

      if (!registers || !records) {
        return res.status(400).json({ success: false, message: 'Invalid payload.' });
      }

      const filePath = path.join(process.cwd(), 'src', 'data', 'initialData.ts');

      const fileContent = `import { Register, RegisterField, RecordItem, RekapColumnConfig, User } from '../types';

export const INITIAL_USERS: User[] = ${JSON.stringify(users || [], null, 2)};

export const INITIAL_REGISTERS: Register[] = ${JSON.stringify(registers || [], null, 2)};

export const INITIAL_FIELDS: RegisterField[] = ${JSON.stringify(fields || [], null, 2)};

export const INITIAL_RECORDS: RecordItem[] = ${JSON.stringify(records || [], null, 2)};

export const INITIAL_REKAP_CONFIGS: RekapColumnConfig[] = ${JSON.stringify(rekapConfigs || [], null, 2)};
`;

      fs.writeFileSync(filePath, fileContent, 'utf-8');

      console.log('✓ Successfully synced current app state to src/data/initialData.ts');
      return res.json({
        success: true,
        message: '✓ Berhasil menyimpan seluruh data & susunan kolom B1–R37 langsung ke KODE SUMBER APLIKASI (initialData.ts)! Data ini akan otomatis tersinkron saat di-publish.',
      });
    } catch (err: any) {
      console.error('Error in /api/save-initial-data:', err);
      return res.status(500).json({ success: false, message: err?.message || 'Server error saving data.' });
    }
  });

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
