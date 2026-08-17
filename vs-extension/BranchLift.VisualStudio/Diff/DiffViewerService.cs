using System;
using System.Collections.Concurrent;
using System.IO;
using System.Threading.Tasks;
using BranchLift.VisualStudio.Git;
using Microsoft.VisualStudio.Shell;
using Microsoft.VisualStudio.Shell.Interop;
using Microsoft.VisualStudio.Text.Differencing;

namespace BranchLift.VisualStudio.Diff
{
    /// <summary>
    /// Opens BranchLift's diff via VS's native difference viewer instead of building a custom one.
    /// Left side = branch content (read-only, materialized to a temp file).
    /// Right side = working tree file (the real file on disk, editable).
    /// </summary>
    public class DiffViewerService
    {
        /// <summary>
        /// Maps a branch-side temp file's full path to the repo-relative source file path,
        /// so GetSelectedLinesCommand can identify which working-tree file a selection targets.
        /// </summary>
        public static readonly ConcurrentDictionary<string, string> BranchSideFiles =
            new ConcurrentDictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        private readonly GitClient _gitClient;
        private readonly string _workspaceRoot;
        private readonly string _tempRoot;

        public DiffViewerService(GitClient gitClient, string workspaceRoot)
        {
            _gitClient = gitClient;
            _workspaceRoot = workspaceRoot;
            _tempRoot = Path.Combine(Path.GetTempPath(), "BranchLift", Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(_tempRoot);
        }

        public async Task OpenDiffAsync(string filePath, string status, string compareBranch)
        {
            await ThreadHelper.JoinableTaskFactory.SwitchToMainThreadAsync();

            var localPath = Path.Combine(_workspaceRoot, filePath.Replace('/', Path.DirectorySeparatorChar));

            string branchContent;
            try
            {
                branchContent = await _gitClient.GetFileContentFromBranchAsync(compareBranch, filePath);
            }
            catch
            {
                // File does not exist on the compare branch (added locally only).
                branchContent = string.Empty;
            }

            var branchSidePath = Path.Combine(_tempRoot, Path.GetFileName(filePath));
            Directory.CreateDirectory(Path.GetDirectoryName(branchSidePath) ?? _tempRoot);
            File.WriteAllText(branchSidePath, branchContent);
            File.SetAttributes(branchSidePath, FileAttributes.ReadOnly);
            BranchSideFiles[branchSidePath] = filePath;

            if (!File.Exists(localPath))
            {
                // Added in the branch, not present locally yet: still show the branch content
                // against an empty right-hand side so the file can be reviewed before "Get Entire File".
                var emptyRight = Path.Combine(_tempRoot, "__missing__" + Path.GetFileName(filePath));
                File.WriteAllText(emptyRight, string.Empty);
                localPath = emptyRight;
            }

            var diffService = (IVsDifferenceService)ServiceProvider.GlobalProvider.GetService(typeof(SVsDifferenceService));
            if (diffService == null)
            {
                return;
            }

            var caption = $"{Path.GetFileName(filePath)} ({compareBranch} ↔ Working Tree)";

            diffService.OpenComparisonWindow2(
                branchSidePath,
                localPath,
                caption,
                caption,
                $"{compareBranch}:{filePath}",
                "Working Tree",
                string.Empty,
                string.Empty,
                (uint)__VSDIFFSERVICEOPTIONS.VSDIFFOPT_LeftFileIsTemporary);
        }
    }
}
