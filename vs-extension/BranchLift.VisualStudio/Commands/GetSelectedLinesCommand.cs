using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using BranchLift.VisualStudio.Diff;
using Microsoft.VisualStudio.Editor;
using Microsoft.VisualStudio.Shell;
using Microsoft.VisualStudio.Shell.Interop;
using Microsoft.VisualStudio.Text.Editor;
using Microsoft.VisualStudio.TextManager.Interop;

namespace BranchLift.VisualStudio.Commands
{
    /// <summary>
    /// Transfers the current text selection from BranchLift's diff view (branch side, read-only)
    /// into the same line range of the working tree file on disk. Equivalent to
    /// branchlift.getSelectedLines in the VS Code extension.
    /// </summary>
    internal static class GetSelectedLinesCommand
    {
        public static async System.Threading.Tasks.Task ExecuteAsync(IServiceProvider serviceProvider, string workspaceRoot)
        {
            await ThreadHelper.JoinableTaskFactory.SwitchToMainThreadAsync();

            var textManager = (IVsTextManager)serviceProvider.GetService(typeof(SVsTextManager));
            if (textManager == null)
            {
                return;
            }

            textManager.GetActiveView(1, null, out var activeView);
            if (activeView == null)
            {
                ShowMessage(serviceProvider, "You must be in a BranchLift diff view to get selected lines.");
                return;
            }

            activeView.GetBuffer(out var vsTextLines);
            var persistFileFormat = vsTextLines as IPersistFileFormat;
            string activeFilePath = null;
            if (persistFileFormat != null)
            {
                persistFileFormat.GetCurFile(out activeFilePath, out _);
            }

            if (activeFilePath == null || !DiffViewerService.BranchSideFiles.TryGetValue(activeFilePath, out var sourceFilePath))
            {
                ShowMessage(serviceProvider, "You must be in a BranchLift diff view to get selected lines.");
                return;
            }

            var componentModel = (Microsoft.VisualStudio.ComponentModelHost.IComponentModel)
                serviceProvider.GetService(typeof(Microsoft.VisualStudio.ComponentModelHost.SComponentModel));
            var editorAdapters = componentModel.GetService<IVsEditorAdaptersFactoryService>();
            var wpfView = editorAdapters.GetWpfTextView(activeView);
            if (wpfView == null)
            {
                return;
            }

            var selection = wpfView.Selection;
            if (selection.IsEmpty)
            {
                ShowMessage(serviceProvider, "No lines selected to transfer.", isError: false);
                return;
            }

            var selectedText = wpfView.TextBuffer.CurrentSnapshot.GetText(selection.SelectedSpans[0]);
            var localPath = Path.Combine(workspaceRoot, sourceFilePath.Replace('/', Path.DirectorySeparatorChar));

            if (!File.Exists(localPath))
            {
                ShowMessage(serviceProvider, $"Local file {sourceFilePath} does not exist.");
                return;
            }

            var startLine = selection.Start.Position.GetContainingLine().LineNumber;
            var endLine = selection.End.Position.GetContainingLine().LineNumber;

            var branchLines = SplitLines(wpfView.TextBuffer.CurrentSnapshot.GetText());
            var lines = File.ReadAllLines(localPath).ToList();
            var replacement = SplitLines(selectedText);

            // The selection's line numbers are only meaningful in the branch-side buffer.
            // Translate them into the working tree's coordinate space via a diff alignment so
            // the replacement lands where it belongs even when the files differ in length above
            // the selection.
            var (targetStart, targetLength) = LineMapper.MapRange(branchLines, lines, startLine, endLine);

            lines.RemoveRange(targetStart, targetLength);
            lines.InsertRange(targetStart, replacement);

            File.WriteAllLines(localPath, lines);

            var dte = (EnvDTE.DTE)serviceProvider.GetService(typeof(EnvDTE.DTE));
            dte?.ItemOperations.OpenFile(localPath);

            ShowMessage(serviceProvider, $"Transferred lines to {sourceFilePath}. Please review the changes.", isError: false);
        }

        /// <summary>
        /// Splits text into lines without the trailing empty entry a final newline produces.
        /// </summary>
        private static List<string> SplitLines(string text)
        {
            var normalized = (text ?? string.Empty).Replace("\r\n", "\n").Replace('\r', '\n');
            var lines = normalized.Split('\n').ToList();

            if (lines.Count > 0 && lines[lines.Count - 1].Length == 0)
            {
                lines.RemoveAt(lines.Count - 1);
            }

            return lines;
        }

        private static void ShowMessage(IServiceProvider serviceProvider, string message, bool isError = true)
        {
            VsShellUtilities.ShowMessageBox(
                serviceProvider,
                message,
                "BranchLift",
                isError ? OLEMSGICON.OLEMSGICON_WARNING : OLEMSGICON.OLEMSGICON_INFO,
                OLEMSGBUTTON.OLEMSGBUTTON_OK,
                OLEMSGDEFBUTTON.OLEMSGDEFBUTTON_FIRST);
        }
    }
}
