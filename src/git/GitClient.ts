import { execFile } from 'child_process';
import { promises as fs } from 'fs';
import * as os from 'os';
import * as path from 'path';

export interface Change {
    status: string;
    /** Path relative to the repository root, with forward slashes. */
    file: string;
}

export interface Branch {
    /** The full ref name, such as refs/heads/main. It never means a tag or a file. */
    ref: string;
    /** The name people use, such as main or origin/main. */
    name: string;
    isRemote: boolean;
    /** Age of the last commit, such as "2 days ago". */
    age: string;
}

/** A change with the file's mode and blob id on the branch. */
interface BranchChange extends Change {
    mode: string;
    id: string;
}

/** A diff hunk between local and branch lines. Starts are 0-based. */
export interface Hunk {
    localStart: number;
    localCount: number;
    branchStart: number;
    branchCount: number;
}

export class GitError extends Error {
    constructor(message: string, readonly kind: 'noGit' | 'noRepo' | 'other' = 'other') {
        super(message);
    }
}

function toGitError(code: unknown, stderr: string, fallback: string): GitError {
    if (code === 'ENOENT') {
        return new GitError('Git was not found. Install Git, then restart VS Code.', 'noGit');
    }
    if (/not a git repository/.test(stderr)) {
        return new GitError('This folder is not in a Git repository.', 'noRepo');
    }
    if (/no merge base/.test(stderr)) {
        return new GitError('The two branches share no common history, so there is nothing to compare.');
    }
    return new GitError(stderr.trim() || fallback);
}

// Windows rejects command lines over 32,767 characters.
const MAX_ARGS_LENGTH = 20000;

function chunkPaths(files: string[]): string[][] {
    const chunks: string[][] = [];
    let length = Infinity;
    for (const file of files) {
        length += file.length + 3;
        if (length > MAX_ARGS_LENGTH) {
            chunks.push([]);
            length = file.length + 3;
        }
        chunks[chunks.length - 1].push(file);
    }
    return chunks;
}

export class GitClient {
    private root: Promise<string> | undefined;

    /** Works in the repository that contains this folder. */
    constructor(private readonly folder: string) {}

    /**
     * Runs git without a shell, so branch and file names can never be read as commands.
     * The folder goes through -C rather than cwd, because Windows looks for git.exe in cwd
     * before PATH and an opened repository could ship its own.
     */
    private async execute(cwd: string, args: string[], okExitCodes = [0]): Promise<string> {
        return (await this.executeRaw(cwd, args, okExitCodes)).toString('utf8');
    }

    private executeRaw(cwd: string, args: string[], okExitCodes = [0]): Promise<Buffer> {
        return new Promise((resolve, reject) => {
            execFile(
                'git',
                ['-C', cwd, '--literal-pathspecs', ...args],
                // English messages, because toGitError reads them.
                { encoding: 'buffer', maxBuffer: 1024 * 1024 * 100, windowsHide: true, env: { ...process.env, LC_ALL: 'C' } },
                (error, stdout, stderr) => {
                    if (error && !okExitCodes.includes(error.code as unknown as number)) {
                        reject(toGitError(error.code, stderr.toString('utf8'), error.message));
                    } else {
                        resolve(stdout);
                    }
                }
            );
        });
    }

    /** The repository root, which is above the folder when a subfolder is opened. */
    getRoot(): Promise<string> {
        if (!this.root) {
            this.root = this.execute(this.folder, ['rev-parse', '--show-cdup'])
                .then(up => path.resolve(this.folder, up.trim()));
            // Do not remember a failure: the folder may become a repository later.
            this.root.catch(() => { this.root = undefined; });
        }
        return this.root;
    }

    /** Where this working tree keeps its HEAD. Not always root/.git: worktrees and submodules differ. */
    async getGitDir(): Promise<string> {
        return (await this.execute(this.folder, ['rev-parse', '--absolute-git-dir'])).replace(/\r?\n$/, '');
    }

    /** Updates the remote branches. Nothing is pruned, unless the user has set Git up to do that. */
    async fetch(): Promise<void> {
        await this.execute(this.folder, ['fetch', '--all']);
    }

    /** Names of the remote branches that exist here but were deleted on the server. */
    async getStaleBranches(): Promise<Set<string>> {
        const remotes = (await this.execute(this.folder, ['remote'])).split('\n').filter(Boolean);
        const outputs = await Promise.all(remotes.map(remote =>
            // One unreachable remote must not hide the answer of the others.
            this.execute(this.folder, ['remote', 'prune', '--dry-run', '--', remote]).catch(() => '')
        ));
        return new Set(outputs.flatMap(output => [...output.matchAll(/\[would prune\] (\S+)/g)].map(m => m[1])));
    }

    /** Every local and remote branch, the most recently used first. */
    async getBranches(): Promise<Branch[]> {
        const output = await this.execute(this.folder, [
            'for-each-ref', '--sort=-committerdate',
            '--format=%(refname)%09%(refname:short)%09%(committerdate:relative)%09%(symref)', 'refs/heads', 'refs/remotes'
        ]);
        return output.split('\n')
            .map(line => line.split('\t'))
            // Symbolic refs such as origin/HEAD are aliases, not branches.
            .filter(([ref, , , symref]) => ref && !symref)
            .map(([ref, name, age]) => ({ ref, name, age, isRemote: ref.startsWith('refs/remotes/') }));
    }

    async getCurrentBranch(): Promise<string> {
        return (await this.execute(this.folder, ['rev-parse', '--abbrev-ref', 'HEAD'])).trim();
    }

    async getCommit(branch: Branch): Promise<string> {
        try {
            return (await this.execute(this.folder, ['rev-parse', '--verify', '--quiet', `${branch.ref}^{commit}`])).trim();
        } catch (e) {
            if (e instanceof GitError && e.kind !== 'other') {
                throw e;
            }
            throw new GitError(`The branch ${branch.name} no longer exists.`);
        }
    }

    /**
     * Changes made up to a commit since it split from HEAD, optionally inside one folder.
     * Changes that the local files already have are left out.
     */
    async getChangedFiles(commit: string, folder?: string): Promise<Change[]> {
        const root = await this.getRoot();
        // A rename is reported as a delete plus an add, so each half can be transferred.
        const args = ['diff', '--raw', '--no-abbrev', '-z', '--no-renames', `HEAD...${commit}`, '--'];
        if (folder) {
            const prefix = (await this.execute(folder, ['rev-parse', '--show-prefix'])).replace(/\r?\n$/, '');
            if (prefix) {
                args.push(prefix);
            }
        }

        // -z output is: ":oldMode newMode oldId newId status" NUL path NUL ...
        const fields = (await this.execute(root, args)).split('\0');
        const changes: BranchChange[] = [];
        for (let i = 0; i + 1 < fields.length; i += 2) {
            const [, mode, , id, status] = fields[i].split(' ');
            changes.push({ status, file: fields[i + 1], mode, id });
        }
        const taken = await this.getTaken(root, changes);
        return changes.filter(c => !taken.has(c.file)).map(({ status, file }) => ({ status, file }));
    }

    /** The files that are already the same locally as on the branch, committed or not. */
    private async getTaken(root: string, changes: BranchChange[]): Promise<Set<string>> {
        // Where file names ignore case, a rename from A.txt to a.txt is one file on disk under both
        // names. Taking only the delete would lose it, so both halves always stay in the list.
        const seen = new Set<string>();
        const ambiguous = new Set<string>();
        for (const { file } of changes) {
            const name = file.toLowerCase();
            (seen.has(name) ? ambiguous : seen).add(name);
        }

        const taken = new Set<string>();
        const present: BranchChange[] = [];
        await Promise.all(changes.filter(c => !ambiguous.has(c.file.toLowerCase())).map(async change => {
            try {
                const stat = await fs.lstat(path.join(root, change.file));
                // Windows has no executable bit to compare. Links and submodules simply stay listed.
                const sameMode = process.platform === 'win32' || ((stat.mode & 0o100) !== 0) === (change.mode === '100755');
                if (change.status !== 'D' && stat.isFile() && change.mode.startsWith('100') && sameMode) {
                    present.push(change);
                }
            } catch (e: any) {
                if (change.status === 'D' && (e.code === 'ENOENT' || e.code === 'ENOTDIR')) {
                    taken.add(change.file);
                }
            }
        }));

        // The first pass converts line endings as git add would. The second finds files that are
        // stored with CRLF on the branch, which that conversion would make look different.
        for (const option of [[], ['--no-filters']]) {
            const rest = new Map(present.filter(c => !taken.has(c.file)).map(c => [c.file, c.id]));
            for (const files of chunkPaths([...rest.keys()])) {
                // A file that cannot be read stays in the list. It must not stop the comparison.
                const ids = (await this.execute(root, ['hash-object', ...option, '--', ...files]).catch(() => '')).split('\n');
                files.filter((file, i) => ids[i] === rest.get(file)).forEach(file => taken.add(file));
            }
        }
        return taken;
    }

    /** The exact bytes of a file at a commit. Only the editor knows which encoding to read them in. */
    async getFileContent(commit: string, filePath: string): Promise<Buffer> {
        return this.executeRaw(await this.getRoot(), ['cat-file', 'blob', `${commit}:${filePath}`]);
    }

    /** What getChanges would destroy: files with uncommitted edits, and files it would delete. */
    async getLosses(changes: Change[]): Promise<{ uncommitted: string[], deleted: string[] }> {
        const root = await this.getRoot();
        const uncommitted: string[] = [];
        for (const files of chunkPaths(changes.map(c => c.file))) {
            // Ignored files are included because git cannot bring those back either.
            const output = await this.execute(root, [
                'status', '--porcelain', '-z', '--no-renames', '--untracked-files=all', '--ignored', '--', ...files
            ]);
            for (const entry of output.split('\0').filter(Boolean)) {
                // XY PATH. These states mean there is no local file left to lose.
                if (!/^(?:[ MATD]D|D ) /.test(entry)) {
                    uncommitted.push(entry.substring(3));
                }
            }
        }
        return { uncommitted, deleted: await this.getTrackedDeletions(changes) };
    }

    private async getTrackedDeletions(changes: Change[]): Promise<string[]> {
        const root = await this.getRoot();
        const tracked: string[] = [];
        for (const files of chunkPaths(changes.filter(c => c.status === 'D').map(c => c.file))) {
            const output = await this.execute(root, ['ls-files', '-z', '--', ...files]);
            tracked.push(...output.split('\0').filter(Boolean));
        }
        return tracked;
    }

    /** Applies exactly the given changes to the working tree. No other file is touched. */
    async getChanges(commit: string, changes: Change[]): Promise<void> {
        const root = await this.getRoot();
        // --overlay makes git fail, instead of deleting the local file, if the branch no longer has it.
        for (const files of chunkPaths(changes.filter(c => c.status !== 'D').map(c => c.file))) {
            await this.execute(root, ['restore', `--source=${commit}`, '--overlay', '--', ...files]);
        }
        for (const files of chunkPaths(await this.getTrackedDeletions(changes))) {
            await this.execute(root, ['restore', `--source=${commit}`, '--no-overlay', '--', ...files]);
        }
    }

    /** Diffs two in-memory versions of a file, line by line. */
    async diffLines(local: string[], branch: string[]): Promise<Hunk[]> {
        const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'branchlift-'));
        try {
            // Every line gets a newline, so an empty last line counts as a line, as it does in the editor.
            await fs.writeFile(path.join(dir, 'local'), local.map(l => l + '\n').join(''));
            await fs.writeFile(path.join(dir, 'branch'), branch.map(l => l + '\n').join(''));
            const output = await this.execute(dir, [
                'diff', '--no-index', '--no-ext-diff', '--no-textconv', '--no-color', '--text',
                '--unified=0', '--inter-hunk-context=0', '--', 'local', 'branch'
            ], [0, 1]); // 1 means "files differ"

            return [...output.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)].map(m => {
                const localCount = Number(m[2] ?? 1);
                const branchCount = Number(m[4] ?? 1);
                return {
                    // With a count of 0, git gives the line before the gap instead of the first line.
                    localStart: Number(m[1]) - (localCount ? 1 : 0),
                    localCount,
                    branchStart: Number(m[3]) - (branchCount ? 1 : 0),
                    branchCount
                };
            });
        } finally {
            await fs.rm(dir, { recursive: true, force: true });
        }
    }
}
