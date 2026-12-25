import { execFile } from 'child_process';
import { promises as fs } from 'fs';
import * as os from 'os';
import * as path from 'path';

export interface Change {
    status: string;
    /** Path relative to the repository root, with forward slashes. */
    file: string;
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

    constructor(private readonly workspaceRoot: string) {}

    /**
     * Runs git without a shell, so branch and file names can never be read as commands.
     * The folder goes through -C rather than cwd, because Windows looks for git.exe in cwd
     * before PATH and an opened repository could ship its own.
     */
    private execute(cwd: string, args: string[], okExitCodes = [0]): Promise<string> {
        return new Promise((resolve, reject) => {
            execFile(
                'git',
                ['-C', cwd, '--literal-pathspecs', ...args],
                // English messages, because toGitError reads them.
                { maxBuffer: 1024 * 1024 * 100, windowsHide: true, env: { ...process.env, LC_ALL: 'C' } },
                (error, stdout, stderr) => {
                    if (error && !okExitCodes.includes(error.code as unknown as number)) {
                        reject(toGitError(error.code, stderr, error.message));
                    } else {
                        resolve(stdout);
                    }
                }
            );
        });
    }

    /** The repository root, which is above the workspace when a subfolder is opened. */
    getRoot(): Promise<string> {
        if (!this.root) {
            this.root = this.execute(this.workspaceRoot, ['rev-parse', '--show-cdup'])
                .then(up => path.resolve(this.workspaceRoot, up.trim()));
            // Do not remember a failure: the folder may become a repository later.
            this.root.catch(() => { this.root = undefined; });
        }
        return this.root;
    }

    async fetch(): Promise<void> {
        // Fetch in background to update origin refs
        try {
            await this.execute(this.workspaceRoot, ['fetch', '--all', '--prune']);
        } catch (e) {
            console.error('Background fetch failed', e);
        }
    }

    async getBranches(): Promise<string[]> {
        // Symbolic refs such as origin/HEAD are aliases, not branches.
        const output = await this.execute(this.workspaceRoot, [
            'for-each-ref', '--format=%(refname:short)%09%(symref)', 'refs/heads', 'refs/remotes'
        ]);
        return output.split('\n')
            .map(line => line.split('\t'))
            .filter(([name, symref]) => name && !symref)
            .map(([name]) => name);
    }

    async getCurrentBranch(): Promise<string> {
        return (await this.execute(this.workspaceRoot, ['rev-parse', '--abbrev-ref', 'HEAD'])).trim();
    }

    /** Changes made on compareBranch since it split from HEAD, optionally inside one folder. */
    async getChangedFiles(compareBranch: string, folder?: string): Promise<Change[]> {
        const root = await this.getRoot();
        // A rename is reported as a delete plus an add, so each half can be transferred.
        const args = ['diff', '--name-status', '-z', '--no-renames', `HEAD...${compareBranch}`, '--'];
        if (folder) {
            const prefix = (await this.execute(folder, ['rev-parse', '--show-prefix'])).replace(/\r?\n$/, '');
            if (prefix) {
                args.push(prefix);
            }
        }

        // -z output is: status NUL path NUL status NUL path NUL ...
        const fields = (await this.execute(root, args)).split('\0');
        const changes: Change[] = [];
        for (let i = 0; i + 1 < fields.length; i += 2) {
            changes.push({ status: fields[i], file: fields[i + 1] });
        }
        return changes;
    }

    /** Exact file content on the branch. Never trimmed: that would shift lines in the diff. */
    async getFileContentFromBranch(branch: string, filePath: string): Promise<string> {
        return this.execute(await this.getRoot(), ['cat-file', 'blob', `${branch}:${filePath}`]);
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
    async getChanges(branch: string, changes: Change[]): Promise<void> {
        const root = await this.getRoot();
        // --overlay makes git fail, instead of deleting the local file, if the branch no longer has it.
        for (const files of chunkPaths(changes.filter(c => c.status !== 'D').map(c => c.file))) {
            await this.execute(root, ['restore', `--source=${branch}`, '--overlay', '--', ...files]);
        }
        for (const files of chunkPaths(await this.getTrackedDeletions(changes))) {
            await this.execute(root, ['restore', `--source=${branch}`, '--no-overlay', '--', ...files]);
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
