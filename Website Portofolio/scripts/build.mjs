import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = join(root, 'dist');

function readEnvFile(filePath) {
  if (!existsSync(filePath)) return {};

  return readFileSync(filePath, 'utf8').split(/\r?\n/).reduce((env, line) => {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match) return env;

    let value = match[2];
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, '');
    }

    env[match[1]] = value;
    return env;
  }, {});
}

const localEnv = readEnvFile(join(root, '.env'));
const accessKey = process.env.VITE_WEB3FORMS_ACCESS_KEY || localEnv.VITE_WEB3FORMS_ACCESS_KEY;

if (!accessKey) {
  throw new Error('VITE_WEB3FORMS_ACCESS_KEY is required to build the contact form.');
}

mkdirSync(output, { recursive: true });
for (const directory of ['assets', 'css', 'js', 'src/data']) {
  cpSync(join(root, directory), join(output, directory), { recursive: true });
}
cpSync(join(root, 'index.html'), join(output, 'index.html'));

writeFileSync(
  join(output, 'js/contact-config.js'),
  `window.portfolioContactConfig = Object.freeze({ web3FormsAccessKey: ${JSON.stringify(accessKey)} });\n`,
  'utf8'
);

console.log('Static portfolio built successfully in dist/.');
