import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import { parseSource } from './ast-parser.mjs';
import { assignModule, toPosix } from './module-grouper.mjs';

const execFileAsync = promisify(execFile);
const EMPTY_TREE_SHA = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
const CODE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs|vue)$/i;

async function runGit(repoRoot, args) {
  const { stdout } = await execFileAsync('git', args, {
    cwd: repoRoot,
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
  });
  return stdout;
}

export async function isGitRepo(repoRoot) {
  try {
    const out = await runGit(repoRoot, ['rev-parse', '--is-inside-work-tree']);
    return out.trim() === 'true';
  } catch {
    return false;
  }
}

export async function getRecentCommits(repoRoot, limit = 15) {
  if (!(await isGitRepo(repoRoot))) return [];
  try {
    const out = await runGit(repoRoot, [
      'log',
      `-n`,
      String(limit),
      '--pretty=format:%H%x1f%h%x1f%s%x1f%an%x1f%ar',
    ]);
    return out
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => {
        const [hash, shortHash, subject, author, relativeDate] = line.split('\x1f');
        return { hash, shortHash, subject, author, relativeDate };
      });
  } catch {
    return [];
  }
}

async function readGitBlob(repoRoot, ref, relFile) {
  try {
    return await runGit(repoRoot, ['show', `${ref}:${relFile}`]);
  } catch {
    return '';
  }
}

async function hasHead(repoRoot) {
  try {
    await runGit(repoRoot, ['rev-parse', '--verify', 'HEAD']);
    return true;
  } catch {
    return false;
  }
}

function parsePorcelainStatus(raw) {
  const changes = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line || line.length < 4) continue;
    const code = line.slice(0, 2);
    let filePath = line.slice(3).trim();
    if (filePath.startsWith('"') && filePath.endsWith('"')) {
      filePath = filePath.slice(1, -1);
    }
    if (filePath.includes(' -> ')) {
      filePath = filePath.split(' -> ').pop();
    }
    let status = 'modified';
    if (code.includes('?') || code.includes('A')) status = 'added';
    else if (code.includes('D')) status = 'deleted';
    else if (code.includes('R')) status = 'renamed';
    changes.push({ path: toPosix(filePath), status });
  }
  return changes;
}

function parseNameStatus(raw) {
  const changes = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split('\t');
    const code = parts[0][0];
    const filePath = toPosix(parts[parts.length - 1]);
    let status = 'modified';
    if (code === 'A') status = 'added';
    else if (code === 'D') status = 'deleted';
    else if (code === 'R') status = 'renamed';
    changes.push({ path: filePath, status });
  }
  return changes;
}

function diffEntities(beforeEntities, afterEntities, fileStatus) {
  const beforeMap = new Map(beforeEntities.map((e) => [`${e.kind}:${e.name}`, e]));
  const afterMap = new Map(afterEntities.map((e) => [`${e.kind}:${e.name}`, e]));

  const added = [];
  const removed = [];
  const modified = [];

  for (const [key, ent] of afterMap.entries()) {
    if (!beforeMap.has(key)) {
      added.push(ent);
    } else {
      const prev = beforeMap.get(key);
      const prevParams = (prev.params || []).join(',');
      const nextParams = (ent.params || []).join(',');
      if (prevParams !== nextParams || Math.abs((prev.lineSpan || 0) - (ent.lineSpan || 0)) >= 2) {
        modified.push({
          ...ent,
          beforeParams: prev.params || [],
          afterParams: ent.params || [],
          paramChanged: prevParams !== nextParams,
          deltaLines: (ent.lineSpan || 0) - (prev.lineSpan || 0),
        });
      }
    }
  }

  for (const [key, ent] of beforeMap.entries()) {
    if (!afterMap.has(key)) {
      removed.push(ent);
    }
  }

  // If file was modified inside an unnamed block / CSS / body without signature changes
  if (fileStatus === 'modified' && !added.length && !removed.length && !modified.length && afterEntities.length) {
    modified.push({
      ...afterEntities[0],
      beforeParams: afterEntities[0].params || [],
      afterParams: afterEntities[0].params || [],
      paramChanged: false,
      deltaLines: 0,
    });
  }

  return { added, removed, modified };
}

function entityLabel(ent) {
  const kindMap = {
    component: '界面组件',
    hook: 'Hook 逻辑',
    route: '接口路由',
    function: '功能函数',
    class: '核心类',
    type: '数据结构',
    const: '导出配置/常量',
  };
  return `${kindMap[ent.kind] || ent.kind}「${ent.name}」`;
}

/**
 * Compute BFS blast radius: upstream modules that directly or transitively depend on `moduleId`.
 */
function computeUpstreamImpact(moduleId, edges) {
  const reverseAdj = new Map();
  for (const e of edges) {
    if (!reverseAdj.has(e.target)) reverseAdj.set(e.target, []);
    reverseAdj.get(e.target).push(e.source);
  }

  const visited = new Map();
  const queue = [{ id: moduleId, hop: 0 }];
  while (queue.length) {
    const cur = queue.shift();
    const parents = reverseAdj.get(cur.id) || [];
    for (const p of parents) {
      if (p === moduleId || visited.has(p)) continue;
      visited.set(p, cur.hop + 1);
      if (cur.hop + 1 < 2) {
        queue.push({ id: p, hop: cur.hop + 1 });
      }
    }
  }

  return [...visited.entries()].map(([id, hop]) => ({ id, hop }));
}

function synthesizePlainLanguage({ mod, fileChanges, added, removed, modified, addedCaps, removedCaps, upstreamMods, newConnections, brokenConnections, modStatus }) {
  const beforeParts = [];
  const afterParts = [];
  const bullets = [];

  if (modStatus === 'added') {
    beforeParts.push(`在本次改动之前，项目中还没有「${mod.name}」这个积木。`);
    const topNames = added.slice(0, 4).map(entityLabel);
    afterParts.push(
      topNames.length
        ? `新增了「${mod.name}」，开始负责：${topNames.join('、')}，共包含 ${fileChanges.length} 个新文件。`
        : `新增了「${mod.name}」（包含 ${fileChanges.length} 个新文件），扩展了项目的模块骨架。`
    );
  } else if (modStatus === 'deleted') {
    beforeParts.push(`原本「${mod.name}」负责 ${removed.slice(0, 3).map(entityLabel).join('、') || mod.description}。`);
    afterParts.push(`本次改动后，该部分能力已被移除或合并到其他模块。`);
  } else {
    // Modified module
    const existingSamples = (mod?.entities || [])
      .filter((e) => !added.some((a) => a.name === e.name))
      .slice(0, 3)
      .map((e) => `「${e.name}」`);
    beforeParts.push(
      existingSamples.length
        ? `改前「${mod.name}」主要承担 ${existingSamples.join('、')} 等已有能力（${mod.roleSummary}）。`
        : `改前「${mod.name}」负责 ${mod.description}。`
    );

    const actions = [];
    if (added.length) actions.push(`新增了 ${added.slice(0, 3).map(entityLabel).join('、')}${added.length > 3 ? ` 等 ${added.length} 项` : ''}`);
    if (modified.length) {
      const paramChanges = modified.filter((m) => m.paramChanged);
      if (paramChanges.length) {
        actions.push(`调整了 ${paramChanges.slice(0, 2).map((m) => `「${m.name}」的入参/属性接口`).join('、')}`);
      } else {
        actions.push(`更新了 ${modified.slice(0, 2).map((m) => `「${m.name}」`).join('、')} 的内部实现`);
      }
    }
    if (removed.length) actions.push(`移除了 ${removed.slice(0, 2).map(entityLabel).join('、')}`);
    if (addedCaps.length) actions.push(`新接入了 ${addedCaps.join('、')}`);

    afterParts.push(
      actions.length
        ? `改后变化：${actions.join('；')}。`
        : `改后优化了该模块内部逻辑（共涉及 ${fileChanges.length} 个文件）。`
    );
  }

  for (const ent of added.slice(0, 4)) {
    const extra = ent.params?.length ? `（参数/字段：${ent.params.slice(0, 4).join(', ')}）` : '';
    bullets.push({ type: 'added', text: `新增 ${entityLabel(ent)}${extra}` });
  }
  for (const ent of modified.slice(0, 4)) {
    if (ent.paramChanged) {
      bullets.push({
        type: 'modified',
        text: `调整「${ent.name}」接口：[${ent.beforeParams.join(', ') || '无参数'}] → [${ent.afterParams.join(', ') || '无参数'}]`,
      });
    } else {
      bullets.push({ type: 'modified', text: `更新 ${entityLabel(ent)} 的内部逻辑` });
    }
  }
  for (const ent of removed.slice(0, 3)) {
    bullets.push({ type: 'removed', text: `移除 ${entityLabel(ent)}` });
  }
  for (const c of newConnections) {
    bullets.push({ type: 'edge-added', text: `新增跨模块依赖：开始调用「${c}」` });
  }
  for (const c of brokenConnections) {
    bullets.push({ type: 'edge-removed', text: `断开跨模块依赖：不再直接引用「${c}」` });
  }
  for (const cap of addedCaps) {
    bullets.push({ type: 'capability', text: `新增底层能力特征：${cap}` });
  }
  for (const cap of removedCaps) {
    bullets.push({ type: 'removed', text: `不再使用能力：${cap}` });
  }

  let riskLevel = 'low';
  if (removed.length > 0 || modified.some((m) => m.paramChanged) || upstreamMods.length >= 2 || newConnections.length > 0) {
    riskLevel = 'medium';
  }
  if ((removed.length > 0 || modified.some((m) => m.paramChanged)) && upstreamMods.length >= 2) {
    riskLevel = 'high';
  }

  const impactSummary = upstreamMods.length
    ? `该模块被 ${upstreamMods.map((u) => `「${u.name}」`).join('、')} 直接或间接使用；修改其接口或行为时，建议顺便检查上述页面/模块是否正常。`
    : '当前没有其他业务模块直接依赖该模块，改动影响范围相对局部可控。';

  return {
    beforeSummary: beforeParts.join(' '),
    afterSummary: afterParts.join(' '),
    bullets,
    impactSummary,
    riskLevel,
  };
}

/**
 * Analyze git changes (working tree vs HEAD, or a specific commit) and map them onto the Module Skeleton.
 */
export async function analyzeChanges(skeleton, options = {}) {
  const { mode = 'working', commit = 'HEAD' } = options;
  const repoRoot = skeleton.repoRoot;
  const gitAvailable = await isGitRepo(repoRoot);

  if (!gitAvailable) {
    return {
      gitAvailable: false,
      mode,
      label: '非 Git 仓库（仅展示项目静态骨架）',
      changedFileCount: 0,
      changedModules: {},
      impactedModuleIds: [],
      overallSummary: '当前目录尚未初始化 Git，已为你展示完整项目骨架。执行 git init 后即可对比每次改动的改前 vs 改后变化。',
    };
  }

  let baseRef = 'HEAD';
  let targetRef = null; // null = working tree on disk
  let rawChanges = [];
  let label = '当前工作区未提交改动 (Working Tree vs HEAD)';

  if (mode === 'commit' && commit) {
    targetRef = commit;
    try {
      await runGit(repoRoot, ['rev-parse', '--verify', `${commit}~1`]);
      baseRef = `${commit}~1`;
    } catch {
      baseRef = EMPTY_TREE_SHA;
    }
    const diffOut = await runGit(repoRoot, ['diff', '--name-status', baseRef, targetRef]);
    rawChanges = parseNameStatus(diffOut);
    label = `历史提交对比 (${commit.slice(0, 7)})`;
  } else {
    if (await hasHead(repoRoot)) {
      const statusOut = await runGit(repoRoot, ['status', '--porcelain', '-uall']);
      rawChanges = parsePorcelainStatus(statusOut);
    } else {
      const statusOut = await runGit(repoRoot, ['status', '--porcelain', '-uall']);
      rawChanges = parsePorcelainStatus(statusOut);
      baseRef = EMPTY_TREE_SHA;
    }
  }

  const codeChanges = rawChanges.filter((c) => CODE_EXT.test(c.path));
  const moduleBuckets = new Map();

  for (const ch of codeChanges) {
    const modMeta = assignModule(ch.path);
    const beforeText = ch.status === 'added' || baseRef === EMPTY_TREE_SHA ? '' : await readGitBlob(repoRoot, baseRef, ch.path);
    let afterText = '';
    if (ch.status !== 'deleted') {
      if (targetRef) {
        afterText = await readGitBlob(repoRoot, targetRef, ch.path);
      } else {
        try {
          afterText = await fs.readFile(path.join(repoRoot, ch.path), 'utf8');
        } catch {
          afterText = '';
        }
      }
    }

    const beforeAst = parseSource(beforeText, ch.path);
    const afterAst = parseSource(afterText, ch.path);
    const entityDiff = diffEntities(beforeAst.entities, afterAst.entities, ch.status);

    const beforeImports = new Set(beforeAst.imports.map((i) => i.specifier));
    const afterImports = new Set(afterAst.imports.map((i) => i.specifier));
    const addedImports = [...afterImports].filter((s) => !beforeImports.has(s));
    const removedImports = [...beforeImports].filter((s) => !afterImports.has(s));

    const beforeCaps = new Set(beforeAst.capabilities);
    const afterCaps = new Set(afterAst.capabilities);
    const addedCaps = [...afterCaps].filter((c) => !beforeCaps.has(c));
    const removedCaps = [...beforeCaps].filter((c) => !afterCaps.has(c));

    if (!moduleBuckets.has(modMeta.id)) {
      moduleBuckets.set(modMeta.id, {
        moduleId: modMeta.id,
        moduleMeta: modMeta,
        fileChanges: [],
        added: [],
        removed: [],
        modified: [],
        addedCaps: new Set(),
        removedCaps: new Set(),
        addedImports: new Set(),
        removedImports: new Set(),
      });
    }
    const bucket = moduleBuckets.get(modMeta.id);
    bucket.fileChanges.push({
      path: ch.path,
      status: ch.status,
      beforeLines: beforeAst.lineCount,
      afterLines: afterAst.lineCount,
    });
    bucket.added.push(...entityDiff.added);
    bucket.removed.push(...entityDiff.removed);
    bucket.modified.push(...entityDiff.modified);
    for (const c of addedCaps) bucket.addedCaps.add(c);
    for (const c of removedCaps) bucket.removedCaps.add(c);
    for (const i of addedImports) bucket.addedImports.add(i);
    for (const i of removedImports) bucket.removedImports.add(i);
  }

  const modById = new Map(skeleton.modules.map((m) => [m.id, m]));
  const changedModules = {};
  const impactedSet = new Set();

  for (const [modId, bucket] of moduleBuckets.entries()) {
    const existingMod = modById.get(modId);
    const allDeleted = !existingMod && bucket.fileChanges.every((f) => f.status === 'deleted');
    const allAdded = bucket.fileChanges.every((f) => f.status === 'added') && (existingMod ? existingMod.fileCount === bucket.fileChanges.length : true);
    const modStatus = allDeleted ? 'deleted' : allAdded ? 'added' : 'modified';

    const upstreamRefs = computeUpstreamImpact(modId, skeleton.edges);
    const upstreamMods = upstreamRefs
      .map((u) => {
        const m = modById.get(u.id);
        return m ? { id: m.id, name: m.name, hop: u.hop } : null;
      })
      .filter(Boolean);

    for (const u of upstreamMods) {
      if (!moduleBuckets.has(u.id)) impactedSet.add(u.id);
    }

    const newConnections = [...bucket.addedImports].filter((s) => s.startsWith('.') || s.startsWith('@/')).slice(0, 3);
    const brokenConnections = [...bucket.removedImports].filter((s) => s.startsWith('.') || s.startsWith('@/')).slice(0, 3);

    const narrative = synthesizePlainLanguage({
      mod: existingMod || { ...bucket.moduleMeta, entities: [], roleSummary: bucket.moduleMeta.description },
      fileChanges: bucket.fileChanges,
      added: bucket.added,
      removed: bucket.removed,
      modified: bucket.modified,
      addedCaps: [...bucket.addedCaps],
      removedCaps: [...bucket.removedCaps],
      upstreamMods,
      newConnections,
      brokenConnections,
      modStatus,
    });

    changedModules[modId] = {
      moduleId: modId,
      moduleName: existingMod?.name || bucket.moduleMeta.name,
      status: modStatus,
      fileChanges: bucket.fileChanges,
      upstreamModules: upstreamMods,
      entitiesDelta: {
        added: bucket.added,
        removed: bucket.removed,
        modified: bucket.modified,
      },
      ...narrative,
    };
  }

  const changedNames = Object.values(changedModules).map((c) => `「${c.moduleName}」`);
  const impactedNames = [...impactedSet].map((id) => `「${modById.get(id)?.name || id}」`);

  const overallSummary = changedNames.length
    ? `本次改动涉及 ${changedNames.join('、')}（共 ${codeChanges.length} 个代码文件）${impactedNames.length ? `，并可能波及上游模块 ${impactedNames.join('、')}` : '，未波及额外上游模块'}。`
    : '当前没有检测到未提交的代码模块改动。你可以切换上方的历史提交记录，看看之前的改动影响了哪些积木！';

  return {
    gitAvailable: true,
    mode,
    commit: targetRef,
    label,
    changedFileCount: codeChanges.length,
    changedModules,
    impactedModuleIds: [...impactedSet],
    overallSummary,
  };
}
