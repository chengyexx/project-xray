import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeProject } from './module-grouper.mjs';
import { analyzeChanges, getRecentCommits } from './git-diff.mjs';
import { translateModuleChange } from './ai-translator.mjs';
import { getDemoAnalysis } from './demo-data.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(PROJECT_ROOT, 'dist');
const PORT = Number(process.env.PORT || 4321);

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

// SSE clients for live watch notifications
const sseClients = new Set();
let activeWatcher = null;
let watchedPath = null;
let debounceTimer = null;

function broadcast(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

function setupWatcher(repoPath) {
  const abs = path.resolve(repoPath);
  if (watchedPath === abs && activeWatcher) return;
  if (activeWatcher) {
    try {
      activeWatcher.close();
    } catch {}
    activeWatcher = null;
  }
  watchedPath = abs;

  try {
    activeWatcher = fs.watch(abs, { recursive: true }, (_eventType, filename) => {
      if (!filename) return;
      const norm = filename.replace(/\\/g, '/');
      if (
        norm.includes('node_modules/') ||
        norm.includes('.git/') ||
        norm.includes('dist/') ||
        norm.includes('.next/')
      ) {
        return;
      }
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        broadcast('repo-changed', { repoPath: abs, file: norm, at: Date.now() });
      }, 700);
    });
  } catch {
    // Non-fatal if recursive watch isn't supported on a path
  }
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, defaultPath: PROJECT_ROOT });
});

app.get('/api/demo', (_req, res) => {
  res.json(getDemoAnalysis());
});

app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();
  sseClients.add(res);
  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
  req.on('close', () => {
    sseClients.delete(res);
  });
});

app.post('/api/analyze', async (req, res) => {
  try {
    const requestedPath = (req.body?.repoPath || PROJECT_ROOT).trim();
    const mode = req.body?.mode === 'commit' ? 'commit' : 'working';
    const commit = req.body?.commit || 'HEAD';

    const abs = path.resolve(requestedPath);
    const stat = await fsp.stat(abs).catch(() => null);
    if (!stat || !stat.isDirectory()) {
      return res.status(400).json({ error: `找不到有效目录：${abs}` });
    }

    const skeleton = await analyzeProject(abs);
    const [changes, commits] = await Promise.all([
      analyzeChanges(skeleton, { mode, commit }),
      getRecentCommits(abs, 15),
    ]);

    setupWatcher(abs);

    // Strip heavy full fileNodes AST details before sending to client
    const { fileNodes: _omitted, ...lightSkeleton } = skeleton;
    res.json({
      skeleton: lightSkeleton,
      changes,
      commits,
    });
  } catch (err) {
    res.status(500).json({ error: err?.message || '分析项目时出现未知错误' });
  }
});

app.post('/api/translate', async (req, res) => {
  try {
    const { moduleChange, config } = req.body || {};
    if (!moduleChange) {
      return res.status(400).json({ error: '缺少 moduleChange 参数' });
    }
    const result = await translateModuleChange(moduleChange, config);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err?.message || 'AI 翻译失败' });
  }
});

app.post('/api/file-preview', async (req, res) => {
  try {
    const { repoPath, filePath } = req.body || {};
    if (!repoPath || !filePath) {
      return res.status(400).json({ error: '缺少 repoPath 或 filePath' });
    }
    const root = path.resolve(repoPath);
    const target = path.resolve(root, filePath);
    if (!target.startsWith(root + path.sep)) {
      return res.status(403).json({ error: '非法文件路径' });
    }
    const text = await fsp.readFile(target, 'utf8');
    const lines = text.split(/\r?\n/);
    const truncated = lines.length > 140;
    res.json({
      filePath,
      totalLines: lines.length,
      truncated,
      content: lines.slice(0, 140).join('\n'),
    });
  } catch (err) {
    res.status(404).json({ error: err?.message || '无法读取文件' });
  }
});

// Serve built frontend if dist/ exists
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`Project X-Ray server listening on http://localhost:${PORT}`);
});
