#!/usr/bin/env node
/**
 * SWITCHYARD 3D — scripts/validate-3d-assets.mjs
 * Zero-dependency Node CI gate for Switchyard's offline 3D asset & renderer pipeline.
 *
 * Validates:
 *  (a) Offline / Tauri CSP hygiene: every JS/MJS file under `frontend/vendor/three/`
 *      and `frontend/renderer3d/` has zero remote HTTP/HTTPS/CDN URLs in executable
 *      code and zero bare `'three'` (or any non-relative) module imports.
 *  (b) Relative ESM import resolution: every relative import/export specifier under
 *      `frontend/vendor/three/` and `frontend/renderer3d/` resolves to an existing file.
 *  (c) Manifest Schema v1 compliance: `frontend/assets/models3d/manifest.json` passes
 *      strict schema validation and every declared `.glb` exists on disk.
 *  (d) Native binary `.glb` budget checks (`docs/3D_MIGRATION_SPEC.md`): parses glTF 2.0
 *      binary JSON + BIN chunks directly with Node `Buffer` (zero npm deps!) and enforces
 *      zero external URIs, triangle/material/bone/byte/texture-dimension/footprint/pivot
 *      budgets and reserved `MAT_*` material slot naming.
 *
 * Usage:
 *   node scripts/validate-3d-assets.mjs [--root <dir>] [--glb <path> ...] [--json]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT = path.resolve(__dirname, '..');

export const REQUIRED_VENDOR_FILES = [
  'three.module.min.js',
  'three.core.min.js',
  'OrbitControls.js',
  'RoomEnvironment.js',
  'postprocessing.js',
  'GLTFLoader.js',
  'DRACOLoader.js',
  'BufferGeometryUtils.js',
];

// Default budgets anchored to docs/3D_MIGRATION_SPEC.md §3
export const DEFAULT_BUDGETS = {
  smallProp:  { maxTriangles: 800,  maxMaterials: 2, maxTexturePx: 256,  maxBytes: 512 * 1024 },
  mediumProp: { maxTriangles: 2500, maxMaterials: 3, maxTexturePx: 512,  maxBytes: 2 * 1024 * 1024 },
  largeProp:  { maxTriangles: 5000, maxMaterials: 4, maxTexturePx: 1024, maxBytes: 4 * 1024 * 1024 },
  crewSkin:   { maxTriangles: 3500, maxMaterials: 2, maxTexturePx: 512,  maxBones: 24, maxBytes: 2 * 1024 * 1024 },
};

// Standard W3C XML namespace constants used by browser/Three.js DOM APIs (not network requests)
const ALLOWED_NAMESPACE_URIS = new Set([
  'http://www.w3.org/1999/xhtml',
  'http://www.w3.org/2000/svg',
  'http://www.w3.org/1999/xlink',
]);

const KNOWN_MAT_PREFIXES = [
  'MAT_SCREEN',
  'MAT_LAMP',
  'MAT_STATUS_LED',
  'MAT_ACCENT',
  'MAT_GLASS',
  'MAT_FLOOR',
  'MAT_WALL',
  'MAT_HULL',
  'MAT_METAL',
  'MAT_BRASS',
  'MAT_HAZARD',
  'MAT_FOLIAGE',
  'MAT_SUIT',
  'MAT_VISOR',
];

const REGEX_PREV_KEYWORDS = new Set([
  'return', 'case', 'throw', 'in', 'of', 'typeof', 'void', 'delete',
  'new', 'else', 'do', 'yield', 'await', 'instanceof',
]);

/**
 * Strip `//` and `/* *\/` comments while preserving exact line numbers and
 * avoiding false splits inside strings, template literals, or regex literals.
 */
export function stripJsComments(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  let lastSigChar = '';
  let lastWord = '';

  function canStartRegex() {
    if (!lastSigChar) return true;
    if ('(=[,!&|?:;{}+-*%/^~<>\n'.includes(lastSigChar)) return true;
    if (REGEX_PREV_KEYWORDS.has(lastWord)) return true;
    return false;
  }

  while (i < n) {
    const ch = src[i];
    const nx = src[i + 1];

    // Single-quoted, double-quoted, or template strings
    if (ch === "'" || ch === '"' || ch === '`') {
      const q = ch;
      out += ch;
      i++;
      while (i < n) {
        if (src[i] === '\\') {
          out += src[i] + (src[i + 1] || '');
          i += 2;
          continue;
        }
        out += src[i];
        if (src[i] === q) {
          i++;
          break;
        }
        i++;
      }
      lastSigChar = q;
      lastWord = '';
      continue;
    }

    // Line comment
    if (ch === '/' && nx === '/') {
      i += 2;
      while (i < n && src[i] !== '\n') {
        out += ' ';
        i++;
      }
      continue;
    }

    // Block comment
    if (ch === '/' && nx === '*') {
      out += '  ';
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) {
        out += src[i] === '\n' ? '\n' : ' ';
        i++;
      }
      if (i < n) {
        out += '  ';
        i += 2;
      }
      continue;
    }

    // Regex literal
    if (ch === '/' && canStartRegex()) {
      out += ch;
      i++;
      let inClass = false;
      while (i < n) {
        const c = src[i];
        if (c === '\\') {
          out += c + (src[i + 1] || '');
          i += 2;
          continue;
        }
        if (c === '[') inClass = true;
        else if (c === ']') inClass = false;
        out += c;
        i++;
        if (c === '/' && !inClass) break;
        if (c === '\n') break;
      }
      while (i < n && /[a-z]/i.test(src[i])) {
        out += src[i];
        i++;
      }
      lastSigChar = '/';
      lastWord = '';
      continue;
    }

    out += ch;
    if (/[A-Za-z0-9_$]/.test(ch)) {
      lastWord = /[A-Za-z0-9_$]/.test(lastSigChar) ? (lastWord + ch) : ch;
      lastSigChar = ch;
    } else if (!/\s/.test(ch)) {
      lastSigChar = ch;
      lastWord = '';
    }
    i++;
  }

  return out;
}

function lineOfOffset(text, offset) {
  let line = 1;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text[i] === '\n') line++;
  }
  return line;
}

function collectJsFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectJsFiles(full));
    } else if (entry.isFile() && /\.(m?js)$/i.test(entry.name)) {
      results.push(full);
    }
  }
  return results.sort();
}

function collectGLBFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectGLBFiles(full));
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.glb')) {
      results.push(full);
    }
  }
  return results.sort();
}

/**
 * Extract all static ESM import/export specifiers and static-literal dynamic imports
 * from comment-stripped JS source.
 */
export function extractModuleSpecifiers(strippedCode) {
  const specs = [];
  const patterns = [
    // import ... from 'spec' | export ... from 'spec'
    /\b(?:import|export)\s+(?:[^;'"`]*?\s+from\s+)?(['"])([^'"\n]+)\1/g,
    // dynamic import('spec')
    /\bimport\s*\(\s*(['"])([^'"\n]+)\1\s*\)/g,
  ];

  const seen = new Set();
  for (const re of patterns) {
    let m;
    while ((m = re.exec(strippedCode)) !== null) {
      const fullMatch = m[0];
      const spec = m[2];
      // Ignore `export default "string"` or `export const x = "string"` that didn't use `from`
      if (fullMatch.startsWith('export') && !/\bfrom\s+['"]/.test(fullMatch)) continue;
      // Ignore `import` followed by anything other than string or `from` (e.g. `import.meta`)
      if (fullMatch.startsWith('import') && !/^import\s*(?:\(\s*)?['"]/.test(fullMatch) && !/\bfrom\s+['"]/.test(fullMatch)) {
        continue;
      }
      const key = `${m.index}:${spec}`;
      if (seen.has(key)) continue;
      seen.add(key);
      specs.push({ specifier: spec, index: m.index, line: lineOfOffset(strippedCode, m.index) });
    }
  }
  return specs;
}

/**
 * Check (a) & (b): offline CSP hygiene + zero bare imports + relative import resolution.
 */
export function scanOfflineModules(rootDir) {
  const errors = [];
  const warnings = [];
  const vendorDir = path.join(rootDir, 'frontend', 'vendor', 'three');
  const rendererDir = path.join(rootDir, 'frontend', 'renderer3d');

  // Verify core vendored Three.js r179 files exist
  for (const reqFile of REQUIRED_VENDOR_FILES) {
    const abs = path.join(vendorDir, reqFile);
    if (!fs.existsSync(abs)) {
      errors.push(`Missing required vendored file: frontend/vendor/three/${reqFile}`);
    }
  }

  const files = [...collectJsFiles(vendorDir), ...collectJsFiles(rendererDir)];
  let totalImports = 0;

  const urlRe = /https?:\/\/[^\s'"`<>)}\]\\]+/gi;
  const cdnRe = /\b(?:unpkg\.com|cdn\.jsdelivr\.net|esm\.sh|cdnjs\.cloudflare\.com|cdn\.skypack\.dev)\b/i;

  for (const absFile of files) {
    const relFile = path.relative(rootDir, absFile).replace(/\\/g, '/');
    const raw = fs.readFileSync(absFile, 'utf8');
    const stripped = stripJsComments(raw);

    // 1. Check remote HTTP/HTTPS URLs in executable code
    let um;
    urlRe.lastIndex = 0;
    while ((um = urlRe.exec(stripped)) !== null) {
      const url = um[0];
      if (ALLOWED_NAMESPACE_URIS.has(url)) continue;
      const ln = lineOfOffset(stripped, um.index);
      errors.push(`${relFile}:${ln} contains remote URL in code: ${url}`);
    }

    // Also reject CDN hostnames even if protocol-relative (e.g. //unpkg.com/...)
    const cdnMatch = cdnRe.exec(stripped);
    if (cdnMatch) {
      const ln = lineOfOffset(stripped, cdnMatch.index);
      errors.push(`${relFile}:${ln} references remote CDN host: ${cdnMatch[0]}`);
    }

    // 2. Check all ESM imports: zero bare specifiers + every relative path resolves
    const specs = extractModuleSpecifiers(stripped);
    for (const { specifier, line } of specs) {
      totalImports++;
      if (!specifier.startsWith('./') && !specifier.startsWith('../')) {
        errors.push(`${relFile}:${line} uses disallowed bare/non-relative import '${specifier}'`);
        continue;
      }
      const cleanSpec = specifier.split(/[?#]/)[0];
      const resolved = path.resolve(path.dirname(absFile), cleanSpec);
      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
        errors.push(`${relFile}:${line} unresolved relative import '${specifier}' -> ${path.relative(rootDir, resolved)}`);
      }
    }
  }

  return {
    filesScanned: files.length,
    importsVerified: totalImports,
    errors,
    warnings,
  };
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function isSafeRelativePath(p) {
  if (typeof p !== 'string' || !p.trim()) return false;
  const s = p.trim();
  if (/^[a-z]+:/i.test(s) || s.startsWith('/') || s.startsWith('\\') || s.startsWith('//')) return false;
  return !s.split(/[\\/]+/).some((seg) => seg === '..');
}

/**
 * Check (c): validate `frontend/assets/models3d/manifest.json` against Schema v1.
 */
export function validateManifest(rootDir) {
  const errors = [];
  const warnings = [];
  const manifestPath = path.join(rootDir, 'frontend', 'assets', 'models3d', 'manifest.json');

  if (!fs.existsSync(manifestPath)) {
    errors.push('Missing manifest: frontend/assets/models3d/manifest.json');
    return { manifest: null, manifestPath, declaredFiles: [], errors, warnings };
  }

  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (err) {
    errors.push(`Invalid JSON in frontend/assets/models3d/manifest.json: ${err.message}`);
    return { manifest: null, manifestPath, declaredFiles: [], errors, warnings };
  }

  if (!isPlainObject(manifest)) {
    errors.push('manifest.json root must be a JSON object');
    return { manifest: null, manifestPath, declaredFiles: [], errors, warnings };
  }

  if (manifest.version !== 1) {
    errors.push(`manifest.json "version" must be 1 (got ${JSON.stringify(manifest.version)})`);
  }
  if (manifest.$schemaVersion !== undefined && manifest.$schemaVersion !== 1) {
    errors.push(`manifest.json "$schemaVersion" must be 1 (got ${JSON.stringify(manifest.$schemaVersion)})`);
  }
  if (manifest.basePath !== undefined) {
    if (!isSafeRelativePath(manifest.basePath)) {
      errors.push(`manifest.json "basePath" must be a safe relative path (got ${JSON.stringify(manifest.basePath)})`);
    }
  }
  const basePath = (typeof manifest.basePath === 'string' && isSafeRelativePath(manifest.basePath))
    ? manifest.basePath.replace(/\\/g, '/').replace(/\/?$/, '/')
    : 'assets/models3d/';

  if (!isPlainObject(manifest.props)) {
    errors.push('manifest.json "props" must be a JSON object');
  }
  if (!isPlainObject(manifest.skins)) {
    errors.push('manifest.json "skins" must be a JSON object');
  }

  // Optional budgets block validation
  if (manifest.budgets !== undefined) {
    if (!isPlainObject(manifest.budgets)) {
      errors.push('manifest.json "budgets" must be an object when present');
    } else {
      for (const [cls, cfg] of Object.entries(manifest.budgets)) {
        if (!isPlainObject(cfg)) {
          errors.push(`manifest.json budgets.${cls} must be an object`);
          continue;
        }
        for (const k of ['maxTriangles', 'maxMaterials', 'maxTexturePx', 'maxBytes', 'maxBones']) {
          if (cfg[k] !== undefined && (typeof cfg[k] !== 'number' || !Number.isFinite(cfg[k]) || cfg[k] <= 0)) {
            errors.push(`manifest.json budgets.${cls}.${k} must be a positive number`);
          }
        }
      }
    }
  }

  const declaredFiles = [];
  const validBudgetClasses = new Set(['smallProp', 'mediumProp', 'largeProp']);
  const validFitModes = new Set(['contain', 'exact', 'none']);

  function validateEntry(section, key, entry) {
    const label = `manifest.json ${section}.${key}`;
    if (!isPlainObject(entry)) {
      errors.push(`${label} must be an object`);
      return;
    }
    if (!isSafeRelativePath(entry.file) || !entry.file.toLowerCase().endsWith('.glb')) {
      errors.push(`${label}.file must be a safe relative .glb path (got ${JSON.stringify(entry.file)})`);
      return;
    }
    const absGlb = path.resolve(rootDir, 'frontend', basePath, entry.file);
    if (!fs.existsSync(absGlb)) {
      errors.push(`${label}.file does not exist on disk: ${path.relative(rootDir, absGlb)}`);
    } else {
      declaredFiles.push({
        kind: section === 'skins' ? 'skin' : 'prop',
        id: key,
        entry,
        absPath: absGlb,
      });
    }

    if (entry.budgetClass !== undefined && !validBudgetClasses.has(entry.budgetClass)) {
      errors.push(`${label}.budgetClass must be one of smallProp|mediumProp|largeProp`);
    }
    if (entry.fitMode !== undefined && !validFitModes.has(entry.fitMode)) {
      errors.push(`${label}.fitMode must be one of contain|exact|none`);
    }
    if (entry.footprint !== undefined) {
      if (
        !Array.isArray(entry.footprint) ||
        entry.footprint.length !== 2 ||
        !entry.footprint.every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0)
      ) {
        errors.push(`${label}.footprint must be a [w, d] array of positive numbers`);
      }
    }
    if (entry.scale !== undefined) {
      const okNum = typeof entry.scale === 'number' && Number.isFinite(entry.scale) && entry.scale > 0;
      const okVec = Array.isArray(entry.scale) && entry.scale.length === 3 &&
        entry.scale.every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0);
      if (!okNum && !okVec) {
        errors.push(`${label}.scale must be a positive number or [x, y, z] array`);
      }
    }
    if (entry.targetHeight !== undefined && (typeof entry.targetHeight !== 'number' || entry.targetHeight <= 0)) {
      errors.push(`${label}.targetHeight must be a positive number`);
    }
    if (entry.yawOffset !== undefined && (typeof entry.yawOffset !== 'number' || !Number.isFinite(entry.yawOffset))) {
      errors.push(`${label}.yawOffset must be a finite number`);
    }
    if (entry.mountY !== undefined && (typeof entry.mountY !== 'number' || !Number.isFinite(entry.mountY))) {
      errors.push(`${label}.mountY must be a finite number`);
    }
  }

  if (isPlainObject(manifest.props)) {
    for (const [k, v] of Object.entries(manifest.props)) validateEntry('props', k, v);
  }
  if (isPlainObject(manifest.skins)) {
    for (const [k, v] of Object.entries(manifest.skins)) validateEntry('skins', k, v);
  }

  return {
    manifest,
    manifestPath,
    basePath,
    declaredFiles,
    errors,
    warnings,
  };
}

/**
 * Parse a glTF 2.0 binary (`.glb`) container natively using Node `Buffer` (zero deps).
 * Returns `{ header, json, binChunk, byteLength }`.
 */
export function parseGLB(buf) {
  if (!Buffer.isBuffer(buf)) buf = Buffer.from(buf);
  if (buf.byteLength < 20) {
    throw new Error(`GLB truncated: ${buf.byteLength} bytes (minimum header + chunk is 20 bytes)`);
  }

  const magic = buf.readUInt32LE(0);
  const version = buf.readUInt32LE(4);
  const totalLength = buf.readUInt32LE(8);

  if (magic !== 0x46546c67) {
    throw new Error(`Invalid GLB magic 0x${magic.toString(16)} (expected 0x46546c67 'glTF')`);
  }
  if (version !== 2) {
    throw new Error(`Unsupported glTF version ${version} (expected 2)`);
  }
  if (totalLength !== buf.byteLength) {
    throw new Error(`GLB header length (${totalLength}) does not match file size (${buf.byteLength})`);
  }

  let offset = 12;
  let json = null;
  let binChunk = null;

  while (offset + 8 <= buf.byteLength) {
    const chunkLength = buf.readUInt32LE(offset);
    const chunkType = buf.readUInt32LE(offset + 4);
    offset += 8;

    if (offset + chunkLength > buf.byteLength) {
      throw new Error(`GLB chunk overflow at offset ${offset} (chunkLength=${chunkLength}, file=${buf.byteLength})`);
    }

    const slice = buf.subarray(offset, offset + chunkLength);
    if (chunkType === 0x4e4f534a) {
      // 'JSON'
      if (json !== null) throw new Error('Duplicate JSON chunk in GLB');
      const text = slice.toString('utf8').replace(/\0+$/, '').trim();
      json = JSON.parse(text);
    } else if (chunkType === 0x004e4942) {
      // 'BIN\0'
      if (binChunk === null) binChunk = slice;
    }

    offset += chunkLength;
  }

  if (!json || typeof json !== 'object') {
    throw new Error('GLB missing JSON chunk');
  }

  return {
    header: { magic, version, length: totalLength },
    json,
    binChunk,
    byteLength: buf.byteLength,
  };
}

/**
 * Decode image dimensions natively from PNG / JPEG / WebP binary bytes (zero deps).
 */
export function sniffImageDimensions(bytes) {
  if (!bytes || bytes.length < 16) return null;

  // PNG: 8-byte signature + IHDR chunk (width at 16, height at 20, big-endian)
  if (
    bytes.length >= 24 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
  ) {
    return {
      format: 'png',
      width: bytes.readUInt32BE(16),
      height: bytes.readUInt32BE(20),
    };
  }

  // JPEG: SOI (FF D8) then scan markers for SOF0/SOF1/SOF2 (C0/C1/C2)
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let off = 2;
    while (off + 4 < bytes.length) {
      if (bytes[off] !== 0xff) { off++; continue; }
      const marker = bytes[off + 1];
      off += 2;
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (off + 2 > bytes.length) break;
      const segLen = bytes.readUInt16BE(off);
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        if (off + 7 <= bytes.length) {
          return {
            format: 'jpeg',
            height: bytes.readUInt16BE(off + 3),
            width: bytes.readUInt16BE(off + 5),
          };
        }
      }
      if (segLen < 2) break;
      off += segLen;
    }
  }

  // WebP: RIFF....WEBP + VP8X / VP8L / VP8
  if (
    bytes.length >= 30 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  ) {
    const chunk = bytes.toString('ascii', 12, 16);
    if (chunk === 'VP8X' && bytes.length >= 30) {
      const w = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
      const h = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
      return { format: 'webp', width: w, height: h };
    }
    if (chunk === 'VP8L' && bytes.length >= 25) {
      const b0 = bytes[21], b1 = bytes[22], b2 = bytes[23], b3 = bytes[24];
      const w = 1 + (((b1 & 0x3f) << 8) | b0);
      const h = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
      return { format: 'webp', width: w, height: h };
    }
    if (chunk === 'VP8 ' && bytes.length >= 30) {
      const w = bytes.readUInt16LE(26) & 0x3fff;
      const h = bytes.readUInt16LE(28) & 0x3fff;
      return { format: 'webp', width: w, height: h };
    }
  }

  return null;
}

function selectBudgetClass(kind, entry, manifestBudgets) {
  const merged = {
    smallProp:  { ...DEFAULT_BUDGETS.smallProp,  ...(manifestBudgets?.smallProp || {}) },
    mediumProp: { ...DEFAULT_BUDGETS.mediumProp, ...(manifestBudgets?.mediumProp || {}) },
    largeProp:  { ...DEFAULT_BUDGETS.largeProp,  ...(manifestBudgets?.largeProp || {}) },
    crewSkin:   { ...DEFAULT_BUDGETS.crewSkin,   ...(manifestBudgets?.crewSkin || {}) },
  };
  if (kind === 'skin') return { name: 'crewSkin', budget: merged.crewSkin };
  if (entry && entry.budgetClass && merged[entry.budgetClass]) {
    return { name: entry.budgetClass, budget: merged[entry.budgetClass] };
  }
  if (entry && Array.isArray(entry.footprint) && entry.footprint.length === 2) {
    const area = entry.footprint[0] * entry.footprint[1];
    if (area <= 1) return { name: 'smallProp', budget: merged.smallProp };
    if (area <= 4) return { name: 'mediumProp', budget: merged.mediumProp };
    return { name: 'largeProp', budget: merged.largeProp };
  }
  return { name: 'mediumProp', budget: merged.mediumProp };
}

/**
 * Validate a `.glb` buffer against Switchyard's `docs/3D_MIGRATION_SPEC.md` budgets.
 */
export function validateGLBBuffer(buf, opts = {}) {
  const label = opts.label || 'asset.glb';
  const kind = opts.kind || 'prop';
  const entry = opts.entry || {};
  const { name: budgetName, budget } = selectBudgetClass(kind, entry, opts.budgets);

  const errors = [];
  const warnings = [];

  let parsed;
  try {
    parsed = parseGLB(buf);
  } catch (err) {
    return {
      label,
      budgetClass: budgetName,
      metrics: null,
      errors: [`${label}: ${err.message}`],
      warnings,
    };
  }

  const { json, binChunk, byteLength } = parsed;
  const accessors = Array.isArray(json.accessors) ? json.accessors : [];
  const bufferViews = Array.isArray(json.bufferViews) ? json.bufferViews : [];
  const buffers = Array.isArray(json.buffers) ? json.buffers : [];
  const meshes = Array.isArray(json.meshes) ? json.meshes : [];
  const materials = Array.isArray(json.materials) ? json.materials : [];
  const images = Array.isArray(json.images) ? json.images : [];
  const skins = Array.isArray(json.skins) ? json.skins : [];

  // 1. Offline / CSP check: zero external URIs in buffers or images
  for (let i = 0; i < buffers.length; i++) {
    const uri = buffers[i] && buffers[i].uri;
    if (typeof uri === 'string' && !uri.startsWith('data:')) {
      errors.push(`${label}: buffers[${i}].uri must be embedded in GLB BIN chunk (found external URI '${uri}')`);
    }
  }
  for (let i = 0; i < images.length; i++) {
    const uri = images[i] && images[i].uri;
    if (typeof uri === 'string' && !uri.startsWith('data:')) {
      errors.push(`${label}: images[${i}].uri must be embedded in GLB BIN chunk (found external URI '${uri}')`);
    }
  }

  // 2. File size budget
  if (budget.maxBytes && byteLength > budget.maxBytes) {
    errors.push(
      `${label}: file size ${byteLength} B exceeds ${budgetName} budget (${budget.maxBytes} B)`
    );
  }

  // 3. Triangle count + raw bounding box from POSITION accessors
  let triangles = 0;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  let hasBounds = false;

  for (const mesh of meshes) {
    const prims = Array.isArray(mesh && mesh.primitives) ? mesh.primitives : [];
    for (const prim of prims) {
      const mode = prim.mode !== undefined ? prim.mode : 4;
      let count = 0;
      if (prim.indices !== undefined && accessors[prim.indices]) {
        count = accessors[prim.indices].count || 0;
      } else if (prim.attributes && prim.attributes.POSITION !== undefined && accessors[prim.attributes.POSITION]) {
        count = accessors[prim.attributes.POSITION].count || 0;
      }

      if (mode === 4) triangles += Math.floor(count / 3);
      else if (mode === 5 || mode === 6) triangles += Math.max(0, count - 2);

      const posAcc = prim.attributes && accessors[prim.attributes.POSITION];
      if (posAcc && Array.isArray(posAcc.min) && Array.isArray(posAcc.max) && posAcc.min.length >= 3 && posAcc.max.length >= 3) {
        hasBounds = true;
        if (posAcc.min[0] < minX) minX = posAcc.min[0];
        if (posAcc.min[1] < minY) minY = posAcc.min[1];
        if (posAcc.min[2] < minZ) minZ = posAcc.min[2];
        if (posAcc.max[0] > maxX) maxX = posAcc.max[0];
        if (posAcc.max[1] > maxY) maxY = posAcc.max[1];
        if (posAcc.max[2] > maxZ) maxZ = posAcc.max[2];
      }
    }
  }

  if (triangles > budget.maxTriangles) {
    errors.push(`${label}: triangle count ${triangles} exceeds ${budgetName} budget (${budget.maxTriangles})`);
  }

  // 4. Material count & reserved MAT_* slot names
  const materialCount = materials.length;
  if (materialCount > budget.maxMaterials) {
    errors.push(`${label}: material count ${materialCount} exceeds ${budgetName} budget (${budget.maxMaterials})`);
  }

  const recognizedSlots = [];
  for (const mat of materials) {
    const name = mat && typeof mat.name === 'string' ? mat.name.trim() : '';
    if (!name) continue;
    const upper = name.toUpperCase().replace(/\.\d+$/, '');
    if (upper.startsWith('MAT_')) {
      const matched = KNOWN_MAT_PREFIXES.some((p) => upper.startsWith(p));
      if (!matched) {
        errors.push(`${label}: unrecognized reserved material slot name '${name}' (expected MAT_SCREEN/MAT_LAMP/MAT_STATUS_LED/MAT_ACCENT/MAT_GLASS/...)`);
      } else {
        recognizedSlots.push(name);
      }
    }
  }

  // 5. Bone budget for rigged skins
  let maxJointCount = 0;
  for (const skin of skins) {
    const jc = Array.isArray(skin && skin.joints) ? skin.joints.length : 0;
    if (jc > maxJointCount) maxJointCount = jc;
  }
  if (budget.maxBones && maxJointCount > budget.maxBones) {
    errors.push(`${label}: skeleton bone count ${maxJointCount} exceeds ${budgetName} budget (${budget.maxBones})`);
  }

  // 6. Embedded texture dimension check
  let maxTexDim = 0;
  for (let i = 0; i < images.length; i++) {
    const img = images[i];
    let imgBytes = null;
    if (img && typeof img.bufferView === 'number' && bufferViews[img.bufferView] && binChunk) {
      const bv = bufferViews[img.bufferView];
      const start = bv.byteOffset || 0;
      const end = start + (bv.byteLength || 0);
      if (end <= binChunk.byteLength) {
        imgBytes = binChunk.subarray(start, end);
      }
    } else if (img && typeof img.uri === 'string' && img.uri.startsWith('data:')) {
      const comma = img.uri.indexOf(',');
      if (comma !== -1 && img.uri.slice(0, comma).includes(';base64')) {
        imgBytes = Buffer.from(img.uri.slice(comma + 1), 'base64');
      }
    }
    const dim = sniffImageDimensions(imgBytes);
    if (dim) {
      const largest = Math.max(dim.width, dim.height);
      if (largest > maxTexDim) maxTexDim = largest;
      if (budget.maxTexturePx && largest > budget.maxTexturePx) {
        errors.push(
          `${label}: embedded texture images[${i}] (${dim.width}x${dim.height} ${dim.format}) exceeds ${budgetName} budget (${budget.maxTexturePx}px)`
        );
      }
    }
  }

  // 7. Footprint & pivot sanity check
  let bounds = null;
  if (hasBounds) {
    const sizeX = maxX - minX;
    const sizeY = maxY - minY;
    const sizeZ = maxZ - minZ;
    bounds = { min: [minX, minY, minZ], max: [maxX, maxY, maxZ], size: [sizeX, sizeY, sizeZ] };

    if (!Number.isFinite(sizeX) || !Number.isFinite(sizeY) || !Number.isFinite(sizeZ)) {
      errors.push(`${label}: non-finite mesh bounds`);
    } else {
      // Flag extreme pivot offset if normalizeFootprint is explicitly disabled
      if (entry.normalizeFootprint === false && Math.abs(minY) > 0.15) {
        errors.push(`${label}: unnormalized pivot minY=${minY.toFixed(3)} (must sit flush at y=0.000)`);
      } else if (Math.abs(minY) > 0.25) {
        warnings.push(`${label}: raw mesh minY=${minY.toFixed(3)} (will be auto-grounded to y=0 at runtime)`);
      }

      if (entry.normalizeFootprint === false && Array.isArray(entry.footprint)) {
        const [fw, fd] = entry.footprint;
        if (sizeX > fw * 1.15 || sizeZ > fd * 1.15) {
          errors.push(
            `${label}: unnormalized footprint (${sizeX.toFixed(2)}x${sizeZ.toFixed(2)}) exceeds declared [${fw}, ${fd}]`
          );
        }
      } else if (kind === 'prop' && (sizeX > 16 || sizeZ > 16 || sizeY > 16)) {
        warnings.push(`${label}: large raw scale (${sizeX.toFixed(2)}x${sizeY.toFixed(2)}x${sizeZ.toFixed(2)}); verify 1m=1tile export`);
      }
    }
  }

  return {
    label,
    budgetClass: budgetName,
    metrics: {
      bytes: byteLength,
      triangles,
      materials: materialCount,
      bones: maxJointCount,
      maxTexturePx: maxTexDim,
      slots: recognizedSlots,
      bounds,
    },
    errors,
    warnings,
  };
}

/**
 * Run the full Switchyard 3D asset & offline-ESM validation suite.
 */
export function runValidation(opts = {}) {
  const rootDir = path.resolve(opts.rootDir || DEFAULT_ROOT);
  const extraGlbs = Array.isArray(opts.extraGlbs) ? opts.extraGlbs : [];

  const offline = scanOfflineModules(rootDir);
  const manifestRes = validateManifest(rootDir);

  // Combine declared GLBs + any undeclared .glb files under frontend/assets/models3d/ + CLI --glb args
  const modelsDir = path.join(rootDir, 'frontend', 'assets', 'models3d');
  const seenAbs = new Set();
  const glbTargets = [];

  for (const item of manifestRes.declaredFiles) {
    seenAbs.add(item.absPath);
    glbTargets.push(item);
  }
  for (const absPath of collectGLBFiles(modelsDir)) {
    if (seenAbs.has(absPath)) continue;
    seenAbs.add(absPath);
    const rel = path.relative(modelsDir, absPath).replace(/\\/g, '/');
    const kind = rel.startsWith('skins/') ? 'skin' : 'prop';
    glbTargets.push({ kind, id: path.basename(absPath, '.glb'), entry: {}, absPath });
  }
  for (const p of extraGlbs) {
    const absPath = path.resolve(p);
    if (seenAbs.has(absPath)) continue;
    seenAbs.add(absPath);
    glbTargets.push({ kind: 'prop', id: path.basename(absPath, '.glb'), entry: {}, absPath });
  }

  const glbResults = [];
  const glbErrors = [];
  const glbWarnings = [];

  for (const target of glbTargets) {
    const relLabel = path.relative(rootDir, target.absPath).replace(/\\/g, '/');
    if (!fs.existsSync(target.absPath)) {
      glbErrors.push(`GLB file not found: ${relLabel}`);
      continue;
    }
    const buf = fs.readFileSync(target.absPath);
    const res = validateGLBBuffer(buf, {
      label: relLabel,
      kind: target.kind,
      entry: target.entry,
      budgets: manifestRes.manifest && manifestRes.manifest.budgets,
    });
    glbResults.push(res);
    glbErrors.push(...res.errors);
    glbWarnings.push(...res.warnings);
  }

  const allErrors = [...offline.errors, ...manifestRes.errors, ...glbErrors];
  const allWarnings = [...offline.warnings, ...manifestRes.warnings, ...glbWarnings];

  return {
    passed: allErrors.length === 0,
    offline,
    manifest: {
      path: path.relative(rootDir, manifestRes.manifestPath).replace(/\\/g, '/'),
      version: manifestRes.manifest ? manifestRes.manifest.version : null,
      declaredProps: manifestRes.manifest && isPlainObject(manifestRes.manifest.props)
        ? Object.keys(manifestRes.manifest.props).length
        : 0,
      declaredSkins: manifestRes.manifest && isPlainObject(manifestRes.manifest.skins)
        ? Object.keys(manifestRes.manifest.skins).length
        : 0,
      errors: manifestRes.errors,
      warnings: manifestRes.warnings,
    },
    glbs: {
      checked: glbResults.length,
      results: glbResults,
      errors: glbErrors,
      warnings: glbWarnings,
    },
    errors: allErrors,
    warnings: allWarnings,
  };
}

function parseCliArgs(argv) {
  let rootDir = DEFAULT_ROOT;
  let jsonOut = false;
  const extraGlbs = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root' && argv[i + 1]) {
      rootDir = argv[++i];
    } else if (a === '--glb' && argv[i + 1]) {
      extraGlbs.push(argv[++i]);
    } else if (a === '--json') {
      jsonOut = true;
    }
  }
  return { rootDir, jsonOut, extraGlbs };
}

function printReport(report) {
  const ok = (pass) => (pass ? 'PASS' : 'FAIL');
  console.log('=== Switchyard 3D Asset & Offline ESM Gate ===');
  console.log(
    `[${ok(report.offline.errors.length === 0)}] Offline CSP & ESM imports: ` +
    `${report.offline.filesScanned} files scanned, ${report.offline.importsVerified} relative imports verified`
  );
  console.log(
    `[${ok(report.manifest.errors.length === 0)}] Manifest Schema v1 (${report.manifest.path}): ` +
    `v${report.manifest.version ?? '?'}, props=${report.manifest.declaredProps}, skins=${report.manifest.declaredSkins}`
  );
  console.log(
    `[${ok(report.glbs.errors.length === 0)}] GLB Binary & Budget Audit: ` +
    `${report.glbs.checked} .glb file(s) validated`
  );

  for (const g of report.glbs.results) {
    const m = g.metrics;
    const summary = m
      ? `${m.triangles} tris, ${m.materials} mats, ${m.bytes} B` +
        (m.maxTexturePx ? `, maxTex=${m.maxTexturePx}px` : '') +
        (m.bones ? `, ${m.bones} bones` : '') +
        (m.slots.length ? `, slots=[${m.slots.join(',')}]` : '')
      : 'parse failed';
    console.log(`  - [${ok(g.errors.length === 0)}] ${g.label} (${g.budgetClass}): ${summary}`);
  }

  if (report.warnings.length > 0) {
    console.log('\nWarnings:');
    for (const w of report.warnings) console.log(`  ! ${w}`);
  }
  if (report.errors.length > 0) {
    console.log('\nErrors:');
    for (const e of report.errors) console.log(`  x ${e}`);
  }
  console.log(`\nRESULT: ${report.passed ? 'PASS' : 'FAIL'} (${report.errors.length} error(s), ${report.warnings.length} warning(s))`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const cli = parseCliArgs(process.argv.slice(2));
  const report = runValidation(cli);
  if (cli.jsonOut) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    printReport(report);
  }
  process.exit(report.passed ? 0 : 1);
}
