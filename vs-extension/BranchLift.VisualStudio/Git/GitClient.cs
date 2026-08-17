using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

namespace BranchLift.VisualStudio.Git
{
    public class GitClient
    {
        private readonly string _workspaceRoot;

        public GitClient(string workspaceRoot)
        {
            _workspaceRoot = workspaceRoot;
        }

        private Task<string> ExecuteAsync(string arguments)
        {
            return Task.Run(() =>
            {
                var psi = new ProcessStartInfo
                {
                    FileName = "git",
                    Arguments = arguments,
                    WorkingDirectory = _workspaceRoot,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    StandardOutputEncoding = Encoding.UTF8,
                    StandardErrorEncoding = Encoding.UTF8
                };

                using (var process = new Process { StartInfo = psi })
                {
                    var stdout = new StringBuilder();
                    var stderr = new StringBuilder();

                    process.OutputDataReceived += (s, e) => { if (e.Data != null) stdout.AppendLine(e.Data); };
                    process.ErrorDataReceived += (s, e) => { if (e.Data != null) stderr.AppendLine(e.Data); };

                    process.Start();
                    process.BeginOutputReadLine();
                    process.BeginErrorReadLine();

                    // WaitForExit() with no timeout blocks until the process exits AND all
                    // redirected stream events have been delivered, avoiding the Exited-event
                    // race where output can still be pending when Exited fires.
                    process.WaitForExit();

                    if (process.ExitCode != 0)
                    {
                        throw new InvalidOperationException($"git {arguments} failed: {stderr.ToString().Trim()}");
                    }

                    return stdout.ToString().Trim();
                }
            });
        }

        public async Task FetchAsync()
        {
            try
            {
                await ExecuteAsync("fetch --all --prune");
            }
            catch
            {
                // Background fetch failures are non-fatal.
            }
        }

        public async Task<IReadOnlyList<string>> GetBranchesAsync()
        {
            var output = await ExecuteAsync("branch --all --format=\"%(refname:short)\"");
            return output
                .Split(new[] { '\n' }, StringSplitOptions.RemoveEmptyEntries)
                .Select(b => b.Trim())
                .Where(b => b.Length > 0 && !b.Contains("->"))
                .ToList();
        }

        public Task<string> GetCurrentBranchAsync()
        {
            return ExecuteAsync("rev-parse --abbrev-ref HEAD");
        }

        public async Task<IReadOnlyList<ChangedFile>> GetChangedFilesAsync(string baseBranch, string compareBranch, string filterPath = null)
        {
            var arguments = $"diff --name-status {baseBranch}...{compareBranch}";
            if (!string.IsNullOrEmpty(filterPath))
            {
                arguments += $" -- \"{filterPath}\"";
            }

            var output = await ExecuteAsync(arguments);
            if (string.IsNullOrEmpty(output))
            {
                return new List<ChangedFile>();
            }

            return output
                .Split('\n')
                .Select(line =>
                {
                    var parts = line.Split('\t');
                    return new ChangedFile(parts[0], parts.Length > 1 ? parts[1] : string.Empty);
                })
                .ToList();
        }

        public Task<string> GetFileContentFromBranchAsync(string branch, string filePath)
        {
            return ExecuteAsync($"show \"{branch}:{filePath}\"");
        }

        public Task RestoreFileFromBranchAsync(string branch, string filePath)
        {
            return ExecuteAsync($"restore --source=\"{branch}\" -- \"{filePath}\"");
        }
    }
}
