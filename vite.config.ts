import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import fs from 'fs';
import { defineConfig, Plugin } from 'vite';

function saveInitialDataPlugin(): Plugin {
  return {
    name: 'save-initial-data-plugin',
    configureServer(server) {
      server.middlewares.use('/api/save-initial-data', (req, res) => {
        if (req.method === 'POST') {
          let body = '';
          req.on('data', (chunk) => {
            body += chunk.toString();
          });
          req.on('end', () => {
            try {
              const data = JSON.parse(body);
              const { fields, rekapConfigs, records, registers, users } = data;

              const targetPath = path.resolve(__dirname, 'src/data/initialData.ts');

              const fileContent = `import { Register, RegisterField, RecordItem, RekapColumnConfig, User } from '../types';

export const INITIAL_USERS: User[] = ${JSON.stringify(users || [], null, 2)};

export const INITIAL_REGISTERS: Register[] = ${JSON.stringify(registers || [], null, 2)};

export const INITIAL_FIELDS: RegisterField[] = ${JSON.stringify(fields || [], null, 2)};

export const INITIAL_RECORDS: RecordItem[] = ${JSON.stringify(records || [], null, 2)};

export const INITIAL_REKAP_CONFIGS: RekapColumnConfig[] = ${JSON.stringify(rekapConfigs || [], null, 2)};
`;

              fs.writeFileSync(targetPath, fileContent, 'utf-8');

              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/json');
              res.end(
                JSON.stringify({
                  success: true,
                  message: 'Source code initialData.ts berhasil diperbarui!',
                })
              );
            } catch (err: any) {
              console.error('Failed to update initialData.ts:', err);
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: false, error: err.message }));
            }
          });
        } else {
          res.statusCode = 405;
          res.end('Method Not Allowed');
        }
      });
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), saveInitialDataPlugin()],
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
