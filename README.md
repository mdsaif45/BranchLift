# BranchLift

**Take only the files, folders or lines you need from another Git branch, without merging it.**

If you know "Compare with Branch" and "Get from Branch" from JetBrains IDEs, this brings that workflow to VS Code.

![Comparing with a branch, taking one line from a diff, then taking a whole file](images/demo.gif)

## When it helps

- You need one fix from a colleague's branch, but not the rest of it.
- A commit mixes things you want with things you don't, so a cherry-pick takes too much.
- You are splitting a large branch into smaller pull requests.

## Quick start

1. Open the **BranchLift** view in the Activity Bar and click **Compare with Branch**.
2. Pick a branch. The view lists the files that were added, changed or deleted on it since it split from yours.
3. Take what you need:
   - **A file or folder:** hover over it and click the download icon, or right-click it.
   - **Some lines:** click the file, select lines on the branch side (left), right-click and choose **Get Selected Lines from Branch**.
4. Review the changes and commit them as your own. Nothing is committed for you.

## Take only some lines

![A diff with three lines selected and "Get Selected Lines from Branch" in the right-click menu](images/get-lines.png)

The selected lines replace the matching lines in your file, even when the line numbers differ.

- Whole lines are taken, even if you select part of a line.
- Lines that exist only in your file are kept, unless you select the whole changed block that replaces them.
- If VS Code shows the diff in one column, select your local lines instead. To get lines that are only on the branch, select from the line above them to the line below.

## Your work is safe

![A confirmation that lists the uncommitted file that would be overwritten](images/confirm.png)

- BranchLift asks before it overwrites uncommitted changes or deletes a file.
- Getting a folder changes only the files listed under it.
- If the text of a file cannot be read correctly, nothing is written.

## Find the right branch

![The branch list, with the most recently used branches first and their age](images/branches.png)

Local and remote branches are listed with the most recently used first. BranchLift runs `git fetch` in the background and adds new branches while the list is open. If you are offline, it uses the branches you already have.

## Good to know

- Files that are already the same in your working tree are not listed.
- A renamed file appears as one deleted and one added file.
- The list refreshes when you switch branches, commit or merge. After other edits, click the refresh icon.
- Click the search icon to filter the list by file or folder name.
- You can also right-click a folder in the Explorer and choose **Compare with Branch...** to compare only that folder.
- BranchLift has no account and no telemetry. It only runs the Git you have installed, which contacts your own remotes.

## Requirements

- VS Code 1.80 or higher.
- Git 2.23 or higher, installed and on your system's PATH.

## Problems and ideas

Please [open an issue](https://github.com/mdsaif45/BranchLift/issues). Changes are listed in the [change log](CHANGELOG.md).

## License

[MIT](LICENSE)
