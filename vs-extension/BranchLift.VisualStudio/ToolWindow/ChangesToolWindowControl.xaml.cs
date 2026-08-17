using System;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using BranchLift.VisualStudio.Commands;
using BranchLift.VisualStudio.Diff;
using BranchLift.VisualStudio.Git;
using Microsoft.VisualStudio.Shell;
using Task = System.Threading.Tasks.Task;

namespace BranchLift.VisualStudio.ToolWindow
{
    public partial class ChangesToolWindowControl : UserControl
    {
        private readonly GitClient _gitClient;
        private readonly ChangeTreeViewModel _viewModel = new ChangeTreeViewModel();
        private readonly DiffViewerService _diffViewer;
        private readonly string _workspaceRoot;

        public ChangesToolWindowControl(string workspaceRoot)
        {
            InitializeComponent();

            _workspaceRoot = workspaceRoot;
            _gitClient = new GitClient(workspaceRoot);
            _diffViewer = new DiffViewerService(_gitClient, workspaceRoot);

            ChangesTree.ItemsSource = _viewModel.RootNodes;
        }

        public async Task CompareWithFilterAsync(string filterPath)
        {
            var branch = await BranchPickerWindow.ShowAsync(_gitClient);
            if (branch == null)
            {
                return;
            }

            await RunCompareAsync(branch, filterPath);
        }

        private async void OnCompareClicked(object sender, RoutedEventArgs e)
        {
            var branch = await BranchPickerWindow.ShowAsync(_gitClient);
            if (branch == null)
            {
                return;
            }

            await RunCompareAsync(branch, null);
        }

        private async System.Threading.Tasks.Task RunCompareAsync(string branch, string filterPath)
        {
            await JoinableTaskFactory.SwitchToMainThreadAsync();

            StatusLabel.Text = $"Comparing with {branch}...";
            try
            {
                var currentBranch = await _gitClient.GetCurrentBranchAsync();
                var changes = await _gitClient.GetChangedFilesAsync(currentBranch, branch, filterPath);
                _viewModel.Refresh(branch, changes);
                StatusLabel.Text = $"{changes.Count} changed file(s) vs {branch}";
            }
            catch (Exception ex)
            {
                StatusLabel.Text = string.Empty;
                VsShellUtilities.ShowMessageBox(
                    ServiceProvider.GlobalProvider, $"Compare failed: {ex.Message}", "BranchLift",
                    Microsoft.VisualStudio.Shell.Interop.OLEMSGICON.OLEMSGICON_CRITICAL,
                    Microsoft.VisualStudio.Shell.Interop.OLEMSGBUTTON.OLEMSGBUTTON_OK,
                    Microsoft.VisualStudio.Shell.Interop.OLEMSGDEFBUTTON.OLEMSGDEFBUTTON_FIRST);
            }
        }

        private static Microsoft.VisualStudio.Threading.JoinableTaskFactory JoinableTaskFactory =>
            ThreadHelper.JoinableTaskFactory;

        private void OnSearchClicked(object sender, RoutedEventArgs e)
        {
            SearchBox.Visibility = SearchBox.Visibility == Visibility.Visible ? Visibility.Collapsed : Visibility.Visible;
            if (SearchBox.Visibility == Visibility.Visible)
            {
                SearchBox.Focus();
            }
        }

        private void OnClearSearchClicked(object sender, RoutedEventArgs e)
        {
            SearchBox.Text = string.Empty;
            SearchBox.Visibility = Visibility.Collapsed;
            _viewModel.SetSearchQuery(string.Empty);
        }

        private void OnSearchTextChanged(object sender, TextChangedEventArgs e)
        {
            _viewModel.SetSearchQuery(SearchBox.Text);
        }

        private void OnExpandAllClicked(object sender, RoutedEventArgs e)
        {
            _viewModel.SetGlobalExpand(true);
        }

        private void OnCollapseAllClicked(object sender, RoutedEventArgs e)
        {
            _viewModel.SetGlobalExpand(false);
        }

        private async void OnItemDoubleClick(object sender, MouseButtonEventArgs e)
        {
            if (!(ChangesTree.SelectedItem is ChangeNode node) || node.IsDirectory)
            {
                return;
            }

            await _diffViewer.OpenDiffAsync(node.FullPath, node.Status, node.CompareBranch);
        }

        private async void OnGetFileClicked(object sender, RoutedEventArgs e)
        {
            if (!(ChangesTree.SelectedItem is ChangeNode node) || node.IsDirectory)
            {
                return;
            }

            await JoinableTaskFactory.SwitchToMainThreadAsync();

            try
            {
                await _gitClient.RestoreFileFromBranchAsync(node.CompareBranch, node.FullPath);
                _viewModel.RemoveChange(node.FullPath);
                StatusLabel.Text = $"Restored {node.FullPath} from {node.CompareBranch}";
            }
            catch (Exception ex)
            {
                VsShellUtilities.ShowMessageBox(
                    ServiceProvider.GlobalProvider, $"Failed to restore file: {ex.Message}", "BranchLift",
                    Microsoft.VisualStudio.Shell.Interop.OLEMSGICON.OLEMSGICON_CRITICAL,
                    Microsoft.VisualStudio.Shell.Interop.OLEMSGBUTTON.OLEMSGBUTTON_OK,
                    Microsoft.VisualStudio.Shell.Interop.OLEMSGDEFBUTTON.OLEMSGDEFBUTTON_FIRST);
            }
        }
    }
}
