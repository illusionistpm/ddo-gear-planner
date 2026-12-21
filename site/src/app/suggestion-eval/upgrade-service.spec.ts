/**
 * The Upgrades view's search (UpgradeSwapsService) run over exported builds: how often it finds an
 * upgrade or a one-loss trade, and how long it takes. Not a test; skipped unless UPGRADE_SERVICE_BUILDS
 * names an export from tools/build-stats/export-builds.mjs:
 *
 *   UPGRADE_SERVICE_BUILDS=$PWD/../tools/build-stats/builds.local.json UPGRADE_SERVICE_SAMPLE=60 \
 *   UPGRADE_SERVICE_REPORT=/tmp/upgrade-service.json \
 *     npx ng test --watch=false --include src/app/suggestion-eval/upgrade-service.spec.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { TestBed } from '@angular/core/testing';

import { BuildUrlCodecService } from '../build/build-url-codec.service';
import type { ParamsAdapter } from '../build/query-params.service';
import { EquippedService } from '../planner/equipped.service';
import { FiltersService } from '../planner/filters.service';
import { UpgradeSwapsService } from '../planner/upgrade-swaps.service';

const BUILDS_FILE = process.env['UPGRADE_SERVICE_BUILDS'];
const REPORT_FILE = process.env['UPGRADE_SERVICE_REPORT'];
const SAMPLE = Number(process.env['UPGRADE_SERVICE_SAMPLE'] || 60);
/** Every nth finished build, so a sample spreads over the export. */
const STRIDE = Number(process.env['UPGRADE_SERVICE_STRIDE'] || 12);

function adapterFor(record: Record<string, string | string[]>): ParamsAdapter {
  return {
    keys: Object.keys(record),
    get: key => {
      const value = record[key];
      return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
    },
    getAll: key => {
      const value = record[key];
      return Array.isArray(value) ? value : (value === undefined ? [] : [value]);
    },
  };
}

describe.skipIf(!BUILDS_FILE)('upgrade service on saved builds', () => {
  it('finds swaps', async () => {
    const exported: { builds: Array<{ blob: string }> } = JSON.parse(readFileSync(BUILDS_FILE!, 'utf8'));
    TestBed.configureTestingModule({});
    const codec = TestBed.inject(BuildUrlCodecService);
    const filters = TestBed.inject(FiltersService);
    const equipped = TestBed.inject(EquippedService);
    const service = TestBed.inject(UpgradeSwapsService);
    const slotNames = equipped.getSlotNames();
    const result = { builds: 0, withUpgrade: 0, withTradeOnly: 0, msTotal: 0, msMax: 0, upgradesPerBuild: [] as number[],
      blobMismatch: 0, slotsWithUpgrade: {} as Record<string, number> };
    let finished = -1;
    for (const build of exported.builds) {
      const params = codec.decode(build.blob);
      if (!params) {
        continue;
      }
      const adapter = adapterFor(params);
      filters.updateFromParams(adapter);
      equipped.updateFromParams(adapter);
      const slots = equipped.getSlotsSnapshot();
      const filled = slotNames.filter(slot => slots.get(slot));
      const levels = filled.map(slot => slots.get(slot)!.ml).sort((a, b) => a - b);
      if (filled.length < 9 || (levels[Math.floor(levels.length / 2)] ?? 0) < 28) {
        continue;
      }
      finished++;
      if (finished % STRIDE) {
        continue;
      }
      const started = performance.now();
      const search = (await service.find())!;
      const ms = performance.now() - started;
      if (filled.some(slot => search.before.snapshot.slots.get(slot)?.name !== slots.get(slot)!.name)) {
        result.blobMismatch++;
      }
      result.builds++;
      result.msTotal += ms;
      result.msMax = Math.max(result.msMax, ms);
      const upgrades = search.swaps.filter(swap => !swap.lowered.length);
      result.upgradesPerBuild.push(upgrades.length);
      if (upgrades.length) {
        result.withUpgrade++;
      } else if (search.swaps.length) {
        result.withTradeOnly++;
      }
      for (const slot of new Set(upgrades.map(swap => swap.slot))) {
        result.slotsWithUpgrade[slot] = (result.slotsWithUpgrade[slot] ?? 0) + 1;
      }
      if (result.builds >= SAMPLE) {
        break;
      }
    }
    const report = JSON.stringify({ ...result, msMean: Math.round(result.msTotal / result.builds) }, null, 1);
    if (REPORT_FILE) {
      writeFileSync(REPORT_FILE, report);
    }
    expect(result.builds).toBeGreaterThan(0);
  }, 3_600_000);
});
