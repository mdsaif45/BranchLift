import * as vscode from 'vscode';
import * as path from 'path';
import { GitClient, GitError } from './git/GitClient';
import { LineEdit, branchLinesForLocal, planLineTransfer } from './git/lineTransfer';
import { selectBranch } from './ui/BranchSelector';
import { ChangeTreeProvider, ChangeItem } from './ui/ChangeTreeProvider';
import { GitContentProvider, branchUri, emptyUri } from './ui/GitContentProvider';

function documentLines(document: vscode.TextDocument): string[] {
    return Array.from({ length: document.lineCount }, (_, i) => document.lineAt(i).text);
}

/** Turns a whole-line edit into a text edit. The last line has no line break after it to replace. */
function toTextEdit(document: vscode.TextDocument, { start, end, lines }: LineEdit): vscode.TextEdit {
    if (end < document.lineCount) {
        return vscode.TextEdit.replace(new vscode.Range(start, 0, end, 0), lines.map(l => l + '\n').join(''));
    }
    const endOfFile = document.lineAt(document.lineCount - 1).range.end;
    return start === 0
        ? vscode.TextEdit.replace(new vscode.Range(new vscode.Position(0, 0), endOfFile), lines.join('\n'))
        : vscode.TextEdit.replace(new vscode.Range(document.lineAt(start - 1).range.end, endOfFile), lines.map(l => '\n' + l).join(''));
}

/** The BranchLift diff in the active tab, if there is one. */
function activeBranchDiff(): vscode.TabInputTextDiff | undefined {
    const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
    return input instanceof vscode.TabInputTextDiff && input.original.scheme === 'branchlift' ? input : undefined;
}

function listFiles(files: string[]): string {
    const shown = files.slice(0, 10).map(f => `  ${f}`).join('\n');
    return files.length > 10 ? `${shown}\n  ...and ${files.length - 10} more` : shown;
}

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

    const setState = (state?: string) => vscode.commands.executeCommand('setContext', 'branchlift.state', state);

    // The comparison on screen, for the view title and the line above the tree.
    let comparison: { branch: string, summary: string, hadChanges: boolean } | undefined;

    context.subscriptions.push(changeTreeProvider.onDidChangeTreeData(() => {
        const { total, shown } = changeTreeProvider.counts;
        vscode.commands.executeCommand('setContext', 'branchlift.hasChanges', total > 0);
        if (!comparison) {
            return;
        }
        const files = `${total} changed file${total === 1 ? '' : 's'}`;
        treeView.title = comparison.branch;
        // VS Code hides viewsWelcome (package.json), which describes the empty states, while a message is set.
        treeView.message = shown === 0 ? undefined : `${comparison.summary}: ${shown === total ? files : `${shown} of ${files}`}`;
        setState(shown > 0 ? 'changes' : total > 0 ? 'noMatches' : comparison.hadChanges ? 'done' : 'noChanges');
    }));

    const showError = (action: string, e: any) => {
        if (e instanceof GitError && e.kind !== 'other') {
            comparison = undefined;
            treeView.title = 'Changes';
            treeView.message = undefined;
            changeTreeProvider.refresh('', []);
            setState(e.kind);
        }
        vscode.window.showErrorMessage(`${action}: ${e.message}`);
    };

    // Say so right away when this folder cannot be compared. Other errors can wait for a command.
    gitClient.getRoot().catch(e => {
        if (e instanceof GitError && e.kind !== 'other') {
            setState(e.kind);
        }
    });

    const compare = async (folder?: vscode.Uri) => {
        try {
            const branch = await selectBranch(gitClient);
            if (!comparison) {
                setState(); // The branches were found, so an earlier "not a repository" no longer holds.
            }
            if (!branch) {
                return;
            }
            const currentBranch = await gitClient.getCurrentBranch();
            const changes = await gitClient.getChangedFiles(branch, folder?.fsPath);
            const inFolder = folder ? ` in ${vscode.workspace.asRelativePath(folder, false)}` : '';
            comparison = { branch, summary: `${currentBranch} ← ${branch}${inFolder}`, hadChanges: changes.length > 0 };
            changeTreeProvider.refresh(branch, changes);
            await vscode.commands.executeCommand('branchlift.changes.focus');
        } catch (e) {
            showError('Could not compare', e);
        }
    };

    // Initial context setup
    vscode.commands.executeCommand('setContext', 'branchlift.isExpanded', true);

    treeView.onDidCollapseElement(e => {
        changeTreeProvider.handleCollapse(e.element);
    });
    
    treeView.onDidExpandElement(e => {
        changeTreeProvider.handleExpand(e.element);
    });

    // For the "Get Selected Lines" menu. resourceScheme cannot tell: in a diff it is that of the local file on both sides.
    const updateInDiff = () => vscode.commands.executeCommand('setContext', 'branchlift.inDiff', !!activeBranchDiff());
    context.subscriptions.push(
        vscode.window.tabGroups.onDidChangeTabs(updateInDiff),
        vscode.window.tabGroups.onDidChangeTabGroups(updateInDiff)
    );
    updateInDiff();

    // Register content provider for Git files
    const contentProvider = new GitContentProvider(gitClient);
    context.subscriptions.push(vscode.workspace.registerTextDocumentContentProvider('branchlift', contentProvider));

    // Command: Compare Branch (Global)
    const compareDisposable = vscode.commands.registerCommand('branchlift.compareBranch', () => compare());

    // Command: Search
    const searchDisposable = vscode.commands.registerCommand('branchlift.search', () => {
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
    const clearSearchDisposable = vscode.commands.registerCommand('branchlift.clearSearch', () => {
        changeTreeProvider.setSearchQuery('');
    });

    // Command: Collapse All
    const collapseAllDisposable = vscode.commands.registerCommand('branchlift.collapseAll', () => {
        changeTreeProvider.setGlobalExpand(false);
        vscode.commands.executeCommand('setContext', 'branchlift.isExpanded', false);
    });

    // Command: Expand All
    const expandAllDisposable = vscode.commands.registerCommand('branchlift.expandAll', () => {
        changeTreeProvider.setGlobalExpand(true);
        vscode.commands.executeCommand('setContext', 'branchlift.isExpanded', true);
    });

    // Command: Compare Folder (Context Menu)
    const compareFolderDisposable = vscode.commands.registerCommand('branchlift.compareFolder', (uri?: vscode.Uri) => uri && compare(uri));

    // Command: Open Diff
    const openDiffDisposable = vscode.commands.registerCommand('branchlift.openDiff', async (filePath: string, status: string, compareBranch: string) => {
        const localUri = vscode.Uri.file(path.join(await gitClient.getRoot(), filePath));
        let workingTreeUri = localUri;
        
        try {
            await vscode.workspace.fs.stat(localUri);
        } catch {
            // File does not exist locally (Added in the branch)
            workingTreeUri = emptyUri(filePath);
        }
        
        // Left side = Branch (Original/Read-Only)
        // Right side = Working Tree (Modified/Editable)
        const title = `${path.basename(filePath)} (${compareBranch} ↔ Working Tree)`;
        await vscode.commands.executeCommand('vscode.diff', branchUri(filePath, compareBranch), workingTreeUri, title);
    });

    // Command: Get Entire File
    const getFileDisposable = vscode.commands.registerCommand('branchlift.getFile', async (node: ChangeItem) => {
        if (!node) {
            return;
        }
        
        try {
            const changes = node.changes;
            const root = await gitClient.getRoot();

            // Git only sees files on disk, so edits that are not saved yet have to be handled first.
            const targets = new Set(changes.map(c => vscode.Uri.file(path.join(root, c.file)).toString()));
            const unsaved = vscode.workspace.textDocuments.filter(d => d.isDirty && targets.has(d.uri.toString()));
            if (unsaved.length > 0) {
                vscode.window.showErrorMessage(`Save or revert your unsaved edits first: ${unsaved.map(d => path.basename(d.fileName)).join(', ')}`);
                return;
            }

            const { uncommitted, deleted } = await gitClient.getLosses(changes);
            if (uncommitted.length > 0 || deleted.length > 0) {
                const detail = [
                    uncommitted.length > 0 ? `Uncommitted changes will be lost in:\n${listFiles(uncommitted)}` : '',
                    deleted.length > 0 ? `Will be deleted, as on ${node.compareBranch}:\n${listFiles(deleted)}` : ''
                ].filter(Boolean).join('\n\n');
                const proceed = 'Get Anyway';
                const answer = await vscode.window.showWarningMessage(
                    `Get ${node.filePath} from ${node.compareBranch}?`, { modal: true, detail }, proceed
                );
                if (answer !== proceed) {
                    return;
                }
            }

            await gitClient.getChanges(node.compareBranch, changes);
            vscode.window.showInformationMessage(`Got ${node.filePath} from ${node.compareBranch}`);
            
            // Remove it from the tree view since we already pulled the changes
            changeTreeProvider.removeChanges(changes);
        } catch (e: any) {
            showError(`Could not get ${node.filePath}`, e);
        }
    });

    // Command: Get Selected Lines
    const getSelectedLinesDisposable = vscode.commands.registerCommand('branchlift.getSelectedLines', async () => {
        const editor = vscode.window.activeTextEditor;
        const diff = activeBranchDiff();
        const editorUri = editor?.document.uri.toString();
        const onBranchSide = editorUri === diff?.original.toString();
        if (!editor || !diff || (!onBranchSide && editorUri !== diff.modified.toString())) {
            vscode.window.showErrorMessage('You must be in a BranchLift diff view to get selected lines.');
            return;
        }

        const selections = editor.selections.filter(s => !s.isEmpty);
        if (selections.length === 0) {
            vscode.window.showInformationMessage('No lines selected to transfer.');
            return;
        }

        const branchLines = documentLines(await vscode.workspace.openTextDocument(diff.original));
        const filePath = diff.original.path.substring(1);
        const localUri = vscode.Uri.file(path.join(await gitClient.getRoot(), filePath));

        try {
            await vscode.workspace.fs.stat(localUri);
        } catch {
            vscode.window.showErrorMessage(`${filePath} does not exist locally. Use Get Entire File instead.`);
            return;
        }

        // Whole lines are transferred. A selection that ends at column 0 does not include that line.
        const isSelected = (line: number) => selections.some(s =>
            line >= s.start.line && (line < s.end.line || (line === s.end.line && s.end.character > 0))
        );
        const localDocument = await vscode.workspace.openTextDocument(localUri);
        const version = localDocument.version;
        const hunks = await gitClient.diffLines(documentLines(localDocument), branchLines);
        const isCrossed = (line: number) => selections.some(s => s.start.line < line && s.end.line >= line);
        const fromLocal = onBranchSide ? undefined : branchLinesForLocal(hunks, localDocument.lineCount, isSelected, isCrossed);
        const lineEdits = planLineTransfer(hunks, branchLines, line => fromLocal ? fromLocal.has(line) : isSelected(line));
        if (lineEdits.length === 0) {
            vscode.window.showInformationMessage(onBranchSide
                ? 'The selected lines are already the same in your local file.'
                : 'The branch has nothing new for the selected lines. To get lines that are only on the branch, select from the line above them to the line below.');
            return;
        }
        if (localDocument.version !== version) {
            vscode.window.showErrorMessage(`${filePath} changed while getting lines. Please try again.`);
            return;
        }

        const edit = new vscode.WorkspaceEdit();
        edit.set(localUri, lineEdits.map(e => toTextEdit(localDocument, e)));
        
        const success = await vscode.workspace.applyEdit(edit);
        if (success) {
            vscode.window.showInformationMessage(`Transferred lines to ${filePath}. Please review the changes.`);
            if (onBranchSide) {
                // Open the local file at the first change so they can see it
                const target = new vscode.Range(lineEdits[0].start, 0, lineEdits[0].start, 0);
                await vscode.window.showTextDocument(localDocument, { preserveFocus: false, preview: false, selection: target });
            }
        } else {
            vscode.window.showErrorMessage('Failed to apply selected lines.');
        }
    });

    context.subscriptions.push(compareDisposable, clearSearchDisposable, collapseAllDisposable, expandAllDisposable, searchDisposable, compareFolderDisposable, openDiffDisposable, getFileDisposable, getSelectedLinesDisposable);
}

export function deactivate() {}
