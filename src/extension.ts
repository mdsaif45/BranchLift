import * as vscode from 'vscode';
import * as path from 'path';
import { GitClient } from './git/GitClient';
import { selectBranch } from './ui/BranchSelector';
import { ChangeTreeProvider, ChangeItem } from './ui/ChangeTreeProvider';
import { GitContentProvider } from './ui/GitContentProvider';

export function activate(context: vscode.ExtensionContext) {
    const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!workspaceRoot) {
        return;
    }

    const gitClient = new GitClient(workspaceRoot);
    const changeTreeProvider = new ChangeTreeProvider();
    
    // Register the tree data provider
    vscode.window.registerTreeDataProvider('branchlift.changes', changeTreeProvider);

    // Register content provider for Git files
    const contentProvider = new GitContentProvider(gitClient);
    context.subscriptions.push(vscode.workspace.registerTextDocumentContentProvider('branchlift', contentProvider));

    // Command: Compare Branch
    let compareDisposable = vscode.commands.registerCommand('branchlift.compareBranch', async () => {
        const branch = await selectBranch(gitClient);
        if (!branch) {
            return;
        }

        const currentBranch = await gitClient.getCurrentBranch();
        const changes = await gitClient.getChangedFiles(currentBranch, branch);
        
        changeTreeProvider.refresh(branch, changes);
    });

    // Command: Open Diff
    let openDiffDisposable = vscode.commands.registerCommand('branchlift.openDiff', async (filePath: string, status: string, compareBranch: string) => {
        const currentBranch = await gitClient.getCurrentBranch();
        
        // Left side: current working tree file
        // Right side: feature branch file
        const leftUri = vscode.Uri.file(path.join(workspaceRoot, filePath));
        
        // Remove leading slash if present in uri.path when parsing
        const safeFilePath = filePath.startsWith('/') ? filePath.substring(1) : filePath;
        const rightUri = vscode.Uri.parse(`branchlift:${safeFilePath}?branch=${encodeURIComponent(compareBranch)}`);

        const title = `${path.basename(filePath)} (${currentBranch} ↔ ${compareBranch})`;
        
        await vscode.commands.executeCommand('vscode.diff', leftUri, rightUri, title);
    });

    // Command: Get Entire File
    let getFileDisposable = vscode.commands.registerCommand('branchlift.getFile', async (node: ChangeItem) => {
        if (!node) {
            return;
        }
        
        try {
            await gitClient.restoreFileFromBranch(node.compareBranch, node.filePath);
            vscode.window.showInformationMessage(`Successfully restored ${node.filePath} from ${node.compareBranch}`);
        } catch (e: any) {
            vscode.window.showErrorMessage(`Failed to restore file: ${e.message}`);
        }
    });

    context.subscriptions.push(compareDisposable, openDiffDisposable, getFileDisposable);
}

export function deactivate() {}
