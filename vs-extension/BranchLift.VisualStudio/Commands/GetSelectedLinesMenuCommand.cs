using System;
using System.ComponentModel.Design;
using Microsoft.VisualStudio.Shell;
using Microsoft.VisualStudio.Threading;

namespace BranchLift.VisualStudio.Commands
{
    /// <summary>
    /// Editor context menu item "Get Selected Lines", shown only inside a BranchLift diff view.
    /// </summary>
    internal sealed class GetSelectedLinesMenuCommand
    {
        public const int CommandId = PackageIds.GetSelectedLinesCommandId;
        public static readonly Guid CommandSet = new Guid(PackageIds.CommandSetGuidString);

        private readonly AsyncPackage _package;

        private GetSelectedLinesMenuCommand(AsyncPackage package, OleMenuCommandService commandService)
        {
            _package = package;
            var menuCommandId = new CommandID(CommandSet, CommandId);
            var menuItem = new MenuCommand(Execute, menuCommandId);
            commandService.AddCommand(menuItem);
        }

        public static async System.Threading.Tasks.Task InitializeAsync(AsyncPackage package)
        {
            var commandService = await package.GetServiceAsync(typeof(IMenuCommandService)) as OleMenuCommandService;
            await package.JoinableTaskFactory.SwitchToMainThreadAsync();
            new GetSelectedLinesMenuCommand(package, commandService);
        }

        private void Execute(object sender, EventArgs e)
        {
            ThreadHelper.JoinableTaskFactory.RunAsync(async () =>
            {
                await GetSelectedLinesCommand.ExecuteAsync(_package, BranchLiftPackage.Instance.WorkspaceRoot);
            });
        }
    }
}
