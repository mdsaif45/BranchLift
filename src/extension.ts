import * as vscode from 'vscode';

export function activate(context: vscode.ExtensionContext) {
    console.log('BranchLift extension is now active!');

    let disposable = vscode.commands.registerCommand('branchlift.compareBranch', async () => {
        vscode.window.showInformationMessage('BranchLift: Compare Branch command invoked!');
    });

    context.subscriptions.push(disposable);
}

export function deactivate() {}
