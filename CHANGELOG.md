# Change Log

All notable changes to the "branchlift" extension will be documented in this file.

## [0.3.0] - 2026-12-27
### Added
- Refresh button. The list also refreshes by itself after a branch switch, commit or merge, also from a terminal.
- The comparison and open diffs come back after the window is reloaded.
- Right-click menu on files and folders in the list.
- Images open as a preview or a side-by-side comparison.
- With several repositories in one window, BranchLift asks which one to compare.
- In Restricted Mode the panel explains that the workspace must be trusted first.

### Changed
- The branch list shows the most recently used branches first, with their age. It updates while open when the fetch finds new branches, and marks branches that were deleted on the server.
- Fetching no longer removes remote branches from your repository.
- A new comparison starts without the previous search, and the search box opens with its current text.

### Fixed
- "Get Selected Lines from Branch" wrote garbled text to files that are not UTF-8. Branch files are now read with the same encoding settings as local files. If the text still cannot be read, nothing is written.
- Comparing a folder of a second repository in the same window compared, and changed, the first one.
- Deleting or moving a branch after comparing no longer shows its files as empty.
- Branches of remotes that are not called "origin" are no longer labelled "Local".
- The button on a folder is now called "Get Entire Folder".

## [0.2.1] - 2026-12-27
### Changed
- "Get Selected Lines" is now called "Get Selected Lines from Branch". It also works on the local side of the diff, so it can be used when VS Code shows the diff in one column.
- Files that are already the same as on the branch are no longer listed.

### Fixed
- "Get Selected Lines" was missing from the right-click menu and the Command Palette for files that exist on both branches.

## [0.2.0] - 2026-12-25
### Added
- Start screen with a "Compare with Branch" button, and a clear message for every empty state.
- The compared branches and the number of changed files are shown above the tree.
- Plain error messages when Git is missing, the folder is not a repository, or there is nothing to compare.

### Fixed
- "Get Selected Lines" now writes to the matching lines when line numbers differ between the branch and the local file.
- "Get Entire Folder" only applies the listed changes. It no longer deletes or reverts other files in the folder.
- Overwriting uncommitted changes or deleting a file now needs confirmation.
- Renamed files are listed as a delete and an add, so the new file is no longer lost.
- Branch and file names can no longer run shell commands.
- Opening a subfolder of a repository works.
- File names with accents, spaces, `#` and other special characters work.
- The diff no longer shows false changes on the first and last lines.
- The published package contains only the files needed at runtime.

## [0.1.0] - 2026-08-16
### Added
- Initial alpha release!
- Nested tree view for branch comparisons.
- Support for "Get Entire File" and "Get Entire Folder".
- Support for "Get Selected Lines" to extract partial code hunks from a diff.
- Real-time native tree filtering and strict expansion state tracking.
- Custom BranchLift icon.
