#!/usr/bin/env -S node --experimental-strip-types
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const BOULDERS_DIR = './data/gym_boulders';
const OUTPUT_PATH = './data/solna-removal-dates.json';
const SOLNA_GYM_ID = 69;
const DELAY_MS = 150;
const SAVE_EVERY = 25;

const USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const getCookie = async (): Promise<string> => {
  if (process.env.COOKIE) return process.env.COOKIE.trim();
  try {
    return (await fs.readFile('8a-cookie.txt', 'utf-8')).trim();
  } catch {
    throw new Error('Provide Cookie header via COOKIE env var or ./8a-cookie.txt');
  }
};

const fetchRemovalDate = async (id: number, cookie: string): Promise<{ status: number; date: string | null }> => {
  const url = `https://www.8a.nu/api/unification/v1/web/gym_boulders/${id}`;
  const { stdout } = await execFileAsync('curl', [
    '-s',
    '--compressed',
    '-w',
    '\n%{http_code}',
    url,
    '-H',
    `User-Agent: ${USER_AGENT}`,
    '-H',
    'Accept: application/json',
    '-H',
    `Cookie: ${cookie}`,
  ]);

  const lastNewline = stdout.lastIndexOf('\n');
  const body = lastNewline === -1 ? stdout : stdout.slice(0, lastNewline);
  const status = Number(stdout.slice(lastNewline + 1).trim());

  if (status !== 200) {
    return { status, date: null };
  }
  const data = JSON.parse(body);
  return { status, date: data.archived_at ?? null };
};

async function main() {
  const cookie = await getCookie();

  let dates: Record<string, string | null> = {};
  try {
    dates = JSON.parse(await fs.readFile(OUTPUT_PATH, 'utf-8'));
  } catch {
    // start fresh
  }

  const files = await fs.readdir(BOULDERS_DIR);
  const todo: number[] = [];
  for (const file of files) {
    if (!file.endsWith('.json')) continue;
    const b = JSON.parse(await fs.readFile(path.join(BOULDERS_DIR, file), 'utf-8'));
    if (b.gym_id === SOLNA_GYM_ID && b.archived && !(String(b.id) in dates)) {
      todo.push(b.id);
    }
  }
  todo.sort((a, b) => a - b);

  console.log(`Already cached: ${Object.keys(dates).length}. Remaining archived Solna boulders: ${todo.length}.`);
  if (todo.length === 0) return;

  for (let i = 0; i < todo.length; i++) {
    const id = todo[i];
    const { status, date } = await fetchRemovalDate(id, cookie);

    if (status === 403 || status === 429) {
      process.stdout.write('\n');
      console.warn(`Blocked at ${i} (HTTP ${status}) for ID ${id}. Saving progress and exiting.`);
      break;
    }

    if (status === 200) {
      dates[String(id)] = date;
    } else if (status === 404 || status === 410) {
      dates[String(id)] = null;
    } else {
      process.stdout.write('\n');
      console.warn(`Unexpected HTTP ${status} for ID ${id}, skipping.`);
    }

    process.stdout?.clearLine?.(0);
    process.stdout?.cursorTo?.(0);
    process.stdout.write(`Progress: ${i + 1} / ${todo.length} (${id} => ${date ?? 'none'})`);

    if ((i + 1) % SAVE_EVERY === 0) {
      await fs.writeFile(OUTPUT_PATH, JSON.stringify(dates, null, 2));
    }

    await sleep(DELAY_MS);
  }

  await fs.writeFile(OUTPUT_PATH, JSON.stringify(dates, null, 2));
  process.stdout.write('\n');
  console.log(`Saved ${Object.keys(dates).length} entries to ${OUTPUT_PATH}.`);
}

main();
