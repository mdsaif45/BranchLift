import * as vscode from 'vscode';
import { GitClient } from '../git/GitClient';

// Uri.from escapes characters such as # and ? in file names. Uri.parse would cut the path there.
export function branchUri(filePath: string, branch: string): vscode.Uri {
    return vscode.Uri.from({ scheme: 'branchlift', path: `/${filePath}`, query: new URLSearchParams({ branch }).toString() });
}

export function emptyUri(filePath: string): vscode.Uri {
    return vscode.Uri.from({ scheme: 'branchlift', path: `/${filePath}`, query: 'empty=true' });
}

export class GitContentProvider implements vscode.TextDocumentContentProvider {
    constructor(private gitClient: GitClient) {}

    async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
        // uri format: branchlift:/path/to/file.ext?branch=feature-branch
        const queryParams = new URLSearchParams(uri.query);
        
        if (queryParams.get('empty') === 'true') {
            return '';
        }

        const branch = queryParams.get('branch');
        if (!branch) {
            return '';
        }
        
        try {
            return await this.gitClient.getFileContentFromBranch(branch, uri.path.substring(1));
        } catch (e) {
            // File might not exist in that branch (e.g. if it was Added in the current branch only)
            return ''; 
        }
    }
}
