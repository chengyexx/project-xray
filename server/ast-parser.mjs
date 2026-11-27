import ts from 'typescript';
import path from 'node:path';

/**
 * Extract script content from a .vue Single File Component if present.
 * Falls back to empty string when no <script> tag exists.
 */
function extractVueScript(sourceText) {
  const matches = [...sourceText.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  if (!matches.length) return { code: '', isTs: false };
  const isTs = matches.some((m) => /lang=["']ts["']/.test(m[1]));
  const code = matches.map((m) => m[2]).join('\n');
  return { code, isTs };
}

function getScriptKind(filePath, vueIsTs = false) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.tsx') return ts.ScriptKind.TSX;
  if (ext === '.jsx') return ts.ScriptKind.JSX;
  if (ext === '.ts' || ext === '.mts' || ext === '.cts') return ts.ScriptKind.TS;
  if (ext === '.vue') return vueIsTs ? ts.ScriptKind.TS : ts.ScriptKind.JS;
  return ts.ScriptKind.JS;
}

function getJsDocSummary(node) {
  const docs = ts.getJSDocCommentsAndTags ? ts.getJSDocCommentsAndTags(node) : [];
  for (const d of docs) {
    if (ts.isJSDoc(d) && typeof d.comment === 'string' && d.comment.trim()) {
      return d.comment.trim().split('\n')[0].slice(0, 120);
    }
  }
  return '';
}

function extractParamNames(params) {
  if (!params || !params.length) return [];
  const names = [];
  for (const p of params) {
    if (ts.isIdentifier(p.name)) {
      names.push(p.name.text);
    } else if (ts.isObjectBindingPattern(p.name)) {
      for (const el of p.name.elements) {
        if (ts.isIdentifier(el.name)) names.push(el.name.text);
      }
    } else if (ts.isArrayBindingPattern(p.name)) {
      names.push('[...]');
    }
  }
  return names.slice(0, 8);
}

function hasJsxDescendant(node) {
  let found = false;
  function visit(child) {
    if (found) return;
    if (ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child) || ts.isJsxFragment(child)) {
      found = true;
      return;
    }
    ts.forEachChild(child, visit);
  }
  ts.forEachChild(node, visit);
  return found;
}

function hasModifier(node, kind) {
  return Boolean(node.modifiers?.some((m) => m.kind === kind));
}

function classifyEntity(name, fnNode, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (/^use[A-Z]/.test(name)) return 'hook';
  if (/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(name)) return 'route';
  const isPascal = /^[A-Z][A-Za-z0-9]*$/.test(name);
  if (isPascal && (ext === '.tsx' || ext === '.jsx' || (fnNode && hasJsxDescendant(fnNode)))) {
    return 'component';
  }
  return 'function';
}

const NOTABLE_CALL_PATTERNS = [
  { pattern: /\bfetch\s*\(/, label: '网络请求 (fetch)' },
  { pattern: /\baxios\b/, label: '网络请求 (axios)' },
  { pattern: /\blocalStorage\b|\bsessionStorage\b/, label: '浏览器本地存储' },
  { pattern: /\buseEffect\b/, label: '副作用/生命周期' },
  { pattern: /\buseState\b|\buseReducer\b/, label: '组件状态管理' },
  { pattern: /\bWebSocket\b|\bEventSource\b/, label: '实时通信' },
  { pattern: /\bexpress\b|\bRouter\s*\(/, label: 'HTTP 路由服务' },
  { pattern: /\bfs\b|\breadFile\b|\bwriteFile\b/, label: '本地文件读写' },
  { pattern: /\bexecFile\b|\bspawn\b/, label: '系统命令调用' },
];

/**
 * Parse a JS/TS/Vue source file into structured imports, exported entities, routes, and capability hints.
 */
export function parseSource(sourceText, filePath) {
  if (!sourceText || !sourceText.trim()) {
    return { imports: [], entities: [], capabilities: [], lineCount: 0 };
  }

  let code = sourceText;
  let vueIsTs = false;
  if (filePath.toLowerCase().endsWith('.vue')) {
    const extracted = extractVueScript(sourceText);
    code = extracted.code;
    vueIsTs = extracted.isTs;
  }

  const lineCount = sourceText.split(/\r?\n/).length;
  if (!code.trim()) {
    return { imports: [], entities: [], capabilities: [], lineCount };
  }

  const sf = ts.createSourceFile(filePath, code, ts.ScriptTarget.Latest, true, getScriptKind(filePath, vueIsTs));
  const imports = [];
  const entities = [];
  const seenEntityKeys = new Set();

  function addEntity(entity) {
    const key = `${entity.kind}:${entity.name}`;
    if (seenEntityKeys.has(key)) return;
    seenEntityKeys.add(key);
    entities.push(entity);
  }

  function visit(node) {
    // Static ES imports
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const importedNames = [];
      const clause = node.importClause;
      if (clause?.name) importedNames.push(clause.name.text);
      if (clause?.namedBindings) {
        if (ts.isNamedImports(clause.namedBindings)) {
          for (const el of clause.namedBindings.elements) {
            importedNames.push(el.name.text);
          }
        } else if (ts.isNamespaceImport(clause.namedBindings)) {
          importedNames.push(`* as ${clause.namedBindings.name.text}`);
        }
      }
      imports.push({
        specifier: node.moduleSpecifier.text,
        kind: clause?.isTypeOnly ? 'type-import' : 'static',
        importedNames,
      });
    }

    // Re-exports: export { a } from './b'
    if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      imports.push({
        specifier: node.moduleSpecifier.text,
        kind: 'reexport',
        importedNames: [],
      });
    }

    // Dynamic import('./x') and CommonJS require('./x')
    if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments.length === 1 && ts.isStringLiteral(node.arguments[0])) {
        imports.push({
          specifier: node.arguments[0].text,
          kind: 'dynamic',
          importedNames: [],
        });
      } else if (ts.isIdentifier(node.expression) && node.expression.text === 'require' && node.arguments.length === 1 && ts.isStringLiteral(node.arguments[0])) {
        imports.push({
          specifier: node.arguments[0].text,
          kind: 'require',
          importedNames: [],
        });
      }

      // Express-like route definitions: app.get('/api/users', ...) / router.post('/login', ...)
      if (ts.isPropertyAccessExpression(node.expression) && node.arguments.length >= 2) {
        const method = node.expression.name.text.toUpperCase();
        if (['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && ts.isStringLiteral(node.arguments[0])) {
          const routePath = node.arguments[0].text;
          if (routePath.startsWith('/')) {
            addEntity({
              name: `${method} ${routePath}`,
              kind: 'route',
              exported: true,
              params: [],
              doc: '',
              lineSpan: sf.getLineAndCharacterOfPosition(node.getEnd()).line - sf.getLineAndCharacterOfPosition(node.getStart()).line + 1,
            });
          }
        }
      }
    }

    // Function declarations
    if (ts.isFunctionDeclaration(node) && node.name) {
      const exported = hasModifier(node, ts.SyntaxKind.ExportKeyword);
      const isDefault = hasModifier(node, ts.SyntaxKind.DefaultKeyword);
      const name = node.name.text;
      const kind = classifyEntity(name, node, filePath);
      const startLine = sf.getLineAndCharacterOfPosition(node.getStart()).line;
      const endLine = sf.getLineAndCharacterOfPosition(node.getEnd()).line;
      addEntity({
        name,
        kind,
        exported: exported || isDefault,
        params: extractParamNames(node.parameters),
        doc: getJsDocSummary(node),
        lineSpan: endLine - startLine + 1,
      });
    }

    // Variable declarations (arrow functions, React components, constants)
    if (ts.isVariableStatement(node)) {
      const exported = hasModifier(node, ts.SyntaxKind.ExportKeyword);
      for (const decl of node.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name)) continue;
        const name = decl.name.text;
        const init = decl.initializer;
        const startLine = sf.getLineAndCharacterOfPosition(decl.getStart()).line;
        const endLine = sf.getLineAndCharacterOfPosition(decl.getEnd()).line;
        if (init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) {
          const kind = classifyEntity(name, init, filePath);
          addEntity({
            name,
            kind,
            exported,
            params: extractParamNames(init.parameters),
            doc: getJsDocSummary(node),
            lineSpan: endLine - startLine + 1,
          });
        } else if (exported) {
          addEntity({
            name,
            kind: 'const',
            exported: true,
            params: [],
            doc: getJsDocSummary(node),
            lineSpan: endLine - startLine + 1,
          });
        }
      }
    }

    // Class declarations
    if (ts.isClassDeclaration(node) && node.name) {
      const exported = hasModifier(node, ts.SyntaxKind.ExportKeyword);
      const methods = [];
      for (const member of node.members) {
        if (ts.isMethodDeclaration(member) && ts.isIdentifier(member.name)) {
          methods.push(member.name.text);
        }
      }
      const startLine = sf.getLineAndCharacterOfPosition(node.getStart()).line;
      const endLine = sf.getLineAndCharacterOfPosition(node.getEnd()).line;
      addEntity({
        name: node.name.text,
        kind: 'class',
        exported,
        params: methods.slice(0, 8),
        doc: getJsDocSummary(node),
        lineSpan: endLine - startLine + 1,
      });
    }

    // TypeScript interfaces & type aliases (exported only so noise stays low)
    if ((ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) && hasModifier(node, ts.SyntaxKind.ExportKeyword)) {
      const members = ts.isInterfaceDeclaration(node)
        ? node.members
            .map((m) => (m.name && ts.isIdentifier(m.name) ? m.name.text : null))
            .filter(Boolean)
            .slice(0, 8)
        : [];
      addEntity({
        name: node.name.text,
        kind: 'type',
        exported: true,
        params: members,
        doc: getJsDocSummary(node),
        lineSpan: 1,
      });
    }

    ts.forEachChild(node, visit);
  }

  visit(sf);

  const capabilities = NOTABLE_CALL_PATTERNS.filter((p) => p.pattern.test(code)).map((p) => p.label);

  return {
    imports,
    entities,
    capabilities,
    lineCount,
  };
}
