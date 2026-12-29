import * as vscode from 'vscode';
import { GitClient } from '../git/GitClient';

export const SCHEME = 'branchlift';

/**
 * The address of a file at a commit. It names the repository and the commit, so an open tab keeps
 * showing the same content when another repository is compared, or when the branch moves or goes away.
 */
export function branchUri(root: string, commit: string, filePath: string): vscode.Uri {
    // Uri.from escapes characters such as # and ? in file names. Uri.parse would cut the path there.
    return vscode.Uri.from({ scheme: SCHEME, path: `/${filePath}`, query: new URLSearchParams({ root, commit }).toString() });
}

/** Stands for the missing side of a file that only one side has. */
export function emptyUri(filePath: string): vscode.Uri {
    return vscode.Uri.from({ scheme: SCHEME, path: `/${filePath}`, query: 'empty=true' });
}

export function isEmptyUri(uri: vscode.Uri): boolean {
    return uri.scheme === SCHEME && uri.query === 'empty=true';
}

/**
 * Serves branch files as bytes, so that VS Code decodes them with the same settings as local files,
 * and can show images.
 */
export class GitContentProvider implements vscode.FileSystemProvider {
    // A file at a commit never changes.
    readonly onDidChangeFile = new vscode.EventEmitter<vscode.FileChangeEvent[]>().event;

    async readFile(uri: vscode.Uri): Promise<Uint8Array> {
        if (isEmptyUri(uri)) {
            return new Uint8Array();
        }
        const query = new URLSearchParams(uri.query);
        const root = query.get('root');
        const commit = query.get('commit');
        if (!root || !commit || !/^[0-9a-f]{40,64}$/.test(commit)) {
            throw vscode.FileSystemError.FileNotFound(uri);
        }
        try {
            return await new GitClient(root).getFileContent(commit, uri.path.substring(1));
        } catch {
            throw vscode.FileSystemError.FileNotFound(uri);
        }
    }

    async stat(uri: vscode.Uri): Promise<vscode.FileStat> {
        return { type: vscode.FileType.File, ctime: 0, mtime: 0, size: (await this.readFile(uri)).length };
    }

    watch(): vscode.Disposable {
        return new vscode.Disposable(() => undefined);
    }

    readDirectory(): never { throw vscode.FileSystemError.NoPermissions(); }
    createDirectory(): never { throw vscode.FileSystemError.NoPermissions(); }
    writeFile(): never { throw vscode.FileSystemError.NoPermissions(); }
    delete(): never { throw vscode.FileSystemError.NoPermissions(); }
    rename(): never { throw vscode.FileSystemError.NoPermissions(); }
}
