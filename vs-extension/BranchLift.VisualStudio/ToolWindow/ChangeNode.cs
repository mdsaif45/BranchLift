using System.Collections.ObjectModel;
using System.ComponentModel;

namespace BranchLift.VisualStudio.ToolWindow
{
    public class ChangeNode : INotifyPropertyChanged
    {
        private bool _isExpanded = true;

        public string Name { get; }
        public bool IsDirectory { get; }
        public string FullPath { get; }
        public string Status { get; }
        public string CompareBranch { get; }
        public ObservableCollection<ChangeNode> Children { get; } = new ObservableCollection<ChangeNode>();

        public bool IsExpanded
        {
            get => _isExpanded;
            set
            {
                _isExpanded = value;
                PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(nameof(IsExpanded)));
            }
        }

        public string Icon =>
            IsDirectory ? "Folder" :
            Status == "A" ? "Added" :
            Status == "D" ? "Deleted" :
            "Modified";

        public ChangeNode(string name, bool isDirectory, string fullPath, string status, string compareBranch)
        {
            Name = name;
            IsDirectory = isDirectory;
            FullPath = fullPath;
            Status = status;
            CompareBranch = compareBranch;
        }

        public event PropertyChangedEventHandler PropertyChanged;
    }
}
