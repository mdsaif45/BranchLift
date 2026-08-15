import * as vscode from 'vscode';
import * as path from 'path';

export class ChangeItem extends vscode.TreeItem {
    constructor(
        public readonly label: string,
        public readonly status: string,
        public readonly filePath: string,
        public readonly compareBranch: string,
        public readonly collapsibleState: vscode.TreeItemCollapsibleState,
        public readonly command?: vscode.Command
    ) {
        super(label, collapsibleState);
        this.tooltip = `${this.filePath} (${this.status})`;
        
        // Show relative path in description
        const dir = path.dirname(this.filePath);
        this.description = dir !== '.' ? dir : '';
        
        // Use standard icons for status
        if (this.status === 'A') {
            this.iconPath = new vscode.ThemeIcon('diff-added', new vscode.ThemeColor('gitDecoration.addedResourceForeground'));
        } else if (this.status === 'M') {
            this.iconPath = new vscode.ThemeIcon('diff-modified', new vscode.ThemeColor('gitDecoration.modifiedResourceForeground'));
        } else if (this.status === 'D') {
            this.iconPath = new vscode.ThemeIcon('diff-removed', new vscode.ThemeColor('gitDecoration.deletedResourceForeground'));
        }
    }
    
    contextValue = 'changeItem';
}

export class ChangeTreeProvider implements vscode.TreeDataProvider<ChangeItem> {
    private _onDidChangeTreeData: vscode.EventEmitter<ChangeItem | undefined | void> = new vscode.EventEmitter<ChangeItem | undefined | void>();
    readonly onDidChangeTreeData: vscode.Event<ChangeItem | undefined | void> = this._onDidChangeTreeData.event;

    private changes: { status: string, file: string }[] = [];
    private compareBranch: string = '';

    constructor() {}

    refresh(compareBranch: string, changes: { status: string, file: string }[]): void {
        this.compareBranch = compareBranch;
        this.changes = changes;
        this._onDidChangeTreeData.fire();
    }

    getTreeItem(element: ChangeItem): vscode.TreeItem {
        return element;
    }

    getChildren(element?: ChangeItem): Thenable<ChangeItem[]> {
        if (!this.compareBranch || this.changes.length === 0) {
            return Promise.resolve([]);
        }

        if (element) {
            return Promise.resolve([]); // No nested tree for now
        } else {
            const items = this.changes.map(change => {
                const fileName = path.basename(change.file);
                return new ChangeItem(
                    fileName,
                    change.status,
                    change.file,
                    this.compareBranch,
                    vscode.TreeItemCollapsibleState.None,
                    {
                        command: 'branchlift.openDiff',
                        title: 'Open Diff',
                        arguments: [change.file, change.status, this.compareBranch]
                    }
                );
            });
            return Promise.resolve(items);
        }
    }
}
