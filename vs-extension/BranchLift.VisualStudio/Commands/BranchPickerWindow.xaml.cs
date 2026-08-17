using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Input;
using BranchLift.VisualStudio.Git;
using Microsoft.VisualStudio.Shell;

namespace BranchLift.VisualStudio.Commands
{
    public class BranchPickItem
    {
        public string Name { get; set; }
        public string Description { get; set; }
        public string Label => $"{Name}   ({Description})";
    }

    public partial class BranchPickerWindow : Window
    {
        private List<BranchPickItem> _allItems = new List<BranchPickItem>();
        private string _result;

        public BranchPickerWindow()
        {
            InitializeComponent();
        }

        public static async Task<string> ShowAsync(GitClient gitClient)
        {
            await ThreadHelper.JoinableTaskFactory.SwitchToMainThreadAsync();

            // Fetch in the background so local tracking branches are up to date,
            // mirroring the VS Code extension's withProgress fetch-before-pick.
            var fetchTask = gitClient.FetchAsync();

            var currentBranch = await gitClient.GetCurrentBranchAsync();
            var branches = await gitClient.GetBranchesAsync();

            var window = new BranchPickerWindow
            {
                Owner = Application.Current?.MainWindow
            };

            window._allItems = branches
                .Where(b => b != currentBranch)
                .Select(b => new BranchPickItem
                {
                    Name = b,
                    Description = b.StartsWith("origin/") ? "Remote" : "Local"
                })
                .ToList();

            window.Title = $"Compare {currentBranch} with...";
            window.BranchList.ItemsSource = window._allItems;

            _ = fetchTask; // best-effort background refresh; picker does not block on it

            window.ShowDialog();
            return window._result;
        }

        private void OnFilterChanged(object sender, System.Windows.Controls.TextChangedEventArgs e)
        {
            var query = FilterBox.Text?.ToLowerInvariant() ?? string.Empty;
            BranchList.ItemsSource = _allItems.Where(i =>
                i.Name.ToLowerInvariant().Contains(query) ||
                i.Description.ToLowerInvariant().Contains(query));
        }

        private void OnFilterKeyDown(object sender, KeyEventArgs e)
        {
            if (e.Key == Key.Down && BranchList.Items.Count > 0)
            {
                BranchList.SelectedIndex = 0;
                BranchList.Focus();
                e.Handled = true;
            }
            else if (e.Key == Key.Enter && BranchList.Items.Count > 0)
            {
                BranchList.SelectedIndex = 0;
                Accept();
            }
            else if (e.Key == Key.Escape)
            {
                Close();
            }
        }

        private void OnListKeyDown(object sender, KeyEventArgs e)
        {
            if (e.Key == Key.Enter)
            {
                Accept();
            }
            else if (e.Key == Key.Escape)
            {
                Close();
            }
        }

        private void OnBranchDoubleClick(object sender, MouseButtonEventArgs e)
        {
            Accept();
        }

        private void Accept()
        {
            if (BranchList.SelectedItem is BranchPickItem item)
            {
                _result = item.Name;
                Close();
            }
        }
    }
}
