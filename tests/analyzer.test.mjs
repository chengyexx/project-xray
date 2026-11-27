import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { parseSource } from '../server/ast-parser.mjs';
import { analyzeProject } from '../server/module-grouper.mjs';
import { analyzeChanges } from '../server/git-diff.mjs';

const execFileAsync = promisify(execFile);

async function git(cwd, args) {
  await execFileAsync('git', args, { cwd, windowsHide: true });
}

describe('AST Parser', () => {
  it('extracts React components, hooks, routes, and imports', () => {
    const sample = `
      import { useState } from 'react';
      import { fetchUser } from '../services/userApi';

      export function useAuth(autoPoll: boolean) {
        const [user, setUser] = useState(null);
        return { user, setUser };
      }

      export const ProfileCard = ({ name, vip }: { name: string; vip: boolean }) => {
        return <div>{name}</div>;
      };
    `;
    const parsed = parseSource(sample, 'src/hooks/useAuth.tsx');
    assert.equal(parsed.imports.length, 2);
    const hook = parsed.entities.find((e) => e.name === 'useAuth');
    assert.ok(hook);
    assert.equal(hook.kind, 'hook');
    assert.deepEqual(hook.params, ['autoPoll']);

    const comp = parsed.entities.find((e) => e.name === 'ProfileCard');
    assert.ok(comp);
    assert.equal(comp.kind, 'component');
    assert.deepEqual(comp.params, ['name', 'vip']);
  });

  it('extracts Express routes and Vue SFC scripts', () => {
    const serverCode = `
      import express from 'express';
      const app = express();
      app.get('/api/orders', (_req, res) => res.json([]));
      app.post('/api/orders', (_req, res) => res.json({ ok: true }));
    `;
    const serverParsed = parseSource(serverCode, 'server/app.ts');
    const routes = serverParsed.entities.filter((e) => e.kind === 'route').map((e) => e.name);
    assert.deepEqual(routes, ['GET /api/orders', 'POST /api/orders']);

    const vueCode = `
      <template><div>Hi</div></template>
      <script setup lang="ts">
      import { ref } from 'vue';
      export function formatPrice(val: number) { return val.toFixed(2); }
      </script>
    `;
    const vueParsed = parseSource(vueCode, 'src/components/PriceTag.vue');
    assert.ok(vueParsed.entities.some((e) => e.name === 'formatPrice'));
  });
});

describe('Module Grouper & Git Before/After Change Analysis', () => {
  it('detects module-level before/after entity changes and upstream blast radius', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'xray-test-'));
    try {
      await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
      await fs.mkdir(path.join(tmpDir, 'src/hooks'), { recursive: true });
      await fs.mkdir(path.join(tmpDir, 'src/services'), { recursive: true });

      await fs.writeFile(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ name: 'mini-shop', version: '1.0.0' })
      );
      await fs.writeFile(
        path.join(tmpDir, 'src/services/authApi.ts'),
        `export async function login(email: string) { return { ok: true, email }; }\n`
      );
      await fs.writeFile(
        path.join(tmpDir, 'src/hooks/useAuth.ts'),
        `import { login } from '../services/authApi';\nexport function useAuth() { return { login }; }\n`
      );
      await fs.writeFile(
        path.join(tmpDir, 'src/pages/LoginPage.tsx'),
        `import { useAuth } from '../hooks/useAuth';\nexport function LoginPage() { const a = useAuth(); return <main />; }\n`
      );

      await git(tmpDir, ['init']);
      await git(tmpDir, ['config', 'user.email', 'test@example.com']);
      await git(tmpDir, ['config', 'user.name', 'Test']);
      await git(tmpDir, ['add', '.']);
      await git(tmpDir, ['commit', '-m', 'init']);

      // Simulate an AI coding turn: add QR login to service + update useAuth param, without touching LoginPage
      await fs.writeFile(
        path.join(tmpDir, 'src/services/authApi.ts'),
        `export async function login(email: string) { return { ok: true, email }; }\nexport async function createQrSession() { return { ticket: '123' }; }\n`
      );
      await fs.writeFile(
        path.join(tmpDir, 'src/hooks/useAuth.ts'),
        `import { login, createQrSession } from '../services/authApi';\nexport function useAuth(enableQr: boolean) { return { login, createQrSession, enableQr }; }\n`
      );

      const skeleton = await analyzeProject(tmpDir);
      assert.equal(skeleton.projectName, 'mini-shop');
      assert.ok(skeleton.modules.some((m) => m.id === 'pages'));
      assert.ok(skeleton.modules.some((m) => m.id === 'state'));
      assert.ok(skeleton.modules.some((m) => m.id === 'services'));

      const report = await analyzeChanges(skeleton, { mode: 'working' });
      assert.equal(report.gitAvailable, true);
      assert.equal(report.changedFileCount, 2);
      assert.ok(report.changedModules.services, 'services module should be marked changed');
      assert.ok(report.changedModules.state, 'state module should be marked changed');
      assert.ok(report.impactedModuleIds.includes('pages'), 'pages module should be flagged as upstream impacted');

      assert.ok(
        report.changedModules.services.entitiesDelta.added.some((e) => e.name === 'createQrSession'),
        'should detect added createQrSession function'
      );
      assert.ok(
        report.changedModules.state.entitiesDelta.modified.some((e) => e.name === 'useAuth' && e.paramChanged),
        'should detect useAuth parameter change'
      );
      assert.match(report.changedModules.state.beforeSummary, /改前/);
      assert.match(report.changedModules.state.afterSummary, /改后/);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('analyzes project-xray repository itself cleanly', async () => {
    const root = path.resolve(import.meta.dirname, '..');
    const skeleton = await analyzeProject(root);
    assert.equal(skeleton.projectName, 'project-xray');
    assert.ok(skeleton.totalModules >= 3);
    assert.ok(skeleton.totalFiles >= 8);
  });
});
