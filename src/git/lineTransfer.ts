import { Hunk } from './GitClient';

/** Replace local lines [start, end) with lines. 0-based; start === end is an insertion. */
export interface LineEdit {
    start: number;
    end: number;
    lines: string[];
}

/**
 * Finds the branch lines that a selection on the local side stands for.
 *
 * VS Code shows a diff in one column when space is tight, and branch lines cannot be selected
 * there. Lines that exist only on the branch have no local line, so they count as selected when
 * the selection crosses the place where they belong.
 */
export function branchLinesForLocal(
    hunks: Hunk[],
    localLineCount: number,
    isSelected: (localLine: number) => boolean,
    isCrossed: (localLine: number) => boolean
): Set<number> {
    const result = new Set<number>();
    for (const { localStart, localCount, branchStart, branchCount } of hunks) {
        const selected = Array.from({ length: localCount }, (_, i) => i).filter(i => isSelected(localStart + i));
        const gapSelected = localCount === 0 && (
            isCrossed(localStart)
            || (localStart === 0 && isSelected(0))
            || (localStart === localLineCount && isSelected(localLineCount - 1))
        );
        const whole = localCount === 0 ? gapSelected : selected.length === localCount;
        for (let i = 0; i < branchCount; i++) {
            if (whole || selected.includes(i)) {
                result.add(branchStart + i);
            }
        }
    }
    return result;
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
