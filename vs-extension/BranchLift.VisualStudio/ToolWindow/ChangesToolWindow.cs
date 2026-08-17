using System;
using System.Runtime.InteropServices;
using Microsoft.VisualStudio.Shell;

namespace BranchLift.VisualStudio.ToolWindow
{
    [Guid("d3f4c8a1-5b2e-4a9c-8f1d-2e3a4b5c6d7e")]
    public class ChangesToolWindow : ToolWindowPane
    {
        public ChangesToolWindow() : base(null)
        {
            Caption = "BranchLift";
        }

        public void Initialize(string workspaceRoot)
        {
            Content = new ChangesToolWindowControl(workspaceRoot);
        }

        public ChangesToolWindowControl Control => Content as ChangesToolWindowControl;
    }
}
