using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using BranchLift.VisualStudio.Commands;
using BranchLift.VisualStudio.ToolWindow;
using EnvDTE;
using EnvDTE80;
using Microsoft.VisualStudio;
using Microsoft.VisualStudio.Shell;
using Microsoft.VisualStudio.Shell.Interop;
using Task = System.Threading.Tasks.Task;

namespace BranchLift.VisualStudio
{
    [PackageRegistration(UseManagedResourcesOnly = true, AllowsBackgroundLoading = true)]
    [Guid(PackageGuidString)]
    [InstalledProductRegistration("BranchLift", "Selective branch change transfer - Get from Branch like JetBrains", "0.1.0")]
    [ProvideMenuResource("Menus.ctmenu", 1)]
    [ProvideToolWindow(typeof(ChangesToolWindow), Style = VsDockStyle.Tabbed, Window = "3ae79031-e1bc-11d0-8f78-00a0c9110057")]
    [ProvideAutoLoad(Microsoft.VisualStudio.Shell.Interop.UIContextGuids80.SolutionExists, PackageAutoLoadFlags.BackgroundLoad)]
    public sealed class BranchLiftPackage : AsyncPackage
    {
        public const string PackageGuidString = "f3a2c9d1-8b7e-4e2a-9c5a-6d7e8f9a0b1c";

        public static BranchLiftPackage Instance { get; private set; }

        public string WorkspaceRoot { get; private set; }

        public ChangesToolWindowControl ToolWindowControl =>
            (FindToolWindow(typeof(ChangesToolWindow), 0, false) as ChangesToolWindow)?.Control;

        protected override async Task InitializeAsync(CancellationToken cancellationToken, IProgress<ServiceProgressData> progress)
        {
            await JoinableTaskFactory.SwitchToMainThreadAsync(cancellationToken);
            Instance = this;

            WorkspaceRoot = ResolveWorkspaceRoot();

            await CompareFolderCommand.InitializeAsync(this);
            await GetSelectedLinesMenuCommand.InitializeAsync(this);
            await ShowChangesWindowCommand.InitializeAsync(this);
        }

        private string ResolveWorkspaceRoot()
        {
            ThreadHelper.ThrowIfNotOnUIThread();

            if (GetService(typeof(DTE)) is DTE2 dte && !string.IsNullOrEmpty(dte.Solution?.FullName))
            {
                return Path.GetDirectoryName(dte.Solution.FullName);
            }

            return null;
        }

        public async Task ShowChangesToolWindowAsync()
        {
            await JoinableTaskFactory.SwitchToMainThreadAsync();

            var window = FindToolWindow(typeof(ChangesToolWindow), 0, true) as ChangesToolWindow;
            if (window?.Frame == null)
            {
                throw new NotSupportedException("Cannot create BranchLift tool window.");
            }

            if (window.Control == null)
            {
                window.Initialize(WorkspaceRoot ?? ResolveWorkspaceRoot());
            }

            var windowFrame = (IVsWindowFrame)window.Frame;
            ErrorHandler.ThrowOnFailure(windowFrame.Show());
        }
    }
}
