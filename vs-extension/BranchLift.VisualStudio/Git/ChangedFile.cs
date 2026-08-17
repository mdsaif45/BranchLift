namespace BranchLift.VisualStudio.Git
{
    public class ChangedFile
    {
        public string Status { get; }
        public string File { get; }

        public ChangedFile(string status, string file)
        {
            Status = status;
            File = file;
        }
    }
}
