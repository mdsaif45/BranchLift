using System.Collections.Generic;
using System.Collections.ObjectModel;
using System.ComponentModel;
using System.Linq;
using BranchLift.VisualStudio.Git;

namespace BranchLift.VisualStudio.ToolWindow
{
    public class ChangeTreeViewModel : INotifyPropertyChanged
    {
        private List<ChangedFile> _currentChanges = new List<ChangedFile>();
        private string _currentCompareBranch = string.Empty;
        private string _searchQuery = string.Empty;
        private bool _isGlobalExpanded = true;

        public ObservableCollection<ChangeNode> RootNodes { get; } = new ObservableCollection<ChangeNode>();

        public string CompareBranch => _currentCompareBranch;

        public void Refresh(string compareBranch, IReadOnlyList<ChangedFile> changes)
        {
            _currentCompareBranch = compareBranch;
            _currentChanges = changes.ToList();
            Rebuild();
        }

        public void SetSearchQuery(string query)
        {
            _searchQuery = (query ?? string.Empty).ToLowerInvariant();
            Rebuild();
        }

        public void SetGlobalExpand(bool expanded)
        {
            _isGlobalExpanded = expanded;
            Rebuild();
        }

        public void RemoveChange(string filePath)
        {
            _currentChanges = _currentChanges
                .Where(c => c.File != filePath && !c.File.StartsWith(filePath + "/"))
                .ToList();
            Rebuild();
        }

        private void Rebuild()
        {
            RootNodes.Clear();

            var filtered = string.IsNullOrEmpty(_searchQuery)
                ? _currentChanges
                : _currentChanges.Where(c => c.File.ToLowerInvariant().Contains(_searchQuery)).ToList();

            var lookup = new Dictionary<string, ChangeNode>();

            foreach (var change in filtered)
            {
                var parts = change.File.Split('/', '\\');
                ObservableCollection<ChangeNode> currentLevel = RootNodes;
                var currentPath = string.Empty;

                for (var i = 0; i < parts.Length; i++)
                {
                    var part = parts[i];
                    currentPath = currentPath.Length == 0 ? part : $"{currentPath}/{part}";
                    var isFile = i == parts.Length - 1;

                    if (!lookup.TryGetValue(currentPath, out var node))
                    {
                        node = new ChangeNode(
                            part,
                            !isFile,
                            currentPath,
                            isFile ? change.Status : null,
                            _currentCompareBranch)
                        {
                            IsExpanded = _isGlobalExpanded
                        };
                        lookup[currentPath] = node;
                        currentLevel.Add(node);
                    }

                    currentLevel = node.Children;
                }
            }

            SortChildren(RootNodes);
            PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(nameof(RootNodes)));
        }

        private static void SortChildren(ObservableCollection<ChangeNode> nodes)
        {
            var sorted = nodes
                .OrderByDescending(n => n.IsDirectory)
                .ThenBy(n => n.Name)
                .ToList();

            nodes.Clear();
            foreach (var node in sorted)
            {
                SortChildren(node.Children);
                nodes.Add(node);
            }
        }

        public event PropertyChangedEventHandler PropertyChanged;
    }
}
