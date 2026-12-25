import { Hunk } from './GitClient';

/** Replace local lines [start, end) with lines. 0-based; start === end is an insertion. */
export interface LineEdit {
    start: number;
    end: number;
    lines: string[];
}

/**
 * Works out how to bring the selected branch lines into the local file.
 *
 * Branch line numbers mean nothing in the local file once the two differ in length, so each
 * selected line is placed through the diff. Selected lines that are already the same change nothing.
 * Lines that exist only locally are never removed, unless the whole changed block that replaces
 * them is selected.
 */
export function planLineTransfer(
    hunks: Hunk[],
    branchLines: string[],
    isSelected: (branchLine: number) => boolean
): LineEdit[] {
    const edits: LineEdit[] = [];
    // Touching edits are merged, because editors reject edits that overlap at the end of the file.
    const add = (start: number, end: number, lines: string[]) => {
        const last = edits[edits.length - 1];
        if (last?.end === start) {
            last.end = end;
            last.lines.push(...lines);
        } else {
            edits.push({ start, end, lines });
        }
    };

    for (const { localStart, localCount, branchStart, branchCount } of hunks) {
        const block = Array.from({ length: branchCount }, (_, i) => i);
        const selected = block.filter(i => isSelected(branchStart + i));
        if (selected.length === 0) {
            continue;
        }

        const localEnd = localStart + localCount;
        if (selected.length === branchCount) {
            add(localStart, localEnd, block.map(i => branchLines[branchStart + i]));
            continue;
        }

        // Part of a block: pair lines by position, and add the ones without a partner after it.
        for (const i of selected.filter(i => i < localCount)) {
            add(localStart + i, localStart + i + 1, [branchLines[branchStart + i]]);
        }
        const extra = selected.filter(i => i >= localCount);
        if (extra.length > 0) {
            add(localEnd, localEnd, extra.map(i => branchLines[branchStart + i]));
        }
    }
    return edits;
}
