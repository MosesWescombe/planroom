import type { GroupProgress } from '../../shared/derive';

/** A run of the rail's groups under one heading, or under none. */
export interface RailSection {
    /** The heading the groups share; none for a run of groups that are each a heading of their own. */
    heading?: string;
    groups: GroupProgress[];
}

/** Whether `group` has no subgroup, so its heading only repeats its name. */
export function isSolo(group: GroupProgress): boolean {
    return !group.path.includes('/');
}

/**
 * The rail's groups by heading, in order. A group with no subgroup would sit under a heading that repeats its name, so
 * back-to-back ones share one section with no heading instead.
 */
export function railSections(groups: readonly GroupProgress[]): RailSection[] {
    const sections: RailSection[] = [];
    for (const group of groups) {
        const last = sections.at(-1);
        if (isSolo(group)) {
            if (last && last.heading === undefined) last.groups.push(group);
            else sections.push({ groups: [group] });
            continue;
        }
        const same = sections.find((section) => section.heading === group.heading);
        if (same) same.groups.push(group);
        else sections.push({ heading: group.heading, groups: [group] });
    }
    return sections;
}
