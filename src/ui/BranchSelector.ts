import * as vscode from 'vscode';
import { GitClient } from '../git/GitClient';

export async function selectBranch(gitClient: GitClient): Promise<string | undefined> {
    // Fetch in the background so local tracking branches are up to date
    vscode.window.withProgress({
        location: vscode.ProgressLocation.Window,
        title: "Fetching remote branches...",
    }, async () => {
        await gitClient.fetch();
    });

    const branches = await gitClient.getBranches();
    const currentBranch = await gitClient.getCurrentBranch();

    // Filter out the current branch since we usually don't compare against ourselves
    const items = branches
        .filter(b => b !== currentBranch)
        .map(b => ({ label: b, description: b.startsWith('origin/') ? 'Remote' : 'Local' }));

    const selected = await vscode.window.showQuickPick(items, {
        placeHolder: `Compare ${currentBranch} with...`,
        matchOnDescription: true
    });

    return selected?.label;
}
