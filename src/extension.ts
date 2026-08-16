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
    
    // Create and register the tree view
    const treeView = vscode.window.createTreeView('branchlift.changes', {
        treeDataProvider: changeTreeProvider,
        showCollapseAll: false // We use our own custom toggle
    });
    context.subscriptions.push(treeView);

    // Initial context setup
    vscode.commands.executeCommand('setContext', 'branchlift.isExpanded', true);

    treeView.onDidCollapseElement(e => {
        changeTreeProvider.handleCollapse(e.element);
    });
    
    treeView.onDidExpandElement(e => {
        changeTreeProvider.handleExpand(e.element);
    });

    // Register content provider for Git files
    const contentProvider = new GitContentProvider(gitClient);
    context.subscriptions.push(vscode.workspace.registerTextDocumentContentProvider('branchlift', contentProvider));

    // Command: Compare Branch (Global)
    let compareDisposable = vscode.commands.registerCommand('branchlift.compareBranch', async () => {
        const branch = await selectBranch(gitClient);
        if (!branch) {
            return;
        }

        const currentBranch = await gitClient.getCurrentBranch();
        const changes = await gitClient.getChangedFiles(currentBranch, branch);
        
        changeTreeProvider.refresh(branch, changes);
    });

    // Command: Search
    let searchDisposable = vscode.commands.registerCommand('branchlift.search', () => {
        const inputBox = vscode.window.createInputBox();
        inputBox.placeholder = 'Search files, folders, or extensions...';
        inputBox.prompt = 'Realtime filter for BranchLift tree';
        
        inputBox.onDidChangeValue(query => {
            changeTreeProvider.setSearchQuery(query);
        });
        
        inputBox.onDidAccept(() => inputBox.hide());
        inputBox.onDidHide(() => inputBox.dispose());
        
        inputBox.show();
    });

    // Command: Clear Search
    let clearSearchDisposable = vscode.commands.registerCommand('branchlift.clearSearch', () => {
        changeTreeProvider.setSearchQuery('');
    });

    // Command: Collapse All
    let collapseAllDisposable = vscode.commands.registerCommand('branchlift.collapseAll', () => {
        changeTreeProvider.setGlobalExpand(false);
        vscode.commands.executeCommand('setContext', 'branchlift.isExpanded', false);
    });

    // Command: Expand All
    let expandAllDisposable = vscode.commands.registerCommand('branchlift.expandAll', () => {
        changeTreeProvider.setGlobalExpand(true);
        vscode.commands.executeCommand('setContext', 'branchlift.isExpanded', true);
    });

    // Command: Compare Folder (Context Menu)
    let compareFolderDisposable = vscode.commands.registerCommand('branchlift.compareFolder', async (uri: vscode.Uri) => {
        if (!uri) { return; }
        
        const branch = await selectBranch(gitClient);
        if (!branch) { return; }

        const currentBranch = await gitClient.getCurrentBranch();
        
        // Compute relative path for git diff filter
        const filterPath = path.relative(workspaceRoot, uri.fsPath).replace(/\\/g, '/');
        
        const changes = await gitClient.getChangedFiles(currentBranch, branch, filterPath);
        
        changeTreeProvider.refresh(branch, changes);
        
        // Focus the BranchLift view
        await vscode.commands.executeCommand('branchlift.changes.focus');
    });

    // Command: Open Diff
    let openDiffDisposable = vscode.commands.registerCommand('branchlift.openDiff', async (filePath: string, status: string, compareBranch: string) => {
        const workspaceRoot = vscode.workspace.workspaceFolders?.[0].uri.fsPath;
        if (!workspaceRoot) { return; }
        
        const safeFilePath = filePath.startsWith('/') ? filePath.substring(1) : filePath;
        const localUri = vscode.Uri.file(path.join(workspaceRoot, filePath));
        
        let branchUri = vscode.Uri.parse(`branchlift:${safeFilePath}?branch=${encodeURIComponent(compareBranch)}`);
        let workingTreeUri = localUri;
        
        try {
            await vscode.workspace.fs.stat(localUri);
        } catch {
            // File does not exist locally (Added in the branch)
            workingTreeUri = vscode.Uri.parse(`branchlift:${safeFilePath}?empty=true`);
        }
        
        // Left side = Branch (Original/Read-Only)
        // Right side = Working Tree (Modified/Editable)
        const title = `${path.basename(filePath)} (${compareBranch} ↔ Working Tree)`;
        await vscode.commands.executeCommand('vscode.diff', branchUri, workingTreeUri, title);
    });

    // Command: Get Entire File
    let getFileDisposable = vscode.commands.registerCommand('branchlift.getFile', async (node: ChangeItem) => {
        if (!node) {
            return;
        }
        
        try {
            await gitClient.restoreFileFromBranch(node.compareBranch, node.filePath);
            vscode.window.showInformationMessage(`Successfully restored ${node.filePath} from ${node.compareBranch}`);
            
            // Remove it from the tree view since we already pulled the changes
            changeTreeProvider.removeChange(node.filePath);
        } catch (e: any) {
            vscode.window.showErrorMessage(`Failed to restore file: ${e.message}`);
        }
    });

    // Command: Get Selected Lines
    let getSelectedLinesDisposable = vscode.commands.registerCommand('branchlift.getSelectedLines', async () => {
        const editor = vscode.window.activeTextEditor;
        if (!editor || editor.document.uri.scheme !== 'branchlift') {
            vscode.window.showErrorMessage('You must be in a BranchLift diff view to get selected lines.');
            return;
        }

        const selection = editor.selection;
        if (selection.isEmpty) {
            vscode.window.showInformationMessage('No lines selected to transfer.');
            return;
        }

        const textToTransfer = editor.document.getText(selection);
        
        // Reconstruct local file path
        const safeFilePath = editor.document.uri.path.startsWith('/') ? editor.document.uri.path.substring(1) : editor.document.uri.path;
        const localUri = vscode.Uri.file(path.join(workspaceRoot, safeFilePath));

        try {
            // Check if file exists, if not we create it (though usually it does since it's a diff)
            await vscode.workspace.fs.stat(localUri);
        } catch {
            vscode.window.showErrorMessage(`Local file ${safeFilePath} does not exist.`);
            return;
        }

        // Apply edit to local file at the exact same range
        const edit = new vscode.WorkspaceEdit();
        edit.replace(localUri, selection, textToTransfer);
        
        const success = await vscode.workspace.applyEdit(edit);
        if (success) {
            vscode.window.showInformationMessage(`Transferred lines to ${safeFilePath}. Please review the changes.`);
            // Optionally open the local file so they can see the applied change
            const doc = await vscode.workspace.openTextDocument(localUri);
            await vscode.window.showTextDocument(doc, { preserveFocus: false, preview: false });
        } else {
            vscode.window.showErrorMessage('Failed to apply selected lines.');
        }
    });

    context.subscriptions.push(compareDisposable, clearSearchDisposable, collapseAllDisposable, expandAllDisposable, searchDisposable, compareFolderDisposable, openDiffDisposable, getFileDisposable, getSelectedLinesDisposable);
}

export function deactivate() {}
