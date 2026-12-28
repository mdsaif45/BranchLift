import { test, beforeEach, afterEach } from 'node:test';
import * as assert from 'node:assert/strict';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { GitClient, GitError } from '../git/GitClient';
import { LineEdit, branchLinesForLocal, planLineTransfer } from '../git/lineTransfer';

let root: string;
let client: GitClient;

const git = (...args: string[]) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: 'pipe' });
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
const exists = (file: string) => fs.existsSync(path.join(root, file));
const write = (file: string, content: string) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
};
const commit = (message: string) => { git('add', '-A'); git('commit', '-qm', message); };
const status = () => git('status', '--porcelain', '--untracked-files=all').split('\n').filter(Boolean).sort();

beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'branchlift-test-'));
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'test@example.com');
    git('config', 'user.name', 'Test');
    git('config', 'core.autocrlf', 'false');
    write('src/changed.txt', '\n\none\ntwo\n\n');
    write('src/gone.txt', 'gone\n');
    write('src/old.txt', 'a file that gets renamed\n');
    write('src/café #1.txt', 'x\n');
    write('src/[id].txt', 'x\n');
    commit('base');
    git('checkout', '-qb', 'feature');
    write('src/changed.txt', '\n\none\ntwo feature\n\n');
    write('src/added.txt', 'added\n');
    write('src/café #1.txt', 'y\n');
    write('src/[id].txt', 'y\n');
    git('rm', '-q', 'src/gone.txt');
    git('mv', 'src/old.txt', 'src/new.txt');
    commit('feature');
    git('checkout', '-q', 'main');
    write('src/main-only.txt', 'only on main\n');
    commit('main moves on');
    client = new GitClient(root);
});

afterEach(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

test('lists special file names as they are, and a rename as delete plus add', async () => {
    const changes = await client.getChangedFiles('feature');
    assert.deepEqual(changes.map(c => `${c.status} ${c.file}`).sort(), [
        'A src/added.txt', 'A src/new.txt', 'D src/gone.txt', 'D src/old.txt',
        'M src/[id].txt', 'M src/café #1.txt', 'M src/changed.txt'
    ].sort());
});

test('getting a folder applies the listed changes and nothing else', async () => {
    await client.getChanges('feature', await client.getChangedFiles('feature'));
    assert.equal(read('src/main-only.txt'), 'only on main\n');
    assert.equal(read('src/new.txt'), 'a file that gets renamed\n');
    assert.equal(read('src/café #1.txt'), 'y\n');
    assert.equal(read('src/[id].txt'), 'y\n');
    assert.equal(exists('src/old.txt'), false);
    assert.equal(exists('src/gone.txt'), false);
    assert.equal(status().length, 7);
});

test('getting a file leaves its neighbours alone, and getting it twice is harmless', async () => {
    const change = [{ status: 'D', file: 'src/gone.txt' }];
    await client.getChanges('feature', change);
    assert.deepEqual(status(), [' D src/gone.txt']);
    git('add', '-A');
    await client.getChanges('feature', change);
});

const listed = async (branch = 'feature') => (await client.getChangedFiles(branch)).map(c => `${c.status} ${c.file}`).sort();

test('files that are already taken are not listed again', async () => {
    const all = await listed();
    const take = ['src/added.txt', 'src/gone.txt', 'src/café #1.txt'];
    await client.getChanges('feature', (await client.getChangedFiles('feature')).filter(c => take.includes(c.file)));
    const rest = all.filter(c => !take.includes(c.substring(2)));
    assert.equal(rest.length, 4);
    assert.deepEqual(await listed(), rest, 'not committed yet');
    commit('taken');
    assert.deepEqual(await listed(), rest, 'committed');

    write('src/added.txt', 'edited since\n');
    write('src/gone.txt', 'back again\n');
    write('src/changed.txt', 'my edit\n');
    assert.deepEqual(await listed(), all.filter(c => c !== 'M src/café #1.txt'), 'different again');
});

test('line endings do not make a taken file look different', async () => {
    git('checkout', '-q', 'feature');
    write('src/crlf.txt', 'stored with CRLF\r\n');
    commit('crlf');
    git('checkout', '-q', 'main');
    git('config', 'core.autocrlf', 'true');
    await client.getChanges('feature', await client.getChangedFiles('feature'));
    assert.equal(read('src/added.txt'), 'added\r\n');
    assert.equal(read('src/crlf.txt'), 'stored with CRLF\r\n');
    assert.deepEqual(await listed(), []);
});

test('a rename that only changes case always lists both halves', async () => {
    git('checkout', '-q', 'feature');
    git('mv', 'src/changed.txt', 'src/Changed.txt');
    commit('case');
    git('checkout', '-q', 'main');
    write('src/changed.txt', '\n\none\ntwo feature\n\n');
    const both = (await listed()).filter(c => /changed/i.test(c));
    assert.deepEqual(both, ['A src/Changed.txt', 'D src/changed.txt']);
});

test('a file that only became executable is still listed', { skip: process.platform === 'win32' }, async () => {
    git('checkout', '-q', 'feature');
    fs.chmodSync(path.join(root, 'src/new.txt'), 0o755);
    commit('chmod');
    git('checkout', '-q', 'main');
    write('src/new.txt', 'a file that gets renamed\n');
    assert.ok((await listed()).includes('A src/new.txt'));
    fs.chmodSync(path.join(root, 'src/new.txt'), 0o755);
    assert.ok(!(await listed()).includes('A src/new.txt'));
});

test('fails instead of deleting when the branch no longer has the file', async () => {
    await assert.rejects(client.getChanges('feature', [{ status: 'M', file: 'src/main-only.txt' }]));
    assert.equal(exists('src/main-only.txt'), true);
});

test('reports uncommitted, untracked and ignored files that would be lost, and deletions', async () => {
    const changes = await client.getChangedFiles('feature');
    assert.deepEqual(await client.getLosses(changes.filter(c => c.status !== 'D')), { uncommitted: [], deleted: [] });

    write('src/changed.txt', 'my edit\n');
    write('src/added.txt', 'mine, untracked\n');
    write('src/new.txt', 'mine, ignored\n');
    write('.gitignore', 'new.txt\n');
    const losses = await client.getLosses(changes);
    assert.deepEqual(losses.uncommitted.sort(), ['src/added.txt', 'src/changed.txt', 'src/new.txt']);
    assert.deepEqual(losses.deleted.sort(), ['src/gone.txt', 'src/old.txt']);
});

test('handles more files than fit on one command line', async () => {
    git('checkout', '-q', 'feature');
    for (let i = 0; i < 600; i++) {
        write(`many/${'long-name-'.repeat(8)}${i}.txt`, `${i}\n`);
    }
    commit('many');
    git('checkout', '-q', 'main');
    const changes = await client.getChangedFiles('feature', undefined);
    assert.deepEqual((await client.getLosses(changes)).uncommitted, []);
    await client.getChanges('feature', changes);
    assert.equal(fs.readdirSync(path.join(root, 'many')).length, 600);
});

test('works when a subfolder of the repository is opened', async () => {
    write('other/a.txt', 'x\n');
    commit('other');
    const sub = new GitClient(path.join(root, 'src'));
    assert.equal(await sub.getRoot(), path.resolve(root));
    const changes = await sub.getChangedFiles('feature', path.join(root, 'src'));
    assert.equal(changes.length, 7);
    assert.deepEqual(await sub.getChangedFiles('feature', path.join(root, 'other')), []);
    await sub.getChanges('feature', [{ status: 'M', file: 'src/changed.txt' }]);
    assert.equal(read('src/changed.txt'), '\n\none\ntwo feature\n\n');
});

test('returns the exact bytes of a branch file', async () => {
    assert.equal((await client.getFileContent('feature', 'src/changed.txt')).toString(), '\n\none\ntwo feature\n\n');
    const bytes = Buffer.from([0xff, 0xfe, 0x41, 0x00, 0xe9, 0x00, 0x80, 0x0d]);
    git('checkout', '-q', 'feature');
    fs.writeFileSync(path.join(root, 'src/binary'), bytes);
    commit('binary');
    git('checkout', '-q', 'main');
    assert.deepEqual(await client.getFileContent('feature', 'src/binary'), bytes);
});

test('branch names are never run as commands', async () => {
    const names = ['x&md,pwned', 'x;touch${IFS}pwned', 'x$(touch${IFS}pwned)'];
    for (const name of names) {
        git('branch', name, 'feature');
        const change = (await client.getChangedFiles(name)).filter(c => c.file === 'src/added.txt');
        await client.getFileContent(name, 'src/added.txt');
        await client.getChanges(name, change);
        const branch = (await client.getBranches()).find(b => b.name === name)!;
        assert.equal(await client.getCommit(branch), git('rev-parse', 'feature').trim());
        assert.equal(read('src/added.txt'), 'added\n');
        fs.rmSync(path.join(root, 'src/added.txt'));
    }
    assert.equal(exists('pwned'), false);
});

test('a git.exe inside the repository is not used', { skip: process.platform !== 'win32' }, async () => {
    // Some shells set this, which would hide the problem being tested.
    delete process.env.NoDefaultCurrentDirectoryInExePath;
    fs.copyFileSync(path.join(process.env.SystemRoot!, 'System32', 'where.exe'), path.join(root, 'git.exe'));
    assert.equal(await client.getCurrentBranch(), 'main');
});

test('lists branches without the origin/HEAD alias', async () => {
    git('update-ref', 'refs/remotes/origin/main', 'main');
    git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
    assert.deepEqual((await client.getBranches()).map(b => b.name).sort(), ['feature', 'main', 'origin/main']);
});

test('tells remote branches from local ones, whatever the remote is called', async () => {
    git('update-ref', 'refs/remotes/upstream/dev', 'main');
    git('branch', 'origin/local', 'main');
    const remote = (await client.getBranches()).filter(b => b.isRemote).map(b => b.name);
    assert.deepEqual(remote, ['upstream/dev']);
});

test('lists the most recently used branch first', async () => {
    const at = (date: string, branch: string) => {
        process.env.GIT_COMMITTER_DATE = date;
        try {
            git('checkout', '-q', '-b', branch, 'main');
            git('commit', '-q', '--allow-empty', '-m', branch);
        } finally {
            delete process.env.GIT_COMMITTER_DATE;
        }
    };
    at('2040-01-01T00:00:00Z', 'a-older');
    at('2041-01-01T00:00:00Z', 'z-newer');
    assert.deepEqual((await client.getBranches()).slice(0, 2).map(b => b.name), ['z-newer', 'a-older']);
});

test('a branch is not confused with a tag of the same name, and its loss is explained', async () => {
    git('tag', 'feature', 'main');
    const branch = (await client.getBranches()).find(b => b.ref === 'refs/heads/feature')!;
    assert.equal(await client.getCommit(branch), git('rev-parse', 'refs/heads/feature').trim());
    git('branch', '-D', 'feature');
    await assert.rejects(client.getCommit(branch), /no longer exists/);
});

test('a comparison still works after its branch is deleted', async () => {
    const commitId = git('rev-parse', 'feature').trim();
    const changes = await client.getChangedFiles(commitId);
    git('branch', '-D', 'feature');
    await client.getChanges(commitId, changes);
    assert.equal(read('src/new.txt'), 'a file that gets renamed\n');
    assert.equal(exists('src/gone.txt'), false);
});

test('fetching finds new branches, and keeps and reports the ones deleted on the server', async () => {
    const server = fs.mkdtempSync(path.join(os.tmpdir(), 'branchlift-server-'));
    try {
        execFileSync('git', ['init', '-q', '--bare', server]);
        git('remote', 'add', 'origin', server);
        git('remote', 'add', 'broken', path.join(server, 'missing'));
        git('push', '-q', 'origin', 'main', 'feature');
        // Changed on the server itself: pushing by path also updates the local origin/* since Git 2.56.
        execFileSync('git', ['-C', server, 'branch', '-q', 'brand-new', 'main']);
        execFileSync('git', ['-C', server, 'update-ref', '-d', 'refs/heads/feature']);
        // The unreachable remote makes git report a failure, but the others are still fetched.
        await client.fetch().catch(() => undefined);
        const remote = (await client.getBranches()).filter(b => b.isRemote).map(b => b.name).sort();
        assert.deepEqual(remote, ['origin/brand-new', 'origin/feature', 'origin/main']);
        assert.deepEqual([...await client.getStaleBranches()], ['origin/feature']);
    } finally {
        fs.rmSync(server, { recursive: true, force: true, maxRetries: 5 });
    }
});

test('finds the HEAD of a linked worktree', async () => {
    assert.equal(path.resolve(await client.getGitDir()), path.join(fs.realpathSync.native(root), '.git'));
    const tree = path.join(root, 'tree');
    git('worktree', 'add', '-q', tree, 'feature');
    const gitDir = await new GitClient(tree).getGitDir();
    assert.equal(fs.readFileSync(path.join(gitDir, 'HEAD'), 'utf8').trim(), 'ref: refs/heads/feature');
});

test('explains why a folder or branch cannot be compared', async () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'branchlift-outside-'));
    await assert.rejects(new GitClient(outside).getRoot(), (e: GitError) => e.kind === 'noRepo');
    fs.rmdirSync(outside);

    git('checkout', '-q', '--orphan', 'unrelated');
    commit('unrelated');
    await assert.rejects(client.getChangedFiles('feature'), /no common history/);

    const PATH = process.env.PATH;
    process.env.PATH = '';
    try {
        await assert.rejects(client.getBranches(), (e: GitError) => e.kind === 'noGit');
    } finally {
        process.env.PATH = PATH;
    }
});

/** Transfers branch lines (0-based) and returns the resulting local text. Letters are lines. */
async function transfer(local: string, branch: string, ...selected: number[]): Promise<string> {
    const localLines = local.split(' ');
    const branchLines = branch.split(' ');
    const edits: LineEdit[] = planLineTransfer(await client.diffLines(localLines, branchLines), branchLines, l => selected.includes(l));
    for (const { start, end, lines } of [...edits].reverse()) {
        localLines.splice(start, end - start, ...lines);
    }
    return localLines.join(' ');
}

test('selected lines land on the matching local lines', async () => {
    assert.equal(await transfer('m n a b c d', 'a b X d', 2), 'm n a b X d', 'local file is longer above');
    assert.equal(await transfer('a c', 'a N1 N2 c', 1, 2), 'a N1 N2 c', 'added lines');
    assert.equal(await transfer('a c', 'a N1 N2 c', 2), 'a N2 c', 'one of the added lines');
    assert.equal(await transfer('a 1 2 3 e', 'a X Y Z e', 1), 'a X 2 3 e', 'one line of a block keeps the rest');
    assert.equal(await transfer('a 1 e', 'a X Y Z e', 1, 3), 'a X Z e', 'part of a longer block');
    assert.equal(await transfer('a 1 2 3 e', 'a X e', 1), 'a X e', 'whole block replaces all of it');
    assert.equal(await transfer('a b', 'a b', 0, 1), 'a b', 'same lines change nothing');
    assert.equal(await transfer('a mine b', 'a b', 0, 1), 'a mine b', 'local-only lines are kept');
    assert.equal(await transfer('a b', 'N a b M', 0, 3), 'N a b M', 'start and end of file');
    assert.equal(await transfer('1 k 2', 'X k Y', 0, 2), 'X k Y', 'two blocks at once');
});

/** Like transfer, but selects from one local line to another, as in a one-column diff. */
async function transferFromLocal(local: string, branch: string, first: number, last: number, toNextLine = false): Promise<string> {
    const localLines = local.split(' ');
    const branchLines = branch.split(' ');
    const hunks = await client.diffLines(localLines, branchLines);
    const end = toNextLine ? last + 1 : last;
    const lines = branchLinesForLocal(hunks, localLines.length, l => l >= first && l <= last, l => first < l && end >= l);
    for (const edit of planLineTransfer(hunks, branchLines, l => lines.has(l)).reverse()) {
        localLines.splice(edit.start, edit.end - edit.start, ...edit.lines);
    }
    return localLines.join(' ');
}

test('selecting local lines gets the branch version of them', async () => {
    assert.equal(await transferFromLocal('m a 1 c 2', 'a X c Y', 2, 2), 'm a X c 2', 'changed line, others stay');
    assert.equal(await transferFromLocal('a 1 2 3 e', 'a X Y Z e', 2, 2), 'a 1 Y 3 e', 'one line of a block');
    assert.equal(await transferFromLocal('a 1 e', 'a X Y Z e', 1, 1), 'a X Y Z e', 'whole block, longer on the branch');
    assert.equal(await transferFromLocal('a b', 'a N1 N2 b', 0, 1), 'a N1 N2 b', 'lines only on the branch');
    assert.equal(await transferFromLocal('a b', 'a N1 N2 b', 0, 0, true), 'a N1 N2 b', 'selection ends where the next line starts');
    assert.equal(await transferFromLocal('a b', 'a N1 N2 b', 1, 1), 'a b', 'the line below alone does not get them');
    assert.equal(await transferFromLocal('a b', 'N a b', 0, 0), 'N a b', 'added at the start of the file');
    assert.equal(await transferFromLocal('a b', 'a b N', 1, 1), 'a b N', 'added at the end of the file');
    assert.equal(await transferFromLocal('a mine b', 'a b', 0, 2), 'a mine b', 'local-only lines are kept');
});

test('touching edits are merged', async () => {
    const branchLines = ['a', 'X', 'Y', 'Z'];
    const hunks = await client.diffLines(['a', '1', '2'], branchLines);
    assert.deepEqual(planLineTransfer(hunks, branchLines, l => l === 2 || l === 3), [{ start: 2, end: 3, lines: ['Y', 'Z'] }]);
});
