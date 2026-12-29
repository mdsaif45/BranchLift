# Change Log

All notable changes to the "branchlift" extension will be documented in this file.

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
