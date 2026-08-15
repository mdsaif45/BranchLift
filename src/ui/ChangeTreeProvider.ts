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

    setSearchQuery(query: string) {
        this.searchQuery = query.toLowerCase();
        this.refresh(this.currentCompareBranch, this.currentChanges);
    }

    refresh(compareBranch: string, changes: { status: string, file: string }[]): void {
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

        // Auto-expand all folders -> Change to default collapsed
        const items = nodes.map(node => new ChangeItem(
            node,
            node.isDirectory ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None
        ));

        return Promise.resolve(items);
    }

    removeChange(filePath: string) {
        // Remove exact file match, or any file that is inside the folder
        this.currentChanges = this.currentChanges.filter(c => 
            c.file !== filePath && !c.file.startsWith(filePath + '/')
        );
        // We call refresh directly to rebuild the tree with the filtered changes
        this.refresh(this.currentCompareBranch, this.currentChanges);
    }
}
