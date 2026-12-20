import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';

const repo = 'wpimedia1/The-Matchup';
const owner = 'wpimedia1';
const managedFiles = ['Dockerfile', 'package.json', 'package-lock.json'];
const bot = user => user?.id === 49699333 && user.login === 'dependabot[bot]';
const sha = /^[a-f0-9]{40}$/;
const version = /^(\d+)\.(\d+)\.(\d+)$/;
const required = ['Tests (22)', 'Tests (24)', 'Tests (26)', 'Container', 'CodeQL'];

export function trusted(pr, commit) {
  return bot(pr.user) && pr.base.repo.full_name === repo && pr.head.repo?.full_name === repo &&
    pr.base.ref === 'main' && pr.head.ref.startsWith('dependabot/') &&
    pr.commits === 1 && sha.test(pr.head.sha) && commit.sha === pr.head.sha &&
    bot(commit.author) && commit.committer?.login === 'web-flow' && commit.commit.verification.verified === true &&
    commit.parents.length === 1 && commit.parents[0].sha === pr.base.sha;
}

export function permittedChange(before, after) {
  if (!isDeepStrictEqual(Object.keys(before).sort(), Object.keys(after).sort())) return false;
  if (Object.keys(after).length === 1 && Object.hasOwn(after, 'Dockerfile')) {
    const pin = /^FROM node:26-bookworm-slim@sha256:[0-9a-f]{64}\r?\n/;
    return pin.test(before.Dockerfile) && pin.test(after.Dockerfile) &&
      before.Dockerfile !== after.Dockerfile && before.Dockerfile.replace(pin, '') === after.Dockerfile.replace(pin, '');
  }
  if (!isDeepStrictEqual(Object.keys(after).sort(), ['package-lock.json', 'package.json'])) return false;
  const from = JSON.parse(before['package.json']).devDependencies?.wrangler;
  const to = JSON.parse(after['package.json']).devDependencies?.wrangler;
  if (typeof from !== 'string' || typeof to !== 'string' || !version.test(from) || !version.test(to)) return false;
  const [major, minor, patch] = from.split('.').map(Number);
  const [nextMajor, nextMinor, nextPatch] = to.split('.').map(Number);
  if (!major || major !== nextMajor || !(nextMinor > minor || (nextMinor === minor && nextPatch > patch))) return false;
  if (before['package.json'].replace('"wrangler": "' + from + '"', '"wrangler": "' + to + '"') !== after['package.json']) return false;

  const oldLock = JSON.parse(before['package-lock.json']);
  const lock = JSON.parse(after['package-lock.json']);
  if (lock.lockfileVersion !== 3 || oldLock.packages[''].devDependencies.wrangler !== from ||
      lock.packages['node_modules/wrangler']?.version !== to) return false;
  oldLock.packages[''].devDependencies.wrangler = to;
  if (!isDeepStrictEqual(oldLock.packages[''], lock.packages[''])) return false;
  // The project only has development dependencies. Stop for new install hooks,
  // links, unexpected registries or unpinned content in the resolved tree.
  return Object.entries(lock.packages).every(([name, pkg]) => name === '' ||
    (name.startsWith('node_modules/') && pkg.dev === true && !pkg.link &&
      /^https:\/\/registry\.npmjs\.org\//.test(pkg.resolved) &&
      /^sha512-[A-Za-z0-9+/]{86}==$/.test(pkg.integrity) &&
      (!pkg.hasInstallScript || oldLock.packages[name]?.hasInstallScript === true)));
}

export function ready(pr, checkedHead, runs) {
  return pr.state === 'open' && !pr.draft && !pr.merged && pr.mergeable === true &&
    pr.mergeable_state === 'clean' && pr.head.sha === checkedHead && !pr.auto_merge &&
    !pr.labels.some(label => /^(hold|do-not-merge|manual-review)$/i.test(label.name)) &&
    runs.total_count === runs.check_runs.length &&
    runs.check_runs.every(c => c.head_sha === checkedHead && c.status === 'completed' && c.conclusion === 'success') &&
    required.every(name => runs.check_runs.some(c => c.name === name && c.app.id === 15368)) &&
    runs.check_runs.some(c => c.name === 'CodeQL' && c.app.id === 57789);
}

function github(path, body, method = 'PUT') {
  const args = ['api', 'repos/' + repo + path];
  if (body) args.push('--method', method, '--input', '-');
  return JSON.parse(execFileSync('gh', args, {
    encoding: 'utf8', maxBuffer: 4 * 1024 * 1024, input: body ? JSON.stringify(body) : undefined,
  }));
}

function assess(pr, path, api, files) {
  if (!bot(pr.user) || pr.commits !== 1 || pr.changed_files < 1 || pr.changed_files > 2)
    return { attention: true, reason: 'Manual review' };
  const head = pr.head.sha;
  const commits = api(path + '/commits');
  if (commits.length !== 1 || !trusted(pr, commits[0])) {
    // Dependabot rebases automatically after another update lands.
    const behind = commits.length === 1 && commits[0].parents.length === 1 &&
      commits[0].parents[0].sha !== pr.base.sha && pr.mergeable !== false;
    return { attention: !behind, reason: 'Untrusted or outdated head' };
  }
  files ??= api(path + '/files');
  if (files.length !== pr.changed_files || files.some(f => f.status !== 'modified' ||
      !managedFiles.includes(f.filename))) return { attention: true, reason: 'Manual review' };
  // Read immutable blobs as data only. Never check out or run a PR branch.
  const read = ref => Object.fromEntries(files.map(({ filename }) => {
    const blob = api('/contents/' + filename + '?ref=' + ref);
    if (blob.type !== 'file' || blob.encoding !== 'base64') throw new Error('Unexpected file type');
    return [filename, Buffer.from(blob.content, 'base64').toString('utf8')];
  }));
  if (!permittedChange(read(pr.base.sha), read(head)))
    return { attention: true, reason: 'Outside the low-risk policy' };
  const runs = api('/commits/' + head + '/check-runs?filter=latest&per_page=100');
  const latest = api(path);
  if (latest.base.sha !== pr.base.sha || !ready(latest, head, runs)) {
    const failed = runs.check_runs.some(c => c.head_sha === head && c.status === 'completed' &&
      ['failure', 'timed_out', 'action_required', 'startup_failure'].includes(c.conclusion));
    return { attention: failed || latest.mergeable === false || latest.labels.some(l => l.name === 'manual-review'),
      reason: failed ? 'Failed checks' : 'Eligible change, but closed, held, stale or checks incomplete' };
  }
  return { eligible: true, reason: 'Eligible' };
}

function pullPath(number) {
  if (!/^[1-9]\d*$/.test(String(number))) throw new Error('Invalid PR number');
  return '/pulls/' + number;
}

export function review(number, api = github, dryRun = true) {
  const path = pullPath(number);
  const pr = api(path);
  const decision = assess(pr, path, api);
  if (!decision.eligible) return decision.reason;
  if (dryRun) return 'Eligible, dry run only';
  const result = api(path + '/merge', { sha: pr.head.sha, merge_method: 'squash' });
  if (!result.merged) throw new Error('GitHub did not merge the checked head');
  return 'Merged ' + result.sha;
}

function needsOwner(pr) {
  return pr.base.repo.full_name === repo && pr.base.ref === 'main' && pr.state === 'open' &&
    !pr.draft && !pr.merged && pr.user.login !== owner &&
    !pr.requested_reviewers.some(r => r.login === owner);
}

export function requestReview(number, api = github, dryRun = true, enabled = true, now = Date.now()) {
  const path = pullPath(number);
  const pr = api(path);
  if (!needsOwner(pr) || !pr.changed_files || pr.changed_files > managedFiles.length)
    return 'No owner request needed';
  const files = api(path + '/files');
  if (files.length !== pr.changed_files || files.some(f => !managedFiles.includes(f.filename)))
    return 'Covered by CODEOWNERS';

  const decision = assess(pr, path, api, files);
  // Allow pending scans, transient cancellations and automatic rebases to settle.
  const stalled = now - Date.parse(pr.created_at) >= 24 * 60 * 60 * 1000;
  if (enabled && !decision.attention && !stalled) return 'Quiet: ' + decision.reason;

  // Honor reviews and removed requests even after the reviewer leaves the queue.
  const events = api('/issues/' + number + '/events?per_page=100');
  if (events.some(e => e.requested_reviewer?.login === owner) ||
      api(path + '/reviews?per_page=100').some(r => r.user?.login === owner)) return 'Owner already involved';
  const latest = api(path);
  if (!needsOwner(latest) || latest.head.sha !== pr.head.sha || latest.base.sha !== pr.base.sha)
    return 'PR changed during review';
  if (dryRun) return 'Would request review: ' + decision.reason;
  api(path + '/requested_reviewers', { reviewers: [owner] }, 'POST');
  return 'Requested review: ' + decision.reason;
}

export function mergeEnabled(notify, reported, api = github) {
  // GitHub omits allow_auto_merge from responses to the review job's token.
  // If the merge job was skipped, still report failures and manual changes,
  // without assuming that all pending updates require human review.
  if (notify) return reported !== 'false';
  const enabled = api('').allow_auto_merge;
  if (typeof enabled !== 'boolean') throw new Error('Cannot read the repository auto-merge setting');
  return enabled;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const example = process.env.REPLAY_PR;
  const apply = process.env.GITHUB_REPOSITORY === repo && process.env.GITHUB_REF === 'refs/heads/main' &&
    ['workflow_run', 'schedule'].includes(process.env.GITHUB_EVENT_NAME) && !example;
  const notify = process.argv[2] === '--request-review';
  const enabled = mergeEnabled(notify, process.env.AUTO_MERGE_ENABLED);
  if (!notify && process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'enabled=' + enabled + '\n');
  console.log('Repository auto-merge enabled: ' + (notify ? process.env.AUTO_MERGE_ENABLED || 'unknown' : enabled));
  if (!notify && apply && !enabled) {
    console.log('Automatic merging disabled in repository settings.');
  } else {
    const candidates = example ? [{ number: example }] : github('/pulls?state=open&base=main&per_page=100')
      .filter(pr => notify ? needsOwner(pr) : bot(pr.user));
    console.log((apply ? 'Automatic' : 'Read-only') + ' review of ' + candidates.length + ' PR(s)');
    for (const pr of candidates) {
      const result = notify ? requestReview(pr.number, github, !apply, enabled) : review(pr.number, github, !apply);
      console.log('#' + pr.number + ' ' + result);
      if (result.startsWith('Merged ')) break; // Other branches must be current against the new main.
    }
  }
}
