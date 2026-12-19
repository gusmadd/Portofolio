import { createWriteStream } from 'node:fs';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envPath = path.join(projectRoot, '.env');
const projectsPath = path.join(projectRoot, 'src', 'data', 'projects.json');
const downloadRoot = path.join(projectRoot, 'assets', 'downloads');
const maxUploadBytes = 100 * 1024 * 1024;

function isWindowsUpload(upload) {
  return Array.isArray(upload.traits) && upload.traits.includes('p_windows');
}

async function readApiKey() {
  const content = await readFile(envPath, 'utf8');
  const match = content.match(/^\s*(?:export\s+)?ITCHIO_API_KEY\s*=\s*(.*)$/m);
  if (!match) return '';
  let key = match[1].trim();
  if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) key = key.slice(1, -1);
  return key;
}

function safeFilename(filename) {
  return String(filename || 'download')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}

async function fetchUploads(gameId, apiKey) {
  const response = await fetch(`https://api.itch.io/games/${gameId}/uploads`, {
    headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const payload = await response.json();
  return Array.isArray(payload.uploads) ? payload.uploads : [];
}

async function fileIsComplete(target, size) {
  try {
    return (await stat(target)).size === size;
  } catch (error) {
    return false;
  }
}

async function downloadUpload(upload, target, apiKey) {
  const response = await fetch(`https://api.itch.io/uploads/${upload.id}/download`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
  await mkdir(path.dirname(target), { recursive: true });
  await pipeline(Readable.fromWeb(response.body), createWriteStream(target));
}

async function removeStaleDownloads(expectedPaths) {
  const expected = new Set(expectedPaths);

  const walk = async (directory, relativeDirectory) => {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const target = path.join(directory, entry.name);
      const relative = path.posix.join(relativeDirectory, entry.name);
      if (entry.isDirectory()) {
        await walk(target, relative);
        if (!(await readdir(target)).length) await rm(target, { recursive: true });
      } else if (entry.isFile() && !expected.has(relative)) {
        console.log(`[downloads] removed ${relative}`);
        await rm(target);
      }
    }
  };

  try {
    await walk(downloadRoot, 'assets/downloads');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

async function main() {
  const apiKey = await readApiKey();
  if (!apiKey) throw new Error('ITCHIO_API_KEY is missing');

  const projects = JSON.parse(await readFile(projectsPath, 'utf8'));
  const updated = [];
  const expectedPaths = [];

  for (const project of projects) {
    const uploads = await fetchUploads(project.id, apiKey);

    const eligible = uploads.filter((upload) => {
      const size = Number(upload.size) || 0;
      return size > 0 && size < maxUploadBytes && isWindowsUpload(upload);
    });
    const files = [];

    for (const upload of eligible) {
      const filename = safeFilename(upload.filename);
      const relativePath = path.posix.join('assets', 'downloads', project.slug, filename);
      const target = path.join(projectRoot, 'assets', 'downloads', project.slug, filename);
      const size = Number(upload.size) || 0;

      if (await fileIsComplete(target, size)) {
        console.log(`[downloads] cached ${project.slug}/${filename}`);
      } else {
        console.log(`[downloads] fetching ${project.slug}/${filename} (${(size / 1024 / 1024).toFixed(1)} MB)`);
        await downloadUpload(upload, target, apiKey);
      }

      files.push({
        label: String(upload.filename || 'Download'),
        platform: 'Windows',
        size,
        url: relativePath,
      });
      expectedPaths.push(relativePath);
    }

    const projectData = { ...project };
    delete projectData.downloads;
    updated.push({ ...projectData, files });
  }

  await removeStaleDownloads(expectedPaths);
  await writeFile(projectsPath, `${JSON.stringify(updated, null, 2)}\n`, 'utf8');
  const total = updated.reduce((sum, project) => sum + (project.files || []).length, 0);
  console.log(`[downloads] ${total} file(s) available across ${updated.length} project(s).`);
}

try {
  await main();
} catch (error) {
  console.warn(`[downloads] Skipped: ${error.message}`);
}
