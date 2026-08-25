using System;
using System.Collections.Generic;

namespace BranchLift.VisualStudio.Diff
{
    /// <summary>
    /// Maps line positions between two versions of a file using an LCS alignment.
    ///
    /// "Get Selected Lines" selects a range in the branch-side buffer, but that range's line
    /// numbers are only meaningful in the branch version. Applying them directly to the working
    /// tree file writes to the wrong place as soon as the two files differ in length above the
    /// selection. This maps a branch-side range onto the working tree range it corresponds to,
    /// so the replacement lands where the diff says it belongs.
    /// </summary>
    internal static class LineMapper
    {
        /// <summary>
        /// Given a line range in <paramref name="source"/>, returns the [start, end) range in
        /// <paramref name="target"/> that the range corresponds to. The returned range is the
        /// span of target lines that should be replaced by the selected source lines.
        /// </summary>
        public static (int Start, int Length) MapRange(
            IList<string> source,
            IList<string> target,
            int sourceStart,
            int sourceEndInclusive)
        {
            if (source == null) throw new ArgumentNullException(nameof(source));
            if (target == null) throw new ArgumentNullException(nameof(target));

            sourceStart = Clamp(sourceStart, 0, Math.Max(source.Count - 1, 0));
            sourceEndInclusive = Clamp(sourceEndInclusive, sourceStart, Math.Max(source.Count - 1, 0));

            // Pair up identical lines between the two files.
            var alignment = BuildAlignment(source, target);

            // Walk up from the selection start to find the nearest anchor at or before it.
            // Its partner in the target file marks where the replacement begins.
            var targetStart = -1;
            for (var i = sourceStart; i >= 0; i--)
            {
                if (alignment.TryGetValue(i, out var mapped))
                {
                    // An anchor before the selection maps to the line just after its partner.
                    targetStart = i == sourceStart ? mapped : mapped + 1;
                    break;
                }
            }

            if (targetStart < 0)
            {
                // Nothing above the selection is common to both files - anchor at the top.
                targetStart = 0;
            }

            // Walk down from the selection end to find the nearest anchor at or after it.
            // Its partner bounds the region being replaced.
            var targetEndExclusive = -1;
            for (var i = sourceEndInclusive + 1; i < source.Count; i++)
            {
                if (alignment.TryGetValue(i, out var mapped))
                {
                    targetEndExclusive = mapped;
                    break;
                }
            }

            if (targetEndExclusive < 0)
            {
                // Nothing below the selection is common - replace through the end of the file.
                targetEndExclusive = target.Count;
            }

            targetStart = Clamp(targetStart, 0, target.Count);
            targetEndExclusive = Clamp(targetEndExclusive, targetStart, target.Count);

            return (targetStart, targetEndExclusive - targetStart);
        }

        /// <summary>
        /// Maps source line index -> target line index for lines common to both files,
        /// via a standard LCS backtrack.
        /// </summary>
        private static Dictionary<int, int> BuildAlignment(IList<string> source, IList<string> target)
        {
            var n = source.Count;
            var m = target.Count;
            var map = new Dictionary<int, int>();

            if (n == 0 || m == 0)
            {
                return map;
            }

            // LCS length table. Cost is O(n*m); acceptable for single source files, and the
            // diff view has already loaded both sides into memory anyway.
            var lengths = new int[n + 1, m + 1];
            for (var i = n - 1; i >= 0; i--)
            {
                for (var j = m - 1; j >= 0; j--)
                {
                    lengths[i, j] = source[i] == target[j]
                        ? lengths[i + 1, j + 1] + 1
                        : Math.Max(lengths[i + 1, j], lengths[i, j + 1]);
                }
            }

            var x = 0;
            var y = 0;
            while (x < n && y < m)
            {
                if (source[x] == target[y])
                {
                    map[x] = y;
                    x++;
                    y++;
                }
                else if (lengths[x + 1, y] >= lengths[x, y + 1])
                {
                    x++;
                }
                else
                {
                    y++;
                }
            }

            return map;
        }

        private static int Clamp(int value, int min, int max)
        {
            if (max < min) return min;
            return value < min ? min : value > max ? max : value;
        }
    }
}
