using System;
using System.ComponentModel.Design;
using System.IO;
using EnvDTE;
using EnvDTE80;
using Microsoft.VisualStudio.Shell;
using Microsoft.VisualStudio.Threading;
using Task = System.Threading.Tasks.Task;

namespace BranchLift.VisualStudio.Commands
{
    /// <summary>
    /// Solution Explorer "Compare with Branch..." on a folder. Equivalent to
    /// branchlift.compareFolder in the VS Code extension.
    /// </summary>
    internal sealed class CompareFolderCommand
    {
        public const int CommandId = PackageIds.CompareFolderCommandId;
        public static readonly Guid CommandSet = new Guid(PackageIds.CommandSetGuidString);

        private readonly AsyncPackage _package;

        private CompareFolderCommand(AsyncPackage package, OleMenuCommandService commandService)
        {
            _package = package;
            var menuCommandId = new CommandID(CommandSet, CommandId);
            var menuItem = new OleMenuCommand(Execute, menuCommandId);
            menuItem.BeforeQueryStatus += OnBeforeQueryStatus;
            commandService.AddCommand(menuItem);
        }

        public static async Task InitializeAsync(AsyncPackage package)
        {
            var commandService = await package.GetServiceAsync(typeof(IMenuCommandService)) as OleMenuCommandService;
            await package.JoinableTaskFactory.SwitchToMainThreadAsync();
            new CompareFolderCommand(package, commandService);
        }

        private void OnBeforeQueryStatus(object sender, EventArgs e)
        {
            var command = (OleMenuCommand)sender;
            command.Visible = TryGetSelectedFolderPath(out _);
        }

        private void Execute(object sender, EventArgs e)
        {
            ThreadHelper.JoinableTaskFactory.RunAsync(async () =>
            {
                if (!TryGetSelectedFolderPath(out var folderPath))
                {
                    return;
                }

                await BranchLiftPackage.Instance.ShowChangesToolWindowAsync();
                var control = BranchLiftPackage.Instance.ToolWindowControl;
                if (control == null)
                {
                    return;
                }

                var workspaceRoot = BranchLiftPackage.Instance.WorkspaceRoot;
                var relative = MakeRelativePath(workspaceRoot, folderPath);
                await control.CompareWithFilterAsync(relative);
            });
        }

        private bool TryGetSelectedFolderPath(out string folderPath)
        {
            folderPath = null;
            ThreadHelper.ThrowIfNotOnUIThread();

            if (!(Package.GetGlobalService(typeof(DTE)) is DTE2 dte))
            {
                return false;
            }

            var selectedItems = dte.ToolWindows.SolutionExplorer.SelectedItems as Array;
            if (selectedItems == null || selectedItems.Length != 1)
            {
                return false;
            }

            if (!(selectedItems.GetValue(0) is UIHierarchyItem item) || !(item.Object is ProjectItem projectItem))
            {
                return false;
            }

            var path = projectItem.Properties?.Item("FullPath")?.Value as string;
            if (path == null || !Directory.Exists(path))
            {
                return false;
            }

            folderPath = path;
            return true;
        }

        private static string MakeRelativePath(string root, string fullPath)
        {
            var rootUri = new Uri(root.TrimEnd('\\') + Path.DirectorySeparatorChar);
            var fullUri = new Uri(fullPath);
            return Uri.UnescapeDataString(rootUri.MakeRelativeUri(fullUri).ToString());
        }
    }
}
