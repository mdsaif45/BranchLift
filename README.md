# BranchLift

<p align="center">
  <img src="resources/icon.png" width="128" alt="BranchLift Logo">
</p>

BranchLift is a lightweight, CLI-first VS Code extension inspired by JetBrains' popular **"Compare with Branch" -> "Get from Branch"** workflow. It allows you to seamlessly selectively transfer files, folders, and specific code hunks from any other Git branch directly into your current working tree.

## Features

- **Nested Branch Changes Tree**: View a clean, hierarchical tree of all file additions, modifications, and deletions between your current working tree and any target branch.
- **Get Entire File**: Right-click any file in the changes tree to instantly replace your local version with the branch version.
- **Get Entire Folder**: Recursively pull an entire folder's contents from another branch directly into your working directory.
- **Get Selected Lines (Hunks)**: Open a diff view, highlight the specific lines you want from the target branch (right side), right-click, and select **"Get Selected Lines"** to seamlessly inject them into your local file (left side).
- **Real-time Tree Filtering**: Click inside the BranchLift tree and start typing to instantly filter down the changes list natively within VS Code.

## Usage

1. Open the **BranchLift** view from your Activity Bar.
2. Click the **Compare & Select Changes from Branch** icon (or use the command palette).
3. Select the branch you want to pull changes from. BranchLift will automatically run a background `git fetch` to ensure it has the latest remote data.
4. Explore the nested tree of differences. Click on any file to open a Diff view.
5. Right-click files or folders to pull them in entirely, or select code within the diff and right-click to pull just that specific block!

## Requirements

- VS Code version `1.80.0` or higher.
- Git must be installed and accessible in your system's PATH.

## License

This extension is licensed under the [MIT License](LICENSE).
