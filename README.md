# BranchLift

<p align="center">
  <img src="resources/icon.png" width="128" alt="BranchLift Logo">
</p>

BranchLift is a lightweight, CLI-first VS Code extension inspired by JetBrains' popular **"Compare with Branch" -> "Get from Branch"** workflow. It allows you to seamlessly selectively transfer files, folders, and specific code hunks from any other Git branch directly into your current working tree.

## Features

- **Nested Branch Changes Tree**: View a clean, hierarchical tree of the files added, modified, or deleted on another branch since it split from yours. Files that are already the same in your working tree are left out.
- **Get Entire File**: Hover over a file in the changes tree and click the download icon, or right-click the file, to replace your local version with the branch version. A renamed file appears as one deleted and one added file.
- **Get Entire Folder**: Do the same on a folder to get every change listed under it. Files that are not listed are never touched.
- **Get Selected Lines (Hunks)**: Open a diff view, highlight the lines you want on the branch side (left), right-click, and select **"Get Selected Lines from Branch"**. They replace the matching lines in your local file (right), even when line numbers differ. Whole lines are transferred, and lines that exist only in your file are kept unless you select the whole changed block that replaces them. If VS Code shows the diff in one column, select your local lines instead. To get lines that are only on the branch, select from the line above them to the line below.
- **Asks Before Losing Work**: You must confirm before uncommitted changes are overwritten or a file is deleted.
- **Real-time Tree Filtering**: Click the search icon in the view's title bar and type to filter the list by file or folder name.

## Usage

1. Open the **BranchLift** view from your Activity Bar.
2. Click **Compare with Branch**, or the compare icon in the view's title bar.
3. Select the branch you want to pull changes from. The most recently used ones come first. BranchLift runs `git fetch` in the background and updates the list when it is done. If you are offline, it uses the branches you already have.
4. Explore the nested tree of differences. Click on any file to open a Diff view. The tree refreshes when you switch branches or commit; after other edits, click the refresh icon.
5. Hover over files or folders and click the download icon to pull them in entirely, or select code within the diff and right-click to pull just that specific block!

## Requirements

- VS Code version `1.80.0` or higher.
- Git 2.23 or higher must be installed and accessible in your system's PATH.

## License

This extension is licensed under the [MIT License](LICENSE).
