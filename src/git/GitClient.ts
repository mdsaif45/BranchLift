import { exec } from 'child_process';
import { promisify } from 'util';
import * as vscode from 'vscode';

const execAsync = promisify(exec);

export class GitClient {
    private workspaceRoot: string;

    constructor(workspaceRoot: string) {
        this.workspaceRoot = workspaceRoot;
    }

    private async execute(command: string): Promise<string> {
        try {
            // maxBuffer increased to 10MB to support large file outputs
            const { stdout } = await execAsync(command, { 
                cwd: this.workspaceRoot,
                maxBuffer: 1024 * 1024 * 10
            });
            return stdout.trim();
        } catch (error: any) {
            console.error(`Git command failed: ${command}`, error);
            throw error;
        }
    }

    async fetch(): Promise<void> {
        // Fetch in background to update origin refs
        try {
            await this.execute('git fetch --all --prune');
        } catch (e) {
            console.error('Background fetch failed', e);
        }
    }

    async getBranches(): Promise<string[]> {
        const output = await this.execute('git branch --all --format="%(refname:short)"');
        // Filter out HEAD pointers like 'origin/HEAD'
        return output.split('\n')
            .map(b => b.trim())
            .filter(b => b.length > 0 && !b.includes('->'));
    }

    async getCurrentBranch(): Promise<string> {
        return this.execute('git rev-parse --abbrev-ref HEAD');
    }

    async getChangedFiles(baseBranch: string, compareBranch: string, filterPath?: string): Promise<{ status: string, file: string }[]> {
        let command = `git diff --name-status ${baseBranch}...${compareBranch}`;
        if (filterPath) {
            command += ` -- "${filterPath}"`;
        }
        const output = await this.execute(command);
        if (!output) { return []; }
        
        return output.split('\n').map(line => {
            const parts = line.split('\t');
            return { status: parts[0], file: parts[1] };
        });
    }

    async getFileContentFromBranch(branch: string, filePath: string): Promise<string> {
        return this.execute(`git show "${branch}:${filePath}"`);
    }

    async restoreFileFromBranch(branch: string, filePath: string): Promise<void> {
        await this.execute(`git restore --source="${branch}" -- "${filePath}"`);
    }
}
