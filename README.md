# BranchLift

<p align="center">
  <img src="resources/icon.png" width="128" alt="BranchLift Logo">
</p>

BranchLift is a lightweight, CLI-first VS Code extension inspired by JetBrains' popular **"Compare with Branch" -> "Get from Branch"** workflow. It allows you to seamlessly selectively transfer files, folders, and specific code hunks from any other Git branch directly into your current working tree.

## Features

- **Nested Branch Changes Tree**: View a clean, hierarchical tree of all file additions, modifications, and deletions between your current working tree and any target branch.
- **Get Entire File**: Hover over a file in the changes tree and click the download icon to replace your local version with the branch version. A renamed file appears as one deleted and one added file.
- **Get Entire Folder**: Do the same on a folder to get every change listed under it. Files that are not listed are never touched.
- **Get Selected Lines (Hunks)**: Open a diff view, highlight the lines you want on the branch side (left), right-click, and select **"Get Selected Lines"**. They replace the matching lines in your local file (right), even when line numbers differ. Whole lines are transferred, and lines that exist only in your file are kept unless you select the whole changed block that replaces them.
- **Asks Before Losing Work**: You must confirm before uncommitted changes are overwritten or a file is deleted.
- **Real-time Tree Filtering**: Click inside the BranchLift tree and start typing to instantly filter down the changes list natively within VS Code.

## Usage

1. Open the **BranchLift** view from your Activity Bar.
2. Click **Compare with Branch**, or the compare icon in the view's title bar.
3. Select the branch you want to pull changes from. BranchLift will automatically run a background `git fetch` to ensure it has the latest remote data.
4. Explore the nested tree of differences. Click on any file to open a Diff view.
5. Hover over files or folders and click the download icon to pull them in entirely, or select code within the diff and right-click to pull just that specific block!

## Requirements

- VS Code version `1.80.0` or higher.
- Git 2.23 or higher must be installed and accessible in your system's PATH.

## License

This extension is licensed under the [MIT License](LICENSE).
