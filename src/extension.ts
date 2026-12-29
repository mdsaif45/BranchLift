import * as vscode from 'vscode';
import * as path from 'path';
import { Branch, GitClient, GitError } from './git/GitClient';
import { LineEdit, branchLinesForLocal, planLineTransfer } from './git/lineTransfer';
import { selectBranch } from './ui/BranchSelector';
import { ChangeTreeProvider, ChangeItem, Comparison } from './ui/ChangeTreeProvider';
import { GitContentProvider, SCHEME, branchUri, emptyUri, isEmptyUri } from './ui/GitContentProvider';

/** The comparison to bring back when the window is reloaded. */
const SAVED = 'comparison';
interface SavedComparison {
    root: string;
    branch: Branch;
    folder?: string;
}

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

/** The BranchLift diff in the active tab, if there is one with lines to get: both sides must exist. */
function activeBranchDiff(): vscode.TabInputTextDiff | undefined {
    const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
    return input instanceof vscode.TabInputTextDiff && input.original.scheme === SCHEME
        && !isEmptyUri(input.original) && !isEmptyUri(input.modified) ? input : undefined;
}

/** Why these branch lines would arrive garbled in the local file, or undefined when they are fine. */
function encodingProblem(lines: string[], branch: vscode.TextDocument, local: vscode.TextDocument): string | undefined {
    const text = lines.join('\n');
    if (/[\uFFFD\0]/.test(text)) {
        return 'they contain characters that VS Code could not read. Set "files.encoding" to the encoding of the file, or use Get Entire File';
    }
    // VS Code versions before 1.100 do not tell the encoding.
    const [from, to] = [branch, local].map(d => (d.encoding as string | undefined)?.replace(/bom$/, ''));
    // eslint-disable-next-line no-control-regex
    if (from !== to && /[^\x00-\x7F]/.test(text)) {
        return `VS Code read the branch file as ${from}, but your file as ${to}. Set "files.encoding" so that both are the same, or use Get Entire File`;
    }
    return undefined;
}

function listFiles(files: string[]): string {
    const shown = files.slice(0, 10).map(f => `  ${f}`).join('\n');
    return files.length > 10 ? `${shown}\n  ...and ${files.length - 10} more` : shown;
}

export function activate(context: vscode.ExtensionContext) {
    // A repository can make Git run its own programs, so Git is not used before the user trusts it.
    if (vscode.workspace.isTrusted) {
        start(context);
    } else {
        context.subscriptions.push(vscode.workspace.onDidGrantWorkspaceTrust(() => start(context)));
    }
}

function start(context: vscode.ExtensionContext) {
    if (!vscode.workspace.workspaceFolders) {
        return;
    }

    const changeTreeProvider = new ChangeTreeProvider();
    const treeView = vscode.window.createTreeView('branchlift.changes', {
        treeDataProvider: changeTreeProvider,
        showCollapseAll: false // We use our own custom toggle
    });

    const setContext = (key: string, value: unknown) => vscode.commands.executeCommand('setContext', `branchlift.${key}`, value);
    const setState = (state?: string) => setContext('state', state);

    let comparison: Comparison | undefined;

    context.subscriptions.push(treeView, changeTreeProvider.onDidChangeTreeData(() => {
        const { total, shown } = changeTreeProvider.counts;
        setContext('hasChanges', total > 0);
        setContext('hasComparison', !!comparison);
        if (!comparison) {
            treeView.title = 'Changes';
            treeView.message = undefined;
            return;
        }
        const files = `${total} changed file${total === 1 ? '' : 's'}`;
        treeView.title = comparison.branch.name;
        // VS Code hides viewsWelcome (package.json), which describes the empty states, while a message is set.
        treeView.message = shown === 0 ? undefined : `${comparison.summary}: ${shown === total ? files : `${shown} of ${files}`}`;
        setState(shown > 0 ? 'changes' : total > 0 ? 'noMatches' : comparison.hadChanges ? 'done' : 'noChanges');
    }));

    const showError = (action: string, e: any) => vscode.window.showErrorMessage(`${action}: ${e.message}`);

    /** Shows that nothing can be compared, when that is what the error means. */
    const showUnusable = (e: unknown) => {
        if (e instanceof GitError && e.kind !== 'other') {
            comparison = undefined;
            changeTreeProvider.show(undefined, []);
            setState(e.kind);
        }
    };

    /** The repositories of the workspace folders, by root. Fails when there is none. */
    const findRepositories = async (): Promise<Map<string, GitClient>> => {
        const repositories = new Map<string, GitClient>();
        let error: unknown;
        for (const folder of vscode.workspace.workspaceFolders ?? []) {
            const client = new GitClient(folder.uri.fsPath);
            try {
                repositories.set(await client.getRoot(), client);
            } catch (e) {
                error = error ?? e;
            }
        }
        if (repositories.size === 0) {
            throw error;
        }
        return repositories;
    };

    const selectRepository = async (): Promise<GitClient | undefined> => {
        const repositories = await findRepositories();
        if (repositories.size === 1) {
            return [...repositories.values()][0];
        }
        const selected = await vscode.window.showQuickPick(
            [...repositories].map(([root, client]) => ({ label: path.basename(root), description: root, client })),
            { placeHolder: 'Which repository?' }
        );
        return selected?.client;
    };

    let latestLoad = 0;
    /** Compares and shows the result, unless a newer comparison was started meanwhile. */
    const load = async (client: GitClient, branch: Branch, folder?: string) => {
        const id = ++latestLoad;
        const root = await client.getRoot();
        const commit = await client.getCommit(branch);
        const currentBranch = await client.getCurrentBranch();
        const changes = await client.getChangedFiles(commit, folder);
        if (id !== latestLoad) {
            return;
        }
        const isSame = comparison?.root === root && comparison.branch.ref === branch.ref && comparison.folder === folder;
        const repository = (vscode.workspace.workspaceFolders ?? []).length > 1 ? `${path.basename(root)}: ` : '';
        const inFolder = folder ? ` in ${path.relative(root, folder).replace(/\\/g, '/') || path.basename(root)}` : '';
        comparison = {
            client, root, branch, commit, folder,
            summary: `${repository}${currentBranch} ← ${branch.name}${inFolder}`,
            // Refreshing after taking everything must not say that there never was anything.
            hadChanges: changes.length > 0 || (isSame && comparison!.hadChanges)
        };
        changeTreeProvider.show(comparison, changes);
        const saved: SavedComparison = { root, branch, folder };
        context.workspaceState.update(SAVED, saved);
        await watchHead(client);
    };

    // The list depends on what is checked out, so it follows switches, commits and merges, also from a terminal.
    let watched: { gitDir: string, watchers: vscode.Disposable[] } | undefined;
    let headTimer: NodeJS.Timeout | undefined;
    const stopWatching = () => {
        clearTimeout(headTimer);
        watched?.watchers.forEach(w => w.dispose());
        watched = undefined;
    };
    context.subscriptions.push({ dispose: stopWatching });
    const watchHead = async (client: GitClient) => {
        const gitDir = await client.getGitDir();
        if (watched?.gitDir === gitDir) {
            return;
        }
        stopWatching();
        const changed = () => {
            clearTimeout(headTimer);
            headTimer = setTimeout(() => {
                if (comparison) {
                    // If this fails, for example halfway through a rebase, the list on screen is still usable.
                    load(comparison.client, comparison.branch, comparison.folder).catch(() => undefined);
                }
            }, 500);
        };
        watched = {
            gitDir,
            watchers: [gitDir, path.join(gitDir, 'logs')].map(dir => {
                const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(dir), 'HEAD'));
                watcher.onDidChange(changed);
                watcher.onDidCreate(changed);
                return watcher;
            })
        };
    };

    const compare = async (folder?: vscode.Uri) => {
        try {
            // A folder is compared in the repository it is in, which need not be that of the first workspace folder.
            const client = folder ? new GitClient(folder.fsPath) : await selectRepository();
            if (!client) {
                return;
            }
            const branch = await selectBranch(client);
            if (!comparison) {
                setState(); // The branches were found, so an earlier "not a repository" no longer holds.
            }
            if (!branch) {
                return;
            }
            // A search belongs to the list it was typed for.
            changeTreeProvider.setSearchQuery('');
            await load(client, branch, folder?.fsPath);
            await vscode.commands.executeCommand('branchlift.changes.focus');
        } catch (e) {
            if (!folder) {
                showUnusable(e);
            }
            showError('Could not compare', e);
        }
    };

    const refresh = async () => {
        if (!comparison) {
            return;
        }
        try {
            await load(comparison.client, comparison.branch, comparison.folder);
        } catch (e) {
            showUnusable(e);
            showError('Could not refresh', e);
        }
    };

    // Bring back the comparison from before a reload. Without one, say right away when nothing can be compared.
    const saved = context.workspaceState.get<SavedComparison>(SAVED);
    (async () => {
        const repositories = await findRepositories();
        if (saved && !comparison && repositories.has(saved.root)) {
            await load(new GitClient(saved.root), saved.branch, saved.folder).catch(() => context.workspaceState.update(SAVED, undefined));
        }
    })().catch(showUnusable);

    // Initial context setup
    setContext('isExpanded', true);

    treeView.onDidCollapseElement(e => {
        changeTreeProvider.handleCollapse(e.element);
    });

    treeView.onDidExpandElement(e => {
        changeTreeProvider.handleExpand(e.element);
    });

    // For the "Get Selected Lines" menu. resourceScheme cannot tell: in a diff it is that of the local file on both sides.
    const updateInDiff = () => setContext('inDiff', !!activeBranchDiff());
    context.subscriptions.push(
        vscode.window.tabGroups.onDidChangeTabs(updateInDiff),
        vscode.window.tabGroups.onDidChangeTabGroups(updateInDiff)
    );
    updateInDiff();

    context.subscriptions.push(vscode.workspace.registerFileSystemProvider(SCHEME, new GitContentProvider(), { isReadonly: true }));

    const search = () => {
        const inputBox = vscode.window.createInputBox();
        inputBox.placeholder = 'Search files, folders, or extensions...';
        inputBox.prompt = 'Realtime filter for BranchLift tree';
        inputBox.value = changeTreeProvider.query;

        inputBox.onDidChangeValue(query => {
            changeTreeProvider.setSearchQuery(query);
        });

        inputBox.onDidAccept(() => inputBox.hide());
        inputBox.onDidHide(() => inputBox.dispose());

        inputBox.show();
    };

    const expandAll = (expanded: boolean) => {
        changeTreeProvider.setGlobalExpand(expanded);
        setContext('isExpanded', expanded);
    };

    const openDiff = async (item?: ChangeItem) => {
        if (!item) {
            return;
        }
        const { root, commit, branch } = item.comparison;
        const name = path.basename(item.filePath);
        const localUri = vscode.Uri.file(path.join(root, item.filePath));
        const originalUri = branchUri(root, commit, item.filePath);

        const isLocal = await vscode.workspace.fs.stat(localUri).then(() => true, () => false);
        const onlySide = item.status === 'D' ? localUri : isLocal ? undefined : originalUri;
        try {
            // An image preview fails on an empty side, so an image that only one side has opens by itself.
            // Like Git, this takes a file with a NUL byte near the start for a binary file.
            if (onlySide && (await vscode.workspace.fs.readFile(onlySide)).subarray(0, 8000).includes(0)) {
                await vscode.commands.executeCommand('vscode.open', onlySide, { preview: true });
                return;
            }
            // Left side = Branch (Original/Read-Only)
            // Right side = Working Tree (Modified/Editable)
            await vscode.commands.executeCommand(
                'vscode.diff',
                item.status === 'D' ? emptyUri(item.filePath) : originalUri,
                isLocal ? localUri : emptyUri(item.filePath),
                `${name} (${item.status === 'D' ? `deleted on ${branch.name}` : isLocal ? `${branch.name} ↔ Working Tree` : `only on ${branch.name}`})`
            );
        } catch (e) {
            showError(`Could not open ${item.filePath}`, e);
        }
    };

    // Gets a file, or every change listed under a folder.
    const get = async (item?: ChangeItem) => {
        if (!item) {
            return;
        }

        const { client, root, commit, branch } = item.comparison;
        try {
            const changes = item.changes;

            // Git only sees files on disk, so edits that are not saved yet have to be handled first.
            const targets = new Set(changes.map(c => vscode.Uri.file(path.join(root, c.file)).toString()));
            const unsaved = vscode.workspace.textDocuments.filter(d => d.isDirty && targets.has(d.uri.toString()));
            if (unsaved.length > 0) {
                vscode.window.showErrorMessage(`Save or revert your unsaved edits first: ${unsaved.map(d => path.basename(d.fileName)).join(', ')}`);
                return;
            }

            const { uncommitted, deleted } = await client.getLosses(changes);
            if (uncommitted.length > 0 || deleted.length > 0) {
                const detail = [
                    uncommitted.length > 0 ? `Uncommitted changes will be lost in:\n${listFiles(uncommitted)}` : '',
                    deleted.length > 0 ? `Will be deleted, as on ${branch.name}:\n${listFiles(deleted)}` : ''
                ].filter(Boolean).join('\n\n');
                const proceed = 'Get Anyway';
                const answer = await vscode.window.showWarningMessage(
                    `Get ${item.filePath} from ${branch.name}?`, { modal: true, detail }, proceed
                );
                if (answer !== proceed) {
                    return;
                }
            }

            await client.getChanges(commit, changes);
            vscode.window.showInformationMessage(`Got ${item.filePath} from ${branch.name}`);

            // Remove it from the tree view since we already pulled the changes
            changeTreeProvider.removeChanges(changes);
        } catch (e) {
            showError(`Could not get ${item.filePath}`, e);
        }
    };

    const getSelectedLines = async () => {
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

        const filePath = diff.original.path.substring(1);
        try {
            const branchDocument = await vscode.workspace.openTextDocument(diff.original);
            const branchLines = documentLines(branchDocument);
            // Whole lines are transferred. A selection that ends at column 0 does not include that line.
            const isSelected = (line: number) => selections.some(s =>
                line >= s.start.line && (line < s.end.line || (line === s.end.line && s.end.character > 0))
            );
            const localDocument = await vscode.workspace.openTextDocument(diff.modified);
            const version = localDocument.version;
            const hunks = await new GitClient(path.dirname(diff.modified.fsPath)).diffLines(documentLines(localDocument), branchLines);
            const isCrossed = (line: number) => selections.some(s => s.start.line < line && s.end.line >= line);
            const fromLocal = onBranchSide ? undefined : branchLinesForLocal(hunks, localDocument.lineCount, isSelected, isCrossed);
            const lineEdits = planLineTransfer(hunks, branchLines, line => fromLocal ? fromLocal.has(line) : isSelected(line));
            if (lineEdits.length === 0) {
                vscode.window.showInformationMessage(onBranchSide
                    ? 'The selected lines are already the same in your local file.'
                    : 'The branch has nothing new for the selected lines. To get lines that are only on the branch, select from the line above them to the line below.');
                return;
            }
            const problem = encodingProblem(lineEdits.flatMap(e => e.lines), branchDocument, localDocument);
            if (problem) {
                vscode.window.showErrorMessage(`The lines were not transferred: ${problem}.`);
                return;
            }
            if (localDocument.version !== version) {
                vscode.window.showErrorMessage(`${filePath} changed while getting lines. Please try again.`);
                return;
            }

            const edit = new vscode.WorkspaceEdit();
            edit.set(diff.modified, lineEdits.map(e => toTextEdit(localDocument, e)));
            if (!await vscode.workspace.applyEdit(edit)) {
                vscode.window.showErrorMessage('Failed to apply selected lines.');
                return;
            }
            vscode.window.showInformationMessage(`Transferred lines to ${filePath}. Please review the changes.`);
            if (onBranchSide) {
                // Open the local file at the first change so they can see it
                const target = new vscode.Range(lineEdits[0].start, 0, lineEdits[0].start, 0);
                await vscode.window.showTextDocument(localDocument, { preserveFocus: false, preview: false, selection: target });
            }
        } catch (e) {
            showError(`Could not get lines of ${filePath}`, e);
        }
    };

    const commands: Record<string, (...args: any[]) => unknown> = {
        compareBranch: () => compare(),
        compareFolder: (uri?: vscode.Uri) => uri && compare(uri),
        refresh,
        search,
        clearSearch: () => changeTreeProvider.setSearchQuery(''),
        collapseAll: () => expandAll(false),
        expandAll: () => expandAll(true),
        openDiff,
        getFile: get,
        getFolder: get,
        getSelectedLines
    };
    for (const [name, run] of Object.entries(commands)) {
        context.subscriptions.push(vscode.commands.registerCommand(`branchlift.${name}`, run));
    }
}

export function deactivate() {}
