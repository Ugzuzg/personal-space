#!/usr/bin/env -S node --experimental-strip-types
import fs from 'node:fs/promises';
import path from 'node:path';

const SOLNA_GYM_ID = 69;
const SOLNA_BOULDER_SECTOR_ID = 219;
const CUTOFF_DATE = new Date(2025, 2, 1); // 2025-03-01
const WINDOW_RADIUS = 15;
const BOULDERS_DIR = './data/gym_boulders';
const BATCH_SIZE = 500;
const SLEEP_MS = 5 * 60 * 1000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const getAccessToken = async (): Promise<string> => {
  const oldToken = JSON.parse(await fs.readFile('token.json', 'utf-8'));
  const response = await fetch(
    'https://vlatka.vertical-life.info/auth/realms/Vertical-Life/protocol/openid-connect/token',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `grant_type=refresh_token&client_id=vertical-life-android-new&refresh_token=${oldToken.refresh_token}`,
    },
  );
  if (!response.ok) {
    console.log(await response.json());
    throw new Error('Failed to get access token');
  }
  const newToken = await response.json();
  await fs.writeFile('token.json', JSON.stringify(newToken, null, 2));
  return newToken.access_token;
};

const isSolnaBoulder = (boulder: any): boolean =>
  boulder.sector_id === SOLNA_BOULDER_SECTOR_ID || boulder.gym?.id === SOLNA_GYM_ID;

const fetchBoulderOrNull = async (token: string, id: number): Promise<any | null> => {
  const response = await fetch(`https://vlcapi.vertical-life.info/gym_boulders/${id}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
  });

  if (response.status === 404 || response.status === 410) {
    return null;
  }
  if (!response.ok) {
    throw new Error(`Failed to fetch boulder ${id}: ${response.status}`);
  }
  return await response.json();
};

const mergeRanges = (ranges: Array<[number, number]>): Array<[number, number]> => {
  if (ranges.length === 0) return [];
  const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const [start, end] = sorted[i];
    const last = merged[merged.length - 1];
    if (start <= last[1] + 1) {
      last[1] = Math.max(last[1], end);
    } else {
      merged.push([start, end]);
    }
  }
  return merged;
};

async function main() {
  const files = await fs.readdir(BOULDERS_DIR);
  const existingIds = new Set<number>();
  const seedIds: number[] = [];

  for (const file of files) {
    if (!file.endsWith('.json')) continue;
    const boulder = JSON.parse(await fs.readFile(path.join(BOULDERS_DIR, file), 'utf-8'));
    existingIds.add(boulder.id);

    if (!isSolnaBoulder(boulder)) continue;

    const dateStr = boulder.set_at ?? boulder.created_at;
    if (dateStr && new Date(dateStr) < CUTOFF_DATE) {
      seedIds.push(boulder.id);
    }
  }

  const ranges = mergeRanges(seedIds.map((id) => [Math.max(1, id - WINDOW_RADIUS), id + WINDOW_RADIUS]));
  const idsToScan: number[] = [];
  for (const [start, end] of ranges) {
    for (let id = start; id <= end; id++) {
      if (!existingIds.has(id)) {
        idsToScan.push(id);
      }
    }
  }

  console.log(`Found ${seedIds.length} Solna seed boulders before ${CUTOFF_DATE.toISOString().slice(0, 10)}.`);
  console.log(`Merged into ${ranges.length} ranges (${idsToScan.length} uncached IDs to scan).`);

  if (idsToScan.length === 0) return;

  let token = await getAccessToken();
  let found = 0;

  for (let i = 0; i < idsToScan.length; i++) {
    if (i > 0 && i % BATCH_SIZE === 0) {
      process.stdout.write('\n');
      console.log(`Processed ${i} boulders. Sleeping 5 minutes before renewing token...`);
      await sleep(SLEEP_MS);
      token = await getAccessToken();
    }

    const id = idsToScan[i];
    process.stdout?.clearLine?.(0);
    process.stdout?.cursorTo?.(0);
    process.stdout.write(`Scanning: ${i + 1} / ${idsToScan.length} (found ${found} Solna boulders)`);

    const boulder = await fetchBoulderOrNull(token, id);
    if (boulder) {
      await fs.writeFile(path.join(BOULDERS_DIR, `${id}.json`), JSON.stringify(boulder, null, 2));
      if (isSolnaBoulder(boulder)) {
        found++;
      }
    }
  }

  process.stdout.write('\n');
  console.log(`Done. Saved ${found} new Solna boulders.`);
}

main();
