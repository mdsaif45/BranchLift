using System;
using System.ComponentModel.Design;
using Microsoft.VisualStudio.Shell;
using Microsoft.VisualStudio.Threading;
using Task = System.Threading.Tasks.Task;

namespace BranchLift.VisualStudio.Commands
{
    /// <summary>
    /// View > Other Windows > BranchLift. Opens the Changes tool window, ready to compare.
    /// </summary>
    internal sealed class ShowChangesWindowCommand
    {
        public const int CommandId = PackageIds.ShowChangesWindowCommandId;
        public static readonly Guid CommandSet = new Guid(PackageIds.CommandSetGuidString);

        private readonly AsyncPackage _package;

        private ShowChangesWindowCommand(AsyncPackage package, OleMenuCommandService commandService)
        {
            _package = package;
            var menuCommandId = new CommandID(CommandSet, CommandId);
            var menuItem = new MenuCommand(Execute, menuCommandId);
            commandService.AddCommand(menuItem);
        }

        public static async Task InitializeAsync(AsyncPackage package)
        {
            var commandService = await package.GetServiceAsync(typeof(IMenuCommandService)) as OleMenuCommandService;
            await package.JoinableTaskFactory.SwitchToMainThreadAsync();
            new ShowChangesWindowCommand(package, commandService);
        }

        private void Execute(object sender, EventArgs e)
        {
            ThreadHelper.JoinableTaskFactory.RunAsync(async () =>
            {
                await BranchLiftPackage.Instance.ShowChangesToolWindowAsync();
            });
        }
    }
}
