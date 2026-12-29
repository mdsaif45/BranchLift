import * as vscode from 'vscode';
import { Branch, Change, GitClient } from '../git/GitClient';

/** What the tree shows: the changes on a branch, at the commit it was on when it was compared. */
export interface Comparison {
    client: GitClient;
    root: string;
    branch: Branch;
    commit: string;
    /** Set when only this folder was compared. */
    folder?: string;
    /** Such as "main ← feature". */
    summary: string;
    hadChanges: boolean;
}

export class ChangeNode {
    constructor(
        public name: string,
        public isDirectory: boolean,
        public fullPath: string,
        public children: Map<string, ChangeNode> = new Map(),
        public status?: string
    ) {}
}

export class ChangeItem extends vscode.TreeItem {
    constructor(
        public readonly node: ChangeNode,
        public readonly comparison: Comparison,
        public readonly collapsibleState: vscode.TreeItemCollapsibleState
    ) {
        super(node.name, collapsibleState);
        this.id = `${node.fullPath}|${collapsibleState}`;
        
        if (!node.isDirectory) {
            this.contextValue = 'changeItem';
            this.tooltip = `${node.fullPath} (${node.status})`;
            this.command = {
                command: 'branchlift.openDiff',
                title: 'Open Diff',
                arguments: [this]
            };
            
            if (node.status === 'A') {
                this.iconPath = new vscode.ThemeIcon('diff-added', new vscode.ThemeColor('gitDecoration.addedResourceForeground'));
            } else if (node.status === 'M') {
                this.iconPath = new vscode.ThemeIcon('diff-modified', new vscode.ThemeColor('gitDecoration.modifiedResourceForeground'));
            } else if (node.status === 'D') {
                this.iconPath = new vscode.ThemeIcon('diff-removed', new vscode.ThemeColor('gitDecoration.deletedResourceForeground'));
            }
        } else {
            this.contextValue = 'changeFolder';
            this.iconPath = vscode.ThemeIcon.Folder;
        }
    }

    /** The changed files this item stands for: itself, or every file shown under the folder. */
    get changes(): Change[] {
        const collect = (node: ChangeNode): Change[] => node.isDirectory
            ? [...node.children.values()].flatMap(collect)
            : [{ status: node.status!, file: node.fullPath }];
        return collect(this.node);
    }
    get filePath() { return this.node.fullPath; }
    get status() { return this.node.status; }
}

export class ChangeTreeProvider implements vscode.TreeDataProvider<ChangeItem> {
    private _onDidChangeTreeData = new vscode.EventEmitter<ChangeItem | undefined | void>();
    readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

    private rootNodes: Map<string, ChangeNode> = new Map();
    private currentChanges: Change[] = [];
    private comparison: Comparison | undefined;
    private searchQuery: string = '';

    private nodeStates = new Map<string, vscode.TreeItemCollapsibleState>();
    private isGlobalExpanded = true;

    get query(): string {
        return this.searchQuery;
    }

    /** How many changes there are, and how many of them match the search. */
    get counts(): { total: number, shown: number } {
        return { total: this.currentChanges.length, shown: this.filterChanges().length };
    }

    private filterChanges(): Change[] {
        return this.searchQuery
            ? this.currentChanges.filter(c => c.file.toLowerCase().includes(this.searchQuery))
            : this.currentChanges;
    }

    setGlobalExpand(expanded: boolean) {
        this.isGlobalExpanded = expanded;
        this.nodeStates.clear();
        this.rebuild();
    }

    handleCollapse(element: ChangeItem) {
        const markCollapsed = (node: ChangeNode) => {
            if (!node.isDirectory) return;
            this.nodeStates.set(node.fullPath, vscode.TreeItemCollapsibleState.Collapsed);
            for (const child of node.children.values()) {
                markCollapsed(child);
            }
        };
        markCollapsed(element.node);
    }

    handleExpand(element: ChangeItem) {
        this.nodeStates.set(element.node.fullPath, vscode.TreeItemCollapsibleState.Expanded);
    }

    setSearchQuery(query: string) {
        this.searchQuery = query.toLowerCase();
        vscode.commands.executeCommand('setContext', 'branchlift.isSearching', this.searchQuery.length > 0);
        this.rebuild();
    }

    /** Shows a comparison, or nothing. Folders stay open or closed while the branch is the same. */
    show(comparison: Comparison | undefined, changes: Change[]): void {
        if (this.comparison?.root !== comparison?.root || this.comparison?.branch.ref !== comparison?.branch.ref) {
            this.nodeStates.clear();
        }
        this.comparison = comparison;
        this.currentChanges = changes;
        this.rebuild();
    }

    private rebuild(): void {
        this.rootNodes.clear();

        for (const change of this.filterChanges()) {
            const parts = change.file.split('/');
            let currentLevel = this.rootNodes;
            let currentPath = '';

            for (let i = 0; i < parts.length; i++) {
                const part = parts[i];
                currentPath = currentPath ? `${currentPath}/${part}` : part;
                const isFile = i === parts.length - 1;

                if (!currentLevel.has(part)) {
                    currentLevel.set(part, new ChangeNode(
                        part,
                        !isFile,
                        currentPath,
                        new Map(),
                        isFile ? change.status : undefined
                    ));
                }

                currentLevel = currentLevel.get(part)!.children;
            }
        }
        this._onDidChangeTreeData.fire();
    }

    getTreeItem(element: ChangeItem): vscode.TreeItem {
        return element;
    }

    getChildren(element?: ChangeItem): Thenable<ChangeItem[]> {
        const comparison = this.comparison;
        if (!comparison) {
            return Promise.resolve([]);
        }
        const nodesMap = element ? element.node.children : this.rootNodes;
        
        // Sort: folders first, then files alphabetically
        const nodes = Array.from(nodesMap.values()).sort((a, b) => {
            if (a.isDirectory !== b.isDirectory) {
                return a.isDirectory ? -1 : 1;
            }
            return a.name.localeCompare(b.name);
        });

        // Apply custom state logic
        const items = nodes.map(node => {
            if (!node.isDirectory) {
                return new ChangeItem(node, comparison, vscode.TreeItemCollapsibleState.None);
            }
            
            let state = this.nodeStates.get(node.fullPath);
            if (state === undefined) {
                state = this.isGlobalExpanded ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed;
                this.nodeStates.set(node.fullPath, state);
            }
            
            return new ChangeItem(node, comparison, state);
        });

        return Promise.resolve(items);
    }

    removeChanges(changes: Change[]) {
        const done = new Set(changes.map(c => c.file));
        this.currentChanges = this.currentChanges.filter(c => !done.has(c.file));
        this.rebuild();
    }
}
