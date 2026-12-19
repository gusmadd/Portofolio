import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envPath = path.join(projectRoot, '.env');
const outputPath = path.join(projectRoot, 'src', 'data', 'projects.json');
const apiUrl = 'https://api.itch.io/profile/games';

const managedFields = new Set([
  'id',
  'title',
  'slug',
  'url',
  'description',
  'coverUrl',
  'published',
  'publishedAt',
  'classification',
  'platforms',
  'downloadsCount',
  'viewsCount',
  'syncedAt',
]);

async function readEnvFile(filePath) {
  let content;
  try {
    content = await readFile(filePath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }

  const values = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    else value = value.replace(/\s+#.*$/, '').trim();
    values[match[1]] = value;
  }
  return values;
}

function slugOf(item) {
  const raw = String(item.url || item.slug || '').trim().replace(/\/+$/, '');
  if (!raw) return '';
  try {
    return new URL(raw).pathname.split('/').filter(Boolean).pop().toLowerCase();
  } catch {
    return raw.split('/').filter(Boolean).pop().toLowerCase();
  }
}

function identityOf(item) {
  return item.id != null ? `id:${item.id}` : `slug:${slugOf(item)}`;
}

async function readExisting() {
  try {
    const raw = (await readFile(outputPath, 'utf8')).replace(/^\uFEFF/, '');
    if (!raw.trim()) return { projects: [], wrapper: null };
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return { projects: parsed, wrapper: null };
    if (parsed && Array.isArray(parsed.projects)) return { projects: parsed.projects, wrapper: parsed };
    return { projects: [], wrapper: null };
  } catch (error) {
    console.warn(`[sync-itch] Could not read ${path.relative(projectRoot, outputPath)}: ${error.message}`);
    return { projects: [], wrapper: null };
  }
}

function mapGame(game) {
  return {
    id: game.id,
    title: game.title,
    slug: slugOf(game),
    url: game.url || '',
    description: game.short_text || '',
    coverUrl: game.cover_url || game.still_cover_url || null,
    published: Boolean(game.published),
    publishedAt: game.published_at || null,
    classification: game.classification || null,
    platforms: Array.isArray(game.traits) ? game.traits : [],
    downloadsCount: game.downloads_count || 0,
    viewsCount: game.views_count || 0,
    syncedAt: new Date().toISOString(),
  };
}

function mergeGame(game, existingProjects) {
  const existing = existingProjects.find((item) => item.id != null && String(item.id) === String(game.id))
    || existingProjects.find((item) => slugOf(item) && slugOf(item) === slugOf(game));
  const generated = mapGame(game);
  if (!existing) return generated;

  const manualFields = Object.fromEntries(
    Object.entries(existing).filter(([key]) => !managedFields.has(key)),
  );
  return { ...generated, ...manualFields };
}

async function main() {
  const fileEnv = await readEnvFile(envPath);
  const apiKey = (process.env.ITCHIO_API_KEY || fileEnv.ITCHIO_API_KEY || '').trim();

  if (!apiKey) {
    console.log('[sync-itch] ITCHIO_API_KEY is missing. Keeping the existing projects.json.');
    return;
  }

  const response = await fetch(apiUrl, {
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
    },
  });

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`itch.io returned a non-JSON response (HTTP ${response.status})`);
  }

  if (!response.ok || payload?.errors?.length) {
    const message = payload?.errors?.join(', ') || `HTTP ${response.status}`;
    throw new Error(`itch.io API error: ${message}`);
  }

  const games = Array.isArray(payload.games) ? payload.games : [];
  const { projects: existingProjects, wrapper } = await readExisting();
  const synced = games.map((game) => mergeGame(game, existingProjects));
  const syncedIds = new Set(synced.map(identityOf));
  const kept = existingProjects.filter((item) => !syncedIds.has(identityOf(item)));
  const projects = [...synced, ...kept];

  await mkdir(path.dirname(outputPath), { recursive: true });
  const output = wrapper ? { ...wrapper, projects } : projects;
  await writeFile(outputPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
  console.log(`[sync-itch] Synced ${synced.length} itch.io game(s) to ${path.relative(projectRoot, outputPath)}.`);
}

try {
  await main();
} catch (error) {
  console.warn(`[sync-itch] Sync skipped: ${error.message}. Keeping the existing projects.json.`);
}
