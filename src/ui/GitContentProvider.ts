import * as vscode from 'vscode';
import { GitClient } from '../git/GitClient';

export class GitContentProvider implements vscode.TextDocumentContentProvider {
    constructor(private gitClient: GitClient) {}

    async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
        // uri format: branchlift:path/to/file.ext?branch=feature-branch
        const queryParams = new URLSearchParams(uri.query);
        
        if (queryParams.get('empty') === 'true') {
            return '';
        }

        const branch = queryParams.get('branch');
        if (!branch) {
            return '';
        }
        
        try {
            const safePath = uri.path.startsWith('/') ? uri.path.substring(1) : uri.path;
            return await this.gitClient.getFileContentFromBranch(branch, safePath);
        } catch (e) {
            // File might not exist in that branch (e.g. if it was Added in the current branch only)
            return ''; 
        }
    }
}
