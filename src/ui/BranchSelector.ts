import * as vscode from 'vscode';
import { Branch, GitClient } from '../git/GitClient';

interface BranchItem extends vscode.QuickPickItem {
    branch: Branch;
}

/** Lets the user pick a branch. The list opens at once, and updates when the fetch is done. */
export async function selectBranch(client: GitClient): Promise<Branch | undefined> {
    const list = async (stale = new Set<string>()): Promise<BranchItem[]> => {
        const branches = await client.getBranches();
        if (branches.length === 0) {
            throw new Error('This repository has no commits yet.');
        }
        const currentBranch = await client.getCurrentBranch();
        const isStale = (b: Branch) => b.isRemote && stale.has(b.name);
        return branches
            // Comparing a branch with itself has no use.
            .filter(b => b.isRemote || b.name !== currentBranch)
            .sort((a, b) => Number(isStale(a)) - Number(isStale(b)))
            .map(branch => ({
                label: branch.name,
                description: [branch.isRemote ? 'Remote' : 'Local', isStale(branch) ? 'deleted on the server' : branch.age].join(', '),
                branch
            }));
    };

    let items = await list();
    const currentBranch = await client.getCurrentBranch();
    // Offline, or without access, the branches that are already here still work.
    const fetched = client.fetch().catch(() => undefined).then(() => client.getStaleBranches()).then(list);
    if (items.length === 0) {
        items = await fetched.catch(() => []);
        if (items.length === 0) {
            throw new Error(`${currentBranch} is the only branch, so there is nothing to compare it with.`);
        }
    }

    const picker = vscode.window.createQuickPick<BranchItem>();
    picker.placeholder = `Compare ${currentBranch} with...`;
    picker.matchOnDescription = true;
    picker.items = items;
    picker.busy = true;

    let isOpen = true;
    fetched.catch(() => undefined).then(updated => {
        if (!isOpen) {
            return;
        }
        picker.busy = false;
        if (updated && JSON.stringify(updated) !== JSON.stringify(items)) {
            // Keep the highlighted branch, so that Enter still picks what the user is looking at.
            const ref = picker.activeItems[0]?.branch.ref;
            picker.keepScrollPosition = true;
            picker.items = updated;
            const active = updated.find(i => i.branch.ref === ref);
            if (active) {
                picker.activeItems = [active];
            }
        }
    });

    return new Promise(resolve => {
        picker.onDidAccept(() => {
            const [selected] = picker.selectedItems;
            if (selected) {
                resolve(selected.branch);
                picker.hide();
            }
        });
        picker.onDidHide(() => {
            isOpen = false;
            resolve(undefined);
            picker.dispose();
        });
        picker.show();
    });
}
