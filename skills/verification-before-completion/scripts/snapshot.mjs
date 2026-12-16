import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  accessSync, closeSync, constants, fstatSync, lstatSync, openSync, readSync,
  readdirSync, realpathSync, statSync,
} from 'node:fs';
import { release } from 'node:os';
import { delimiter, isAbsolute, join, resolve } from 'node:path';

const MiB = 1024 * 1024;
const windows = process.platform === 'win32';
const sha = value => createHash('sha256').update(value).digest('hex');
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const privatePath = /(^|\/)\.(git|aria)(\/|$)/i;
const cache = /(^|\/)(node_modules|\.venv|__pycache__|\.cache|\.pytest_cache|\.mypy_cache|\.ruff_cache)(\/|$)/;

function validate(path) {
  if (typeof path !== 'string' || /[\\:\x00-\x1f]/.test(path) || privatePath.test(path) ||
      path.split('/').some(part => !part || /[. ]$/.test(part) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part))) {
    throw new Error('Unsafe repository path');
  }
}

// Inspect parents as well as the leaf, including Windows directory junctions.
function inspect(root, path) {
  validate(path);
  let name = root;
  let stat;
  for (const part of path.split('/')) {
    name = join(name, part);
    stat = lstatSync(name, { throwIfNoEntry: false });
    if (!stat) return undefined;
    if (stat.isSymbolicLink()) throw new Error('Unsafe symbolic link: ' + path);
  }
  return stat;
}

// Bound reads even if a writer appends data after the initial stat.
function fingerprint(name, limit, collect = false) {
  const fd = openSync(name, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) throw new Error('Expected regular file');
    if (stat.size > limit) throw new Error('Snapshot size limit exceeded');
    const hash = createHash('sha256');
    const buffer = Buffer.allocUnsafe(Math.min(MiB, stat.size + 1));
    const chunks = [];
    let length = 0;
    for (;;) {
      const count = readSync(fd, buffer, 0, buffer.length, null);
      if (!count) break;
      length += count;
      if (length > stat.size) throw new Error('File changed during snapshot');
      hash.update(buffer.subarray(0, count));
      if (collect) chunks.push(Buffer.from(buffer.subarray(0, count)));
    }
    const after = fstatSync(fd);
    if (length !== stat.size || stat.ctimeMs !== after.ctimeMs || stat.mtimeMs !== after.mtimeMs) {
      throw new Error('File changed during snapshot');
    }
    return { digest: hash.digest('hex'), length, mode: stat.mode, bytes: collect && Buffer.concat(chunks) };
  } finally {
    closeSync(fd);
  }
}

export function readSource(root, path, snapshot) {
  root = realpathSync(root);
  if (!inspect(root, path)?.isFile() || !Object.hasOwn(snapshot.files, path)) {
    throw new Error('Missing snapshot source: ' + path);
  }
  const { digest, bytes } = fingerprint(join(root, path), 8 * MiB, true);
  if (digest !== snapshot.files[path]) throw new Error('Source changed: ' + path);
  if (bytes.includes(0)) throw new Error('Binary review source: ' + path);
  return utf8.decode(bytes);
}

// The runner uses this exact path without a shell. Keep venv launcher paths intact.
export function resolveExecutable(root, file) {
  if (!file || typeof file !== 'string' || file.includes('\0')) throw new Error('Invalid executable');
  const explicit = isAbsolute(file) || /[\\/]/.test(file);
  const dirs = explicit ? [root] : (process.env.PATH ?? '').split(delimiter).filter(Boolean);
  const suffixes = !windows ? [''] : /\.(exe|com)$/i.test(file) ? [''] : ['.com', '.exe'];
  for (const dir of dirs) {
    for (const suffix of suffixes) {
      const name = resolve(root, dir, file + suffix);
      try {
        if (!statSync(name, { throwIfNoEntry: false })?.isFile()) continue;
        accessSync(name, constants.X_OK);
        return name;
      } catch (error) {
        if (!['EACCES', 'ENOTDIR'].includes(error.code)) throw error;
      }
    }
  }
  throw new Error('Executable not found or not runnable');
}

function environment(root, contract) {
  const keys = new Set(['PATH', 'PATHEXT', 'NODE_ENV', 'NODE_OPTIONS', 'NODE_PATH', 'CI',
    'LANG', 'LC_ALL', 'TZ', 'PYTHONPATH', 'VIRTUAL_ENV', ...(contract.envKeys ?? [])]);
  const env = Object.fromEntries([...keys].sort().map(key => {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) throw new Error('Invalid environment key');
    return [key, process.env[key] === undefined ? null : sha(process.env[key])];
  }));
  const tools = new Map();
  let remaining = 1024 * MiB;
  function tool(file) {
    const name = resolveExecutable(root, file);
    if (!tools.has(name)) {
      const actual = realpathSync(name);
      const { digest, length } = fingerprint(actual, Math.min(remaining, 512 * MiB));
      remaining -= length;
      tools.set(name, { pathHash: sha(JSON.stringify([name, actual])), digest });
    }
    return tools.get(name);
  }
  return {
    platform: process.platform, arch: process.arch, release: release(), node: process.version,
    runtime: tool(process.execPath), executables: contract.checks.map(check => tool(check.argv[0])), env,
  };
}

function gitState(root) {
  for (const key of ['GIT_DIR', 'GIT_COMMON_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY']) {
    if (process.env[key] !== undefined) throw new Error('Unsupported Git override: ' + key);
  }
  const git = resolveExecutable(root, 'git');
  function run(...args) {
    const result = spawnSync(git, ['-c', 'core.fsmonitor=false', ...args], {
      cwd: root, windowsHide: true, timeout: 30000, maxBuffer: 16 * MiB,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1' },
    });
    if (result.error) throw result.error;
    if (result.status !== 0 && !(args[0] === 'rev-parse' && result.status === 1)) {
      throw new Error('Cannot snapshot Git repository: ' + args[0]);
    }
    return utf8.decode(result.stdout);
  }
  const revision = run('rev-parse', '--show-prefix', '--verify', '--quiet', 'HEAD');
  if (!/^\r?\n(?:[a-f0-9]{40,64}\r?\n)?$/.test(revision)) throw new Error('Expected Git repository root');
  const index = [];
  const paths = new Set();
  const output = run('ls-files', '-z', '--stage', '--others', '--exclude-standard');
  for (const row of output.split('\0')) {
    if (!row) continue;
    const tab = row.indexOf('\t');
    const path = row.slice(tab + 1);
    if (privatePath.test(path) || (tab < 0 && cache.test(path))) continue;
    if (tab >= 0) {
      if (!/^100[0-7]{3} [0-9a-f]{40,64} 0\t/.test(row)) {
        throw new Error('Unsupported Git entry or unresolved conflict: ' + path);
      }
      index.push(row);
    }
    paths.add(path);
  }
  return { head: revision.trim() || null, index, paths };
}

// Probe common ignored manifests and direct installed metadata. Additional
// workspace, generated and transitive inputs belong in contract.inputs.
function dependencies(root, paths) {
  const add = path => { if (inspect(root, path)?.isFile()) paths.add(path); };
  const list = path => {
    if (!inspect(root, path)?.isDirectory()) return [];
    const entries = readdirSync(join(root, path));
    if (entries.length > 50000) throw new Error('Dependency inventory limit exceeded');
    return entries;
  };
  for (const name of [
    'package.json', 'package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml',
    'bun.lock', 'bun.lockb', 'pyproject.toml', 'requirements.txt', 'poetry.lock', 'uv.lock',
    'Pipfile.lock', 'Cargo.toml', 'Cargo.lock', 'go.mod', 'go.sum', 'Gemfile.lock',
    'node_modules/.package-lock.json', 'node_modules/.modules.yaml', 'node_modules/.pnpm/lock.yaml',
    '.venv/pyvenv.cfg',
  ]) add(name);
  for (const name of list('node_modules')) {
    if (name.startsWith('.')) continue;
    const prefix = 'node_modules/' + name;
    if (name.startsWith('@')) {
      for (const child of list(prefix)) add(prefix + '/' + child + '/package.json');
    } else add(prefix + '/package.json');
  }
  const sites = ['.venv/Lib/site-packages'];
  for (const name of list('.venv/lib')) {
    if (/^python\d/.test(name)) sites.push('.venv/lib/' + name + '/site-packages');
  }
  for (const site of sites) {
    for (const name of list(site)) {
      if (name.endsWith('.dist-info')) {
        add(site + '/' + name + '/METADATA');
        add(site + '/' + name + '/RECORD');
      }
    }
  }
}

// A coordination baseline records both index and filesystem state. Unlike
// acceptance, changes in the journal itself must not invalidate every worker.
export function workspaceFiles(root) {
  const {index,paths}=gitState(root);
  const staged=new Map(index.map(row=>[row.slice(row.indexOf('\t')+1),row.split('\t')[0]]));
  if(paths.size>50000) throw new Error('Workspace file count limit exceeded');
  const files=new Map();
  let remaining=512*MiB;
  for(const path of [...paths].sort()) {
    if(/^docs\/aria\/memory\//i.test(path)) continue;
    const stat=inspect(root,path);
    const entry=stat ? fingerprint(join(root,path),Math.min(remaining,128*MiB)) : null;
    if(entry) remaining-=entry.length;
    const content=entry ? sha(JSON.stringify([entry.mode,entry.digest])) : null;
    files.set(path,{content,index:staged.get(path)??null,digest:entry?.digest,change:sha(JSON.stringify([staged.get(path),content]))});
  }
  return files;
}

export function declaredInputs(root,contract){
  const files=(contract.inputs??[]).map(path=>{
    if(!inspect(root,path)?.isFile())throw Error('Missing input: '+path);
    const {digest,mode}=fingerprint(join(root,path),128*MiB);
    return [path,digest,mode];
  });
  const env=(contract.envKeys??[]).map(key=>[key,process.env[key]===undefined?null:sha(process.env[key])]);
  return {files,env};
}

export function snapshot(root, contract) {
  root = realpathSync(root);
  const required = new Set([
    ...(contract.inputs ?? []),
    ...contract.requirements.flatMap(r => r.files),
    ...contract.checks.flatMap(c => c.files ?? []),
  ]);
  for (const path of required) {
    if (!inspect(root, path)?.isFile()) throw new Error('Missing required source: ' + path);
  }
  const { head, index, paths } = gitState(root);
  for (const path of required) paths.add(path);
  dependencies(root, paths);
  if (paths.size > 50000) throw new Error('Snapshot file count limit exceeded');
  const files = [];
  const modes = [];
  let remaining = 512 * MiB;
  for (const path of [...paths].sort()) {
    const stat = inspect(root, path);
    if (!stat && !required.has(path)) continue; // Deleted tracked files remain bound via the index.
    if (!stat?.isFile()) throw new Error('Expected regular file: ' + path);
    const entry = fingerprint(join(root, path), Math.min(remaining, 128 * MiB));
    remaining -= entry.length;
    files.push([path, entry.digest]);
    modes.push(entry.mode);
  }
  const state = { head, files: Object.fromEntries(files), environment: environment(root, contract) };
  const digest = sha(JSON.stringify({ schema: 1, contract, index, modes, state }));
  return { digest, ...state };
}
