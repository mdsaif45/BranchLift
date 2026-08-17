# BranchLift for Visual Studio

Same workflow as the [VS Code extension](../src): compare with another branch, then pull an
entire file or just the selected lines into your current working tree — without merging the
whole branch. No JetBrains IDE required.

## Requirements

- Visual Studio 2022 (Community/Professional/Enterprise), with the **Visual Studio extension
  development** workload installed.
- Git on `PATH` (`git.exe`).

## Build

```bash
Open vs-extension/BranchLift.VisualStudio.sln in VS 2022, then Build.
```

Press **F5** to launch the Experimental Instance for debugging (loads the extension into a
sandboxed `devenv /rootsuffix Exp`).

## Commands

| Command | Where | Equivalent VS Code command |
|---|---|---|
| `BranchLift: Compare with Branch...` | Tools menu, opens tool window | `branchlift.compareBranch` |
| Compare with Branch (folder) | Solution Explorer folder context menu | `branchlift.compareFolder` |
| Get Entire File | Right-click a file in the Changes tool window | `branchlift.getFile` |
| Get Selected Lines (BranchLift) | Editor context menu, inside a BranchLift diff | `branchlift.getSelectedLines` |

## Architecture

```
BranchLiftPackage (AsyncPackage)
        │
        ├── ChangesToolWindow (WPF tool window: file tree grouped by folder)
        │        └── ChangeTreeViewModel  (search / expand-collapse / remove-on-restore)
        │
        ├── BranchPickerWindow  (filterable branch picker, mirrors VS Code QuickPick)
        │
        ├── DiffViewerService   (IVsDifferenceService — VS's native diff viewer;
        │                        left = branch content, right = working tree file)
        │
        └── Git/GitClient.cs    (shells out to git.exe: branch, diff --name-status,
                                  show, restore --source= — same commands as the
                                  VS Code extension's GitClient.ts)
```

No embedded Git, no Electron/WebView equivalent — uses native VS APIs (tool window, diff
service, editor selection) the same way the VS Code extension uses native VS Code APIs.
