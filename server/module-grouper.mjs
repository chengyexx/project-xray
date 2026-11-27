import fs from 'node:fs/promises';
import path from 'node:path';
import ts from 'typescript';
import { parseSource } from './ast-parser.mjs';

const IGNORE_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.next',
  '.nuxt',
  '.svelte-kit',
  'coverage',
  '.cache',
  'out',
  '.turbo',
  '.vite',
  '.output',
]);

const CODE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue']);
const RESOLVE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.json'];

export function toPosix(p) {
  return p.split(path.sep).join('/');
}

async function readJsonSafe(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = ts.parseConfigFileTextToJson(filePath, raw);
    return parsed.config || null;
  } catch {
    return null;
  }
}

async function loadPathAliases(repoRoot) {
  for (const name of ['tsconfig.json', 'tsconfig.app.json', 'jsconfig.json']) {
    const cfg = await readJsonSafe(path.join(repoRoot, name));
    if (cfg?.compilerOptions) {
      const baseUrl = cfg.compilerOptions.baseUrl || '.';
      const paths = cfg.compilerOptions.paths || {};
      return { baseUrl, paths };
    }
  }
  return { baseUrl: '.', paths: {} };
}

async function collectFiles(dirPath, repoRoot, out = []) {
  const entries = await fs.readdir(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.') && entry.name !== '.xray.json') continue;
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      await collectFiles(full, repoRoot, out);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (CODE_EXTENSIONS.has(ext)) {
        out.push(toPosix(path.relative(repoRoot, full)));
      }
    }
  }
  return out;
}

/**
 * Resolve an import specifier to a relative posix file path inside the repo, or null if external.
 */
export function resolveImport(fromFile, specifier, fileSet, aliases) {
  const candidates = [];

  if (specifier.startsWith('.')) {
    const fromDir = path.posix.dirname(fromFile);
    candidates.push(path.posix.normalize(path.posix.join(fromDir, specifier)));
  } else if (aliases?.paths) {
    for (const [pattern, targets] of Object.entries(aliases.paths)) {
      if (!Array.isArray(targets) || !targets.length) continue;
      if (pattern.endsWith('/*')) {
        const prefix = pattern.slice(0, -1);
        if (specifier.startsWith(prefix)) {
          const rest = specifier.slice(prefix.length);
          for (const t of targets) {
            const targetBase = t.endsWith('/*') ? t.slice(0, -1) : t;
            candidates.push(path.posix.normalize(path.posix.join(aliases.baseUrl || '.', targetBase + rest)));
          }
        }
      } else if (specifier === pattern) {
        for (const t of targets) {
          candidates.push(path.posix.normalize(path.posix.join(aliases.baseUrl || '.', t)));
        }
      }
    }
  }

  for (const cand of candidates) {
    const clean = cand.replace(/^\.\//, '');
    if (fileSet.has(clean)) return clean;

    // Handle TS ESM imports ending with .js pointing to .ts/.tsx
    if (clean.endsWith('.js') || clean.endsWith('.jsx')) {
      const stem = clean.replace(/\.(js|jsx)$/, '');
      for (const ext of RESOLVE_EXTENSIONS) {
        if (fileSet.has(stem + ext)) return stem + ext;
      }
    }

    for (const ext of RESOLVE_EXTENSIONS) {
      if (fileSet.has(clean + ext)) return clean + ext;
    }
    for (const ext of RESOLVE_EXTENSIONS) {
      if (fileSet.has(`${clean}/index${ext}`)) return `${clean}/index${ext}`;
    }
  }

  return null;
}

const ROLE_BUCKETS = [
  {
    id: 'pages',
    name: '页面与路由',
    subtitle: 'Pages & Routes',
    category: 'ui',
    description: '用户直接看到的页面视图、路由入口与页面级容器',
    match: /(^|\/)(pages?|views?|routes?|screens?|app|panel|dashboard|frontend|web)\//i,
  },
  {
    id: 'components',
    name: '界面组件',
    subtitle: 'UI Components',
    category: 'ui',
    description: '可复用的按钮、卡片、弹窗、画布等界面积木',
    match: /(^|\/)(components?|ui|widgets?|layouts?|modals?)\//i,
  },
  {
    id: 'state',
    name: '状态与交互逻辑',
    subtitle: 'Hooks & State',
    category: 'logic',
    description: '管理数据状态、表单交互、业务流程的 Hooks 与 Store',
    match: /(^|\/)(hooks?|composables?|stores?|state|contexts?|redux|zustand)\//i,
  },
  {
    id: 'tools',
    name: '工具与技能扩展',
    subtitle: 'Tools & Plugins',
    category: 'logic',
    description: 'Agent 工具集、插件能力或独立扩展命令',
    match: /(^|\/)(tools?|plugins?|skills?|extensions?)\//i,
  },
  {
    id: 'services',
    name: '接口与数据服务',
    subtitle: 'API & Services',
    category: 'data',
    description: '负责请求后端接口、数据拉取、SDK 封装与外部通信',
    match: /(^|\/)(api|services?|clients?|requests?|fetchers?|sdk|graphql)\//i,
  },
  {
    id: 'server',
    name: '服务端与接口处理',
    subtitle: 'Server & Controllers',
    category: 'backend',
    description: '后端路由、业务控制器、中间件与本地分析引擎',
    match: /(^|\/)(server|backend|controllers?|middlewares?|handlers?|workers?|jobs?)\//i,
  },
  {
    id: 'models',
    name: '数据结构与类型',
    subtitle: 'Models & Types',
    category: 'data',
    description: '定义系统的数据格式、接口协议、校验规则与领域模型',
    match: /(^|\/)(types?|models?|schemas?|entities?|interfaces?|constants?|memory|data)\//i,
  },
  {
    id: 'utils',
    name: '公共工具与底座',
    subtitle: 'Utils & Helpers',
    category: 'infra',
    description: '通用的格式化、解析器、日志与跨模块辅助函数',
    match: /(^|\/)(utils?|lib|helpers?|shared|common)\//i,
  },
  {
    id: 'tests',
    name: '测试与校验',
    subtitle: 'Tests',
    category: 'test',
    description: '自动化测试用例与行为校验脚本',
    match: /(^|\/)(tests?|__tests__|specs?|e2e)\/|\.(test|spec)\.[jt]sx?$/i,
  },
];

/**
 * Assign a file path to a human-friendly Skeleton Module (积木).
 * Supports feature folders (src/features/X, src/modules/X, packages/X) and role buckets.
 */
export function assignModule(relFile) {
  const posix = toPosix(relFile);

  // Test files stay grouped cleanly in tests
  if (/(^|\/)(tests?|__tests__|specs?|e2e)\/|\.(test|spec)\.[jt]sx?$/i.test(posix)) {
    return {
      id: 'tests',
      name: '测试与校验',
      subtitle: 'Tests',
      category: 'test',
      description: '自动化测试用例与行为校验脚本',
    };
  }

  // Feature-first modules: src/features/<name>/... or src/modules/<name>/... or packages/<name>/...
  const featMatch = posix.match(/(?:^|\/)(?:src\/)?(features|modules|domains|packages)\/([^/]+)\//i);
  if (featMatch) {
    const featureName = featMatch[2];
    const pretty = featureName.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    return {
      id: `feature:${featureName}`,
      name: `${pretty} 业务模块`,
      subtitle: `${featMatch[1]}/${featureName}`,
      category: 'feature',
      description: `围绕「${pretty}」业务功能的独立页面、逻辑与数据封装`,
    };
  }

  // Split nested subsystems inside core/server/backend (e.g. core/memory/* -> Core · Memory)
  const parts = posix.split('/');
  if (parts.length >= 3 && /^(core|server|backend|engine)$/i.test(parts[0])) {
    const sub = parts[1];
    const prettySub = sub.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    return {
      id: `sub:${parts[0]}/${sub}`,
      name: `${parts[0]} · ${prettySub}`,
      subtitle: `${parts[0]}/${sub}`,
      category: /^(memory|data|db|store|models?)$/i.test(sub) ? 'data' : 'logic',
      description: `位于 ${parts[0]}/${sub}/ 的独立子系统能力`,
    };
  }

  // Role-based layers
  for (const bucket of ROLE_BUCKETS) {
    if (bucket.id === 'tests') continue;
    if (bucket.match.test(posix)) {
      return {
        id: bucket.id,
        name: bucket.name,
        subtitle: bucket.subtitle,
        category: bucket.category,
        description: bucket.description,
      };
    }
  }

  // Top-level directory fallback (other than src/)
  if (parts.length >= 2 && parts[0] !== 'src') {
    const folder = parts[0];
    return {
      id: `dir:${folder}`,
      name: `${folder} 核心模块`,
      subtitle: folder,
      category: 'logic',
      description: `位于 ${folder}/ 目录下的核心功能文件`,
    };
  }

  return {
    id: 'entry',
    name: '应用入口与骨架配置',
    subtitle: 'App Entry & Config',
    category: 'entry',
    description: '应用的启动入口、顶层装配容器与全局配置',
  };
}

/**
 * Scan a local JS/TS repository and build its Module Skeleton + File Dependency Graph.
 */
export async function analyzeProject(repoRoot) {
  const absRoot = path.resolve(repoRoot);
  const pkgJson = await readJsonSafe(path.join(absRoot, 'package.json'));
  const aliases = await loadPathAliases(absRoot);
  const files = await collectFiles(absRoot, absRoot);
  const fileSet = new Set(files);

  const fileNodes = new Map();
  const moduleMap = new Map();

  for (const rel of files) {
    let text = '';
    try {
      text = await fs.readFile(path.join(absRoot, rel), 'utf8');
    } catch {
      continue;
    }
    const parsed = parseSource(text, rel);
    const modMeta = assignModule(rel);

    const resolvedDeps = [];
    const externalDeps = [];
    for (const imp of parsed.imports) {
      const target = resolveImport(rel, imp.specifier, fileSet, aliases);
      if (target && target !== rel) {
        resolvedDeps.push({ target, kind: imp.kind, importedNames: imp.importedNames });
      } else if (!imp.specifier.startsWith('.')) {
        const pkgName = imp.specifier.startsWith('@')
          ? imp.specifier.split('/').slice(0, 2).join('/')
          : imp.specifier.split('/')[0];
        if (!externalDeps.includes(pkgName)) externalDeps.push(pkgName);
      }
    }

    fileNodes.set(rel, {
      path: rel,
      moduleId: modMeta.id,
      ...parsed,
      resolvedDeps,
      externalDeps,
    });

    if (!moduleMap.has(modMeta.id)) {
      moduleMap.set(modMeta.id, {
        ...modMeta,
        files: [],
        entities: [],
        capabilities: new Set(),
        externalDeps: new Set(),
        lineCount: 0,
      });
    }
    const mod = moduleMap.get(modMeta.id);
    mod.files.push(rel);
    mod.lineCount += parsed.lineCount;
    for (const ent of parsed.entities) {
      if (ent.exported || ent.kind === 'route' || ent.kind === 'component' || ent.kind === 'hook') {
        mod.entities.push({ ...ent, file: rel });
      }
    }
    for (const cap of parsed.capabilities) mod.capabilities.add(cap);
    for (const ext of externalDeps) mod.externalDeps.add(ext);
  }

  // Build module-to-module edges
  const edgeMap = new Map();
  for (const [fromFile, fNode] of fileNodes.entries()) {
    for (const dep of fNode.resolvedDeps) {
      const targetNode = fileNodes.get(dep.target);
      if (!targetNode || targetNode.moduleId === fNode.moduleId) continue;
      const edgeKey = `${fNode.moduleId}->${targetNode.moduleId}`;
      if (!edgeMap.has(edgeKey)) {
        edgeMap.set(edgeKey, {
          id: edgeKey,
          source: fNode.moduleId,
          target: targetNode.moduleId,
          weight: 0,
          fileLinks: [],
        });
      }
      const edge = edgeMap.get(edgeKey);
      edge.weight += 1;
      if (edge.fileLinks.length < 10) {
        edge.fileLinks.push({ from: fromFile, to: dep.target });
      }
    }
  }

  const edges = [...edgeMap.values()];
  const inDegree = new Map();
  const outDegree = new Map();
  for (const e of edges) {
    outDegree.set(e.source, (outDegree.get(e.source) || 0) + 1);
    inDegree.set(e.target, (inDegree.get(e.target) || 0) + 1);
  }

  const modules = [...moduleMap.values()].map((m) => {
    const caps = [...m.capabilities];
    const exts = [...m.externalDeps].slice(0, 8);
    const routes = m.entities.filter((e) => e.kind === 'route');
    const components = m.entities.filter((e) => e.kind === 'component');
    const hooks = m.entities.filter((e) => e.kind === 'hook');
    const functions = m.entities.filter((e) => e.kind === 'function' || e.kind === 'class');

    const roleHighlights = [];
    if (components.length) roleHighlights.push(`${components.length} 个界面组件`);
    if (hooks.length) roleHighlights.push(`${hooks.length} 个交互 Hook`);
    if (routes.length) roleHighlights.push(`${routes.length} 个接口路由`);
    if (functions.length) roleHighlights.push(`${functions.length} 个业务函数/类`);

    return {
      id: m.id,
      name: m.name,
      subtitle: m.subtitle,
      category: m.category,
      description: m.description,
      fileCount: m.files.length,
      files: m.files.sort(),
      lineCount: m.lineCount,
      inDegree: inDegree.get(m.id) || 0,
      outDegree: outDegree.get(m.id) || 0,
      roleSummary: roleHighlights.length ? `包含 ${roleHighlights.join('、')}` : m.description,
      capabilities: caps,
      externalDeps: exts,
      entities: m.entities.slice(0, 30),
    };
  });

  return {
    projectName: pkgJson?.name || path.basename(absRoot),
    repoRoot: absRoot,
    totalFiles: files.length,
    totalModules: modules.length,
    modules,
    edges,
    fileNodes: Object.fromEntries(fileNodes),
  };
}
