import * as vscode from 'vscode';
import * as path from 'path';

export class ChangeNode {
    constructor(
        public name: string,
        public isDirectory: boolean,
        public fullPath: string,
        public children: Map<string, ChangeNode> = new Map(),
        public status?: string,
        public compareBranch?: string
    ) {}
}

export class ChangeItem extends vscode.TreeItem {
    constructor(
        public readonly node: ChangeNode,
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
                arguments: [node.fullPath, node.status, node.compareBranch]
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

    get filePath() { return this.node.fullPath; }
    get compareBranch() { return this.node.compareBranch!; }
}

export class ChangeTreeProvider implements vscode.TreeDataProvider<ChangeItem> {
    private _onDidChangeTreeData = new vscode.EventEmitter<ChangeItem | undefined | void>();
    readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

    private rootNodes: Map<string, ChangeNode> = new Map();
    private currentChanges: { status: string, file: string }[] = [];
    private currentCompareBranch: string = '';
    private searchQuery: string = '';
    
    private nodeStates = new Map<string, vscode.TreeItemCollapsibleState>();
    private isGlobalExpanded = true;

    setGlobalExpand(expanded: boolean) {
        this.isGlobalExpanded = expanded;
        this.nodeStates.clear();
        this.refresh(this.currentCompareBranch, this.currentChanges, true);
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
        this.refresh(this.currentCompareBranch, this.currentChanges, true);
    }

    refresh(compareBranch: string, changes: { status: string, file: string }[], keepState = false): void {
        if (!keepState && this.currentCompareBranch !== compareBranch) {
            this.nodeStates.clear();
        }
        this.currentCompareBranch = compareBranch;
        this.currentChanges = changes;
        this.rootNodes.clear();

        // Apply search filter if present
        const filteredChanges = this.searchQuery
            ? changes.filter(c => c.file.toLowerCase().includes(this.searchQuery))
            : changes;

        for (const change of filteredChanges) {
            // handle both forward and backslashes in paths just in case, Git usually returns forward slashes
            const parts = change.file.split(/[/\\]/);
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
                        isFile ? change.status : undefined,
                        compareBranch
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
                return new ChangeItem(node, vscode.TreeItemCollapsibleState.None);
            }
            
            let state = this.nodeStates.get(node.fullPath);
            if (state === undefined) {
                state = this.isGlobalExpanded ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed;
                this.nodeStates.set(node.fullPath, state);
            }
            
            return new ChangeItem(node, state);
        });

        return Promise.resolve(items);
    }

    removeChange(filePath: string) {
        // Remove exact file match, or any file that is inside the folder
        this.currentChanges = this.currentChanges.filter(c => 
            c.file !== filePath && !c.file.startsWith(filePath + '/')
        );
        // We call refresh directly to rebuild the tree with the filtered changes
        this.refresh(this.currentCompareBranch, this.currentChanges, true);
    }
}
