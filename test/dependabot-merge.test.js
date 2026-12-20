import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mergeEnabled, permittedChange, requestReview, review } from '../scripts/dependabot-merge.mjs';

const repo = { full_name: 'wpimedia1/The-Matchup' };
const bot = { id: 49699333, login: 'dependabot[bot]' };
const owner = { login: 'wpimedia1' };
const now = Date.parse('2026-12-20T12:00:00Z');
const base = 'a'.repeat(40), head = 'b'.repeat(40);
function manifests(version) {
  const root = { devDependencies: { wrangler: version } };
  return {
    'package.json': JSON.stringify(root, null, 2),
    'package-lock.json': JSON.stringify({ lockfileVersion: 3, packages: {
      '': root, 'node_modules/wrangler': { version, dev: true,
        resolved: 'https://registry.npmjs.org/wrangler/-/wrangler-' + version + '.tgz',
        integrity: 'sha512-' + 'x'.repeat(86) + '==' },
    } }),
  };
}
function fixture() {
  const pr = { user: bot, base: { repo, ref: 'main', sha: base },
    head: { repo, ref: 'dependabot/npm_and_yarn/wrangler-4.175.0', sha: head },
    commits: 1, changed_files: 2, state: 'open', draft: false, merged: false, mergeable: true,
    mergeable_state: 'clean', labels: [], requested_reviewers: [], created_at: new Date(now).toISOString() };
  const commit = { sha: head, author: bot, committer: { login: 'web-flow' },
    commit: { verification: { verified: true } }, parents: [{ sha: base }] };
  const before = manifests('4.173.1'), after = manifests('4.175.0');
  const checks = ['Tests (22)', 'Tests (24)', 'Tests (26)', 'Container', 'CodeQL', 'CodeQL'].map((name, i) =>
    ({ name, status: 'completed', conclusion: 'success', app: { id: i === 5 ? 57789 : 15368 }, head_sha: head }));
  const state = { pr, commit, before, after, checks, writes: [], latest: structuredClone(pr), events: [], reviews: [] };
  let reads = 0;
  state.api = (path, body, method) => {
    if (path === '/pulls/1') return reads++ ? state.latest : pr;
    if (path === '/pulls/1/commits') return [commit];
    if (path === '/pulls/1/files') return Object.keys(after).map(filename => ({ filename, status: 'modified' }));
    if (path.startsWith('/contents/')) {
      const [key, ref] = path.slice(10).split('?ref=');
      return { type: 'file', encoding: 'base64', content: Buffer.from((ref === base ? before : after)[key]).toString('base64') };
    }
    if (path.startsWith('/commits/' + head + '/check-runs')) return { total_count: checks.length, check_runs: checks };
    if (path === '/issues/1/events?per_page=100') return state.events;
    if (path === '/pulls/1/reviews?per_page=100') return state.reviews;
    if (path === '/pulls/1/requested_reviewers') {
      assert.equal(method, 'POST');
      state.writes.push(body);
      state.latest.requested_reviewers.push(owner);
      return state.latest;
    }
    if (path === '/pulls/1/merge') { state.writes.push(body); return { merged: true, sha: 'merged' }; }
    throw new Error('Unexpected request ' + path);
  };
  return state;
}

test('only a live, green Dependabot update requests a squash of the verified head', () => {
  const dry = fixture();
  assert.match(review(1, dry.api), /dry run/);
  assert.deepEqual(dry.writes, []);
  const live = fixture();
  assert.match(review(1, live.api, false), /Merged/);
  assert.deepEqual(live.writes, [{ sha: head, merge_method: 'squash' }]);
});

test('only the merge job reads the protected setting, and cannot accept an override', () => {
  const restricted = () => assert.fail('review token cannot read merge settings');
  assert.equal(mergeEnabled(true, 'true', restricted), true);
  assert.equal(mergeEnabled(true, 'false', restricted), false);
  assert.equal(mergeEnabled(true, '', restricted), true);
  assert.equal(mergeEnabled(false, 'true', () => ({ allow_auto_merge: false })), false);
  assert.throws(() => mergeEnabled(false, 'true', () => ({})), /Cannot read/);
});

test('only root dependency files defer owner requests', () => {
  const rules = readFileSync(new URL('../.github/CODEOWNERS', import.meta.url), 'utf8')
    .split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#'));
  assert.deepEqual(rules, ['* @wpimedia1', '/package.json', '/package-lock.json', '/Dockerfile']);
});

test('automatic updates, pending checks and normal rebases do not request a review', () => {
  for (const change of [
    () => {},
    s => { s.checks.pop(); },
    s => { s.checks[0].status = 'in_progress'; },
    s => { s.commit.parents[0].sha = 'c'.repeat(40); },
    s => {
      for (const [files, digest] of [[s.before, 'a'], [s.after, 'b']]) {
        delete files['package.json'];
        delete files['package-lock.json'];
        files.Dockerfile = 'FROM node:26-bookworm-slim@sha256:' + digest.repeat(64) + '\n';
      }
      s.pr.changed_files = 1;
    },
  ]) {
    const s = fixture(); change(s);
    assert.match(requestReview(1, s.api, false, true, now), /^Quiet/);
    assert.deepEqual(s.writes, []);
  }
});

test('request owner review once for failures, unsafe changes, humans, paused merges or stalled PRs', () => {
  for (const change of [
    s => { s.checks[0].conclusion = 'failure'; },
    s => { s.checks[5].conclusion = 'action_required'; },
    s => { Object.assign(s.after, manifests('5.0.0')); },
    s => { s.latest.mergeable = false; },
    s => { s.commit.commit.verification.verified = false; },
    s => { s.pr.user = { login: 'contributor' }; },
    s => { s.enabled = false; },
    s => { s.checks.pop(); s.pr.created_at = new Date(now - 86400000).toISOString(); },
  ]) {
    const s = fixture(); change(s);
    requestReview(1, s.api, false, s.enabled, now);
    requestReview(1, s.api, false, s.enabled, now);
    assert.deepEqual(s.writes, [{ reviewers: [owner.login] }], change.toString());
  }
});

test('no duplicate, self, draft, closed, unrelated, stale or dry-run review requests', () => {
  for (const change of [
    s => { s.pr.requested_reviewers = [owner]; },
    s => { s.events.push({ event: 'review_request_removed', requested_reviewer: owner }); },
    s => { s.reviews.push({ user: owner }); },
    s => { s.pr.user = owner; },
    s => { s.pr.draft = true; },
    s => { s.pr.state = 'closed'; },
    s => { s.pr.base.ref = 'stats-data'; },
    s => { s.after['.github/workflows/ci.yml'] = 'changed'; s.pr.changed_files++; },
    s => { s.latest.head.sha = 'c'.repeat(40); },
    s => { s.latest.state = 'closed'; },
    s => { s.dryRun = true; },
  ]) {
    const s = fixture(); change(s);
    s.checks[0].conclusion = 'failure';
    requestReview(1, s.api, !!s.dryRun, true, now);
    assert.deepEqual(s.writes, [], change.toString());
  }
});

test('untrusted, stale, held, sensitive or insufficiently checked PRs cannot merge', () => {
  for (const change of [
    s => { s.pr.user = { ...bot, id: 1 }; },
    s => { s.pr.head.repo = { full_name: 'someone/fork' }; },
    s => { s.pr.base.ref = 'stats-data'; },
    s => { s.commit.commit.verification.verified = false; },
    s => { s.commit.parents = [{ sha: 'c'.repeat(40) }]; },
    s => { s.pr.commits++; },
    s => { s.latest.head.sha = 'c'.repeat(40); },
    s => { s.latest.base.sha = 'c'.repeat(40); },
    s => { s.latest.draft = true; },
    s => { s.latest.labels = [{ name: 'hold' }]; },
    s => { s.latest.mergeable_state = 'blocked'; },
    s => { s.checks[2].conclusion = 'failure'; },
    s => { s.checks[1].status = 'in_progress'; },
    s => { s.checks[0].head_sha = base; },
    s => { s.checks[0].app.id = 123; },
    s => { s.checks.pop(); },
    s => { s.checks.push({ ...s.checks[0], name: 'Another check', conclusion: 'failure' }); },
    s => { s.after['.github/workflows/ci.yml'] = 'changed'; s.pr.changed_files++; },
    s => {
      const manifest = JSON.parse(s.after['package.json']);
      manifest.scripts = { install: 'changed' };
      s.after['package.json'] = JSON.stringify(manifest, null, 2);
    },
    s => { s.after['package-lock.json'] = s.after['package-lock.json'].replace('registry.npmjs.org', 'other.invalid'); },
    s => { s.after['package-lock.json'] = s.after['package-lock.json'].replace('"dev":true', '"dev":true,"hasInstallScript":true'); },
    s => { Object.assign(s.after, manifests('5.0.0')); },
    s => { Object.assign(s.after, manifests('4.173.0')); },
    s => { Object.assign(s.after, manifests('4.175.0-beta')); },
  ]) {
    const s = fixture(); change(s); review(1, s.api, false);
    assert.deepEqual(s.writes, [], change.toString());
  }
});

test('accept patch updates and digest-only rebuilds, never a changed image, tag or instruction', () => {
  assert.ok(permittedChange(manifests('4.175.0'), manifests('4.175.1')));
  const docker = hash => ({ Dockerfile: 'FROM node:26-bookworm-slim@sha256:' + hash.repeat(64) + '\nUSER node\n' });
  assert.ok(permittedChange(docker('a'), docker('b')));
  for (const content of ['FROM other:26', docker('b').Dockerfile.replace('26-', '27-'), docker('b').Dockerfile.replace('USER node', 'USER root')]) {
    assert.equal(permittedChange(docker('a'), { Dockerfile: content }), false);
  }
});
