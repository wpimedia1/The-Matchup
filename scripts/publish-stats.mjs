import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LEAGUES } from '../public/leagues.js';

const ref = 'refs/heads/stats-data';

// Each runner has only its own files. Rebuild the Git index from the latest
// branch on each attempt so simultaneous pushes retain the other league.
export async function publishStats(league, directory, remote) {
  if (!['nba', 'nfl'].includes(league)) throw new Error('Expected nba or nfl');
  const files = [];
  let generatedAt;
  for (const team of Object.values(LEAGUES[league].teams)) {
    if (!/^[A-Z0-9]+$/.test(team)) throw new Error('Invalid team');
    const file = league + '/' + team + '.json';
    const summary = JSON.parse(await readFile(join(directory, file), 'utf8'));
    generatedAt ??= summary.generatedAt;
    if (summary.schema !== 1 || summary.team !== team || summary.league !== league ||
        summary.generatedAt !== generatedAt || !Number.isFinite(Date.parse(generatedAt)) ||
        !Array.isArray(summary.players) || !summary.players.length) throw new Error('Incomplete statistics for ' + team);
    files.push(file);
  }
  const git = (...args) => execFileSync('git', args, { cwd: directory, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git('init', '--quiet', '-b', 'stats-data');
  git('config', 'user.name', 'github-actions[bot]');
  git('config', 'user.email', '41898282+github-actions[bot]@users.noreply.github.com');
  for (let attempt = 0; ; attempt++) {
    try {
      const exists = git('ls-remote', '--refs', remote, ref);
      const parents = [];
      if (exists) {
        git('fetch', '--quiet', '--no-tags', '--depth=1', remote, ref);
        git('read-tree', 'FETCH_HEAD');
        parents.push('-p', 'FETCH_HEAD');
      } else {
        git('read-tree', '--empty');
        git('add', '--', 'README.md');
      }
      // Stage only the expected files, never deletions or unrelated build output.
      git('add', '--', ...files);
      const tree = git('write-tree');
      if (exists && tree === git('rev-parse', 'FETCH_HEAD^{tree}')) return;
      const commit = git('commit-tree', tree, ...parents, '-m', 'Refresh ' + league.toUpperCase() + ' recent-form summaries');
      git('push', '--quiet', remote, commit + ':' + ref);
      console.log(`Published ${files.length} ${league.toUpperCase()} team summaries at ${commit}.`);
      return;
    } catch (error) {
      if (attempt >= 2) throw error;
      console.warn('Publication interrupted. Retrying against the latest stats-data commit.');
      await sleep(2000 * (attempt + 1));
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const repo = process.env.REPOSITORY;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || '')) throw new Error('Invalid repository');
  await publishStats(process.argv[2], fileURLToPath(new URL('../dist/stats/', import.meta.url)), 'https://github.com/' + repo + '.git');
}
