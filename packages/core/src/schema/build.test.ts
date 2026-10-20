import { describe, expect, it } from 'vitest';
import { BuildSchema, createEmptyBuild } from './build';

describe('BuildSchema', () => {
  it('validates a freshly created starter build', () => {
    const build = createEmptyBuild({ name: 'Stormweaver Arc', classId: 3, ascendancyId: 'Stormweaver' });
    const parsed = BuildSchema.parse(build);
    expect(parsed.name).toBe('Stormweaver Arc');
    expect(parsed.specs[0]?.classId).toBe(3);
    expect(parsed.specs[0]?.ascendancyId).toBe('Stormweaver');
    expect(parsed.specs[0]?.treeVersion).toBe('0_5');
  });
});
