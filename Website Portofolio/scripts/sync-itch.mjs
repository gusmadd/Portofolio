import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envPath = path.join(projectRoot, '.env');
const outputPath = path.join(projectRoot, 'src', 'data', 'projects.json');
const apiUrl = 'https://api.itch.io/profile/games';

const EXCLUDED_SLUGS = new Set([
  'shooterr-eahhhh',
  'last-chance',
  'spacejam',
  'sokoban-atp',
]);

const managedFields = new Set([
  'id',
  'title',
  'slug',
  'url',
  'description',
  'descriptionHtml',
  'coverUrl',
  'published',
  'publishedAt',
  'classification',
  'platforms',
  'downloadsCount',
  'viewsCount',
  'screenshots',
  'trailerUrl',
  'embedUrl',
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

function isExcluded(item) {
  return EXCLUDED_SLUGS.has(slugOf(item));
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

async function writeProjects(projects, wrapper) {
  await mkdir(path.dirname(outputPath), { recursive: true });
  const output = wrapper ? { ...wrapper, projects } : projects;
  await writeFile(outputPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
}

function decodeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&#(?:39|0x27);/gi, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/&#(x[\da-f]+|\d+);/gi, (entity, code) => {
      const codePoint = Number.parseInt(code[0].toLowerCase() === 'x' ? code.slice(1) : code, code[0].toLowerCase() === 'x' ? 16 : 10);
      return codePoint <= 0x10ffff && !(codePoint >= 0xd800 && codePoint <= 0xdfff)
        ? String.fromCodePoint(codePoint)
        : entity;
    });
}

function htmlToText(html) {
  return decodeHtml(String(html || '')
    .replace(/class\s*=\s*["'][^"']*formatted_description[^"']*["']\s*>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<\/(?:p|li|div|h[1-6])\s*>/gi, '\n')
    .replace(/<div\b[^>]*>?/gi, '\n')
    .replace(/<[^>]+>/g, ''))
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function scrapeGamePage(html) {
  const details = { description: '', descriptionHtml: '', screenshots: [], trailerUrl: '', embedUrl: '' };
  if (!html) return details;

  const descriptionWrapper = html.match(/<div\b[^>]*class=["'][^"']*formatted_description[^"']*["'][^>]*>/i);
  if (descriptionWrapper) {
    const tail = html.slice(descriptionWrapper.index + descriptionWrapper[0].length);
    const stopMarkers = [
      'class="more_information_toggle"',
      'class="uploads"',
      'class="game_comments_widget"',
      'class="right_col column"',
    ];
    let stop = tail.length;
    stopMarkers.forEach((marker) => {
      const position = tail.indexOf(marker);
      if (position !== -1 && position < stop) stop = position;
    });
    details.descriptionHtml = tail.slice(0, stop).trim();
    details.description = htmlToText(details.descriptionHtml);
  }

  const screenshotPattern = /<a\s+href="([^"]+)"[^>]*>\s*<img[^>]*class="screenshot"[^>]*>/gi;
  let screenshotMatch;
  while ((screenshotMatch = screenshotPattern.exec(html)) !== null) {
    const url = decodeHtml(screenshotMatch[1]);
    if (/^https?:\/\//i.test(url) && !details.screenshots.includes(url)) details.screenshots.push(url);
  }

  const videoSection = html.match(/<div class="video_embed">([\s\S]*?)<\/div>/i);
  if (videoSection) {
    const source = videoSection[1].match(/(?:src|href)="([^"]+)"/i);
    if (source) {
      let url = decodeHtml(source[1]);
      if (url.startsWith('//')) url = `https:${url}`;
      if (/youtube|youtu\.be|vimeo|\.mp4|\.webm/i.test(url)) details.trailerUrl = url;
    }
  }

  const iframePlaceholder = html.match(/data-iframe="([^"]+)"/i);
  if (iframePlaceholder) {
    const iframeHtml = decodeHtml(iframePlaceholder[1]);
    const source = iframeHtml.match(/src="([^"]+)"/i);
    if (source) {
      let url = decodeHtml(source[1]);
      if (url.startsWith('//')) url = `https:${url}`;
      if (/^https?:\/\//i.test(url)) details.embedUrl = url;
    }
  }

  return details;
}

async function fetchGamePage(game) {
  const url = String(game.url || '').trim();
  if (!/^https?:\/\//i.test(url)) return '';
  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; portfolio-sync/1.0)' },
    });
    if (!response.ok) return '';
    return await response.text();
  } catch (error) {
    console.warn(`[sync-itch] Could not fetch ${url}: ${error.message}`);
    return '';
  }
}

function mapGame(game, details = {}) {
  return {
    id: game.id,
    title: game.title,
    slug: slugOf(game),
    url: game.url || '',
    description: String(details.description || '').trim() || game.short_text || '',
    descriptionHtml: String(details.descriptionHtml || '').trim(),
    coverUrl: game.cover_url || game.still_cover_url || null,
    published: Boolean(game.published),
    publishedAt: game.published_at || null,
    classification: game.classification || null,
    platforms: Array.isArray(game.traits) ? game.traits : [],
    downloadsCount: game.downloads_count || 0,
    viewsCount: game.views_count || 0,
    screenshots: Array.isArray(details.screenshots) ? details.screenshots : [],
    trailerUrl: details.trailerUrl || '',
    embedUrl: details.embedUrl || '',
    syncedAt: new Date().toISOString(),
  };
}

function mergeGame(game, existingProjects, details) {
  const existing = existingProjects.find((item) => item.id != null && String(item.id) === String(game.id))
    || existingProjects.find((item) => slugOf(item) && slugOf(item) === slugOf(game));
  const generated = mapGame(game, details);
  if (!existing) return generated;

  const manualFields = Object.fromEntries(
    Object.entries(existing).filter(([key]) => !managedFields.has(key)),
  );
  return {
    ...generated,
    ...manualFields,
    descriptionHtml: generated.descriptionHtml || existing.descriptionHtml || '',
  };
}

async function main() {
  const fileEnv = await readEnvFile(envPath);
  const apiKey = (process.env.ITCHIO_API_KEY || fileEnv.ITCHIO_API_KEY || '').trim();
  const { projects: existingProjects, wrapper } = await readExisting();
  const existing = existingProjects.filter((item) => !isExcluded(item));
  const removedCount = existingProjects.length - existing.length;

  if (!apiKey) {
    console.log('[sync-itch] ITCHIO_API_KEY is missing. Keeping the existing projects.json.');
    if (removedCount) {
      await writeProjects(existing, wrapper);
      console.log(`[sync-itch] Removed ${removedCount} excluded project(s).`);
    }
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
  const allowedGames = games.filter((game) => !isExcluded(game));
  const synced = [];
  for (const game of allowedGames) {
    const html = await fetchGamePage(game);
    synced.push(mergeGame(game, existing, scrapeGamePage(html)));
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  const syncedIds = new Set(synced.map(identityOf));
  const kept = existing.filter((item) => !syncedIds.has(identityOf(item)));
  const projects = [...synced, ...kept];

  await writeProjects(projects, wrapper);
  console.log(`[sync-itch] Synced ${synced.length} itch.io game(s) and removed ${removedCount} excluded project(s) to ${path.relative(projectRoot, outputPath)}.`);
}

try {
  await main();
} catch (error) {
  console.warn(`[sync-itch] Sync skipped: ${error.message}. Keeping the existing projects.json.`);
}
