import { describe, expect, it } from 'vitest';
import { zlibSync } from 'fflate';
import { BuildSchema, createEmptyBuild } from '@poe2/core';
import {
  DEFAULT_MAX_COMPRESSED_BYTES,
  DEFAULT_MAX_DECOMPRESSED_BYTES,
  Pob2CodecError,
  decodePob2Build,
  decodePob2CodeToXml,
  encodePob2Build,
  encodeXmlToPob2Code,
  parsePob2Xml,
  serializePob2Xml,
} from './index.js';

const FULL_POB2_SAMPLE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding2>
\t<Build level="92" targetVersion="0_5" pantheonMajorGod="None" bandit="None" className="Monk" ascendClassName="Invoker" characterLevelAutoMode="false" mainSocketGroup="2" viewMode="TREE" customBuildAttr="customVal">
\t\t<PlayerStat stat="Life" value="2450"/>
\t\t<MinionStat stat="AverageDamage" value="1234.5"/>
\t\t<FullDPSSkill skillPart="Ice Strike" value="550000"/>
\t</Build>
\t<Import lastAccountHash="abc123def" exportParty="false"/>
\t<Party destination="All" append="false"/>
\t<Tree activeSpec="2" customTreeAttr="preserved">
\t\t<Spec title="Leveling Spec" treeVersion="0_5" classId="4" classInternalId="4" ascendClassId="0" ascendancyInternalId="" secondaryAscendClassId="0" nodes="100,205,310" masteryEffects="{100,200},{300,400}">
\t\t\t<WeaponSet1 nodes="100,205"/>
\t\t\t<WeaponSet2 nodes="310"/>
\t\t\t<URL>https://pathofbuilding.community/poe2/tree/abc</URL>
\t\t\t<Sockets>
\t\t\t\t<Socket nodeId="26725" itemId="1"/>
\t\t\t\t<Socket nodeId="54127" itemId="0"/>
\t\t\t</Sockets>
\t\t\t<Overrides>
\t\t\t\t<AttributeOverride strNodes="100" dexNodes="205" intNodes=""/>
\t\t\t\t<Override nodeId="100" icon="custom.png">+10 to Strength</Override>
\t\t\t</Overrides>
\t\t\t<Notes>
\t\t\t\t<Note nodeId="205">Take before act 3 boss</Note>
\t\t\t</Notes>
\t\t</Spec>
\t\t<Spec title="Endgame Invoker &amp; Crit" treeVersion="0_5" classId="4" classInternalId="4" ascendClassId="1" ascendancyInternalId="Invoker" secondaryAscendClassId="2" nodes="100,205,310,412,518" masteryEffects="" extraSpecAttr="yes">
\t\t\t<WeaponSet1 nodes="412"/>
\t\t\t<WeaponSet2 nodes="518"/>
\t\t\t<Sockets>
\t\t\t\t<Socket nodeId="26725" itemId="2"/>
\t\t\t</Sockets>
\t\t\t<Overrides>
\t\t\t\t<AttributeOverride strNodes="100,412" dexNodes="205" intNodes="310,518"/>
\t\t\t</Overrides>
\t\t\t<CustomSpecChild foo="bar"/>
\t\t</Spec>
\t</Tree>
\t<Notes>My Invoker Monk notes:
- Prioritize Spirit &amp; Cold Resist
- Check &lt;boss&gt; swaps</Notes>
\t<Skills sortGemsByDPSField="CombinedDPS" activeSkillSet="1" defaultGemQuality="20" defaultGemLevel="normalMaximum" showSupportGemTypes="ALL">
\t\t<SkillSet id="1" title="Main Mapping &amp; Bossing" extraSkillSetAttr="s1">
\t\t\t<Skill mainActiveSkillCalcs="1" includeInFullDPS="true" label="Single Target" enabled="true" slot="Body Armour" mainActiveSkill="1" customGroupAttr="g1">
\t\t\t\t<Gem enableGlobal2="false" level="20" gemId="Metadata/Items/Gems/SkillGemIceStrike" variantId="IceStrike" skillId="IceStrikePlayer" quality="20" qualityId="Default" enableGlobal1="true" enabled="true" count="1" nameSpec="Ice Strike" skillMinion="SummonedPhantasm" extraGemAttr="gemVal">
\t\t\t\t\t<GemSubNode test="123"/>
\t\t\t\t</Gem>
\t\t\t\t<Gem enableGlobal2="false" level="1" gemId="Metadata/Items/Gems/SupportGemMartialTempo" variantId="MartialTempo" skillId="SupportMartialTempo" quality="0" qualityId="Default" enableGlobal1="true" enabled="true" count="1" nameSpec="Martial Tempo"/>
\t\t\t\t<SkillSubNode note="keep-me"/>
\t\t\t</Skill>
\t\t\t<SkillSetExtra flag="true"/>
\t\t</SkillSet>
\t\t<SkillSet id="2" title="Alternate Setup">
\t\t\t<Skill enabled="false" label="Tempest Bell" mainActiveSkill="1" mainActiveSkillCalcs="1" includeInFullDPS="false">
\t\t\t\t<Gem level="19" quality="15" gemId="Metadata/Items/Gems/SkillGemTempestBell" nameSpec="Tempest Bell" enabled="true"/>
\t\t\t</Skill>
\t\t</SkillSet>
\t</Skills>
\t<Calcs>
\t\t<Input name="skill_number" number="1"/>
\t\t<Section collapsed="false" id="SkillSelect"/>
\t</Calcs>
\t<Items activeItemSet="1" showStatDifferences="true" useSecondWeaponSet="false">
\t\t<Item id="1" variant="2" extraItemAttr="rareQuarterstaff">
\t\t\tRarity: RARE
Sorrow Roar
Gothic Quarterstaff
Quality: 20
Sockets: S S
LevelReq: 62
Implicits: 1
+15% to Block Chance
145% increased Physical Damage
Adds 22 to 38 Cold Damage
25% increased Attack Speed
+28% to Critical Hit Bonus
\t\t\t<ModRange range="0.75" id="1"/>
\t\t\t<ModRange range="0.5" id="2"/>
\t\t</Item>
\t\t<Item id="2">
\t\t\tRarity: UNIQUE
Against the Darkness
Time-Lost Diamond
Implicits: 0
Small Passive Skills in Radius also grant +4% to Cold Resistance
\t\t</Item>
\t\t<ItemSet useSecondWeaponSet="false" id="1" title="Default Gear" customSetAttr="keep">
\t\t\t<Slot itemPbURL="" name="Weapon 1" itemId="1"/>
\t\t\t<Slot itemPbURL="" name="Weapon 2" itemId="0"/>
\t\t\t<SocketIdURL nodeId="26725" name="Jewel 26725" itemPbURL=""/>
\t\t\t<Slot itemPbURL="" name="Flask 1" itemId="0" active="true"/>
\t\t</ItemSet>
\t</Items>
\t<Config activeConfigSet="1">
\t\t<ConfigSet id="1" title="Boss Config">
\t\t\t<Input name="enemyIsBoss" boolean="true"/>
\t\t\t<Input name="enemyLevel" number="82"/>
\t\t\t<Input name="customConfigString" string="Pinnacle"/>
\t\t\t<Placeholder name="enemySpeed" number="700"/>
\t\t</ConfigSet>
\t</Config>
</PathOfBuilding2>`;

describe('PoB 2 Share-Code & XML Codec (@poe2/pob2)', () => {
  describe('Base64url + zlib transport (encodeXmlToPob2Code / decodePob2CodeToXml)', () => {
    it('round-trips XML through zlib + URL-safe Base64', () => {
      const code = encodeXmlToPob2Code(FULL_POB2_SAMPLE_XML);
      // Should use URL-safe Base64 characters and not standard '+' or '/'
      expect(code).not.toMatch(/[+/]/);
      expect(code.length).toBeGreaterThan(20);

      const decoded = decodePob2CodeToXml(code);
      expect(decoded).toBe(FULL_POB2_SAMPLE_XML);
    });

    it('accepts standard Base64 (+ and /), unpadded Base64url, and surrounding whitespace/newlines', () => {
      const code = encodeXmlToPob2Code(FULL_POB2_SAMPLE_XML);
      const standardB64 = code.replace(/-/g, '+').replace(/_/g, '/');
      const unpadded = code.replace(/=+$/, '');
      const withWhitespace = `  \n\t ${unpadded.slice(0, 40)}\r\n  ${unpadded.slice(40)} \n `;

      expect(decodePob2CodeToXml(standardB64)).toBe(FULL_POB2_SAMPLE_XML);
      expect(decodePob2CodeToXml(unpadded)).toBe(FULL_POB2_SAMPLE_XML);
      expect(decodePob2CodeToXml(withWhitespace)).toBe(FULL_POB2_SAMPLE_XML);
    });

    it('rejects empty or whitespace-only share codes with EMPTY_INPUT', () => {
      expect(() => decodePob2CodeToXml('')).toThrowError(Pob2CodecError);
      try {
        decodePob2CodeToXml('   \n\t  ');
      } catch (err) {
        expect(err).toBeInstanceOf(Pob2CodecError);
        expect((err as Pob2CodecError).code).toBe('EMPTY_INPUT');
      }
    });

    it('rejects malformed Base64 strings with INVALID_BASE64', () => {
      for (const bad of ['not!valid@base64#', 'abc=def', 'a']) {
        expect(() => decodePob2CodeToXml(bad)).toThrowError(Pob2CodecError);
        try {
          decodePob2CodeToXml(bad);
        } catch (err) {
          expect((err as Pob2CodecError).code).toBe('INVALID_BASE64');
        }
      }
    });

    it('rejects corrupted zlib streams or bad Adler-32 checksums with DECOMPRESS_FAILED', () => {
      const validCode = encodeXmlToPob2Code(FULL_POB2_SAMPLE_XML);
      // Flip characters in the middle of the compressed payload
      const corrupted =
        validCode.slice(0, 10) +
        (validCode[10] === 'A' ? 'B' : 'A') +
        (validCode[11] === 'C' ? 'D' : 'C') +
        validCode.slice(12);

      expect(() => decodePob2CodeToXml(corrupted)).toThrowError(Pob2CodecError);
      try {
        decodePob2CodeToXml(corrupted);
      } catch (err) {
        expect((err as Pob2CodecError).code).toBe('DECOMPRESS_FAILED');
      }

      // Flip the last character (Adler-32 checksum trailer corruption)
      const trimmed = validCode.replace(/=+$/, '');
      const badChecksum =
        trimmed.slice(0, -2) + (trimmed.slice(-2, -1) === 'A' ? 'B' : 'A') + trimmed.slice(-1);
      expect(() => decodePob2CodeToXml(badChecksum)).toThrowError(Pob2CodecError);
      try {
        decodePob2CodeToXml(badChecksum);
      } catch (err) {
        expect((err as Pob2CodecError).code).toBe('DECOMPRESS_FAILED');
      }
    });

    it('enforces maxCompressedBytes before decompression', () => {
      const code = encodeXmlToPob2Code(FULL_POB2_SAMPLE_XML);
      expect(() => decodePob2CodeToXml(code, { maxCompressedBytes: 32 })).toThrowError(
        Pob2CodecError,
      );
      try {
        decodePob2CodeToXml(code, { maxCompressedBytes: 32 });
      } catch (err) {
        expect((err as Pob2CodecError).code).toBe('COMPRESSED_TOO_LARGE');
      }
    });

    it('aborts decompression bombs exceeding maxDecompressedBytes mid-stream', () => {
      // Create a highly compressible payload (200 KB of repeated XML-like text)
      // that compresses down to a few hundred bytes, then set maxDecompressedBytes to 16 KB.
      const hugePayload = `<PathOfBuilding2><Notes>${'A'.repeat(200_000)}</Notes></PathOfBuilding2>`;
      const compressed = zlibSync(new TextEncoder().encode(hugePayload), { level: 9 });
      expect(compressed.byteLength).toBeLessThan(2048);

      let binary = '';
      for (let i = 0; i < compressed.length; i++) {
        binary += String.fromCharCode(compressed[i]!);
      }
      const bombCode = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_');

      expect(() =>
        decodePob2CodeToXml(bombCode, { maxDecompressedBytes: 16 * 1024 }),
      ).toThrowError(Pob2CodecError);
      try {
        decodePob2CodeToXml(bombCode, { maxDecompressedBytes: 16 * 1024 });
      } catch (err) {
        expect((err as Pob2CodecError).code).toBe('DECOMPRESSED_TOO_LARGE');
      }
    });

    it('exports expected default byte limit constants', () => {
      expect(DEFAULT_MAX_COMPRESSED_BYTES).toBe(512 * 1024);
      expect(DEFAULT_MAX_DECOMPRESSED_BYTES).toBe(10 * 1024 * 1024);
    });
  });

  describe('XML Parser & Serializer (parsePob2Xml / serializePob2Xml)', () => {
    it('parses full PoB 2 XML into a valid Build IR and validates with BuildSchema', () => {
      const build = parsePob2Xml(FULL_POB2_SAMPLE_XML);
      expect(() => BuildSchema.parse(build)).not.toThrow();

      // Core Build metadata
      expect(build.schema).toBe(1);
      expect(build.game).toBe('poe2');
      expect(build.level).toBe(92);
      expect(build.mainSocketGroup).toBe(2);
      expect(build.activeWeaponSet).toBe(1);
      expect(build.unknown?.attrs?.className).toBe('Monk');
      expect(build.unknown?.attrs?.ascendClassName).toBe('Invoker');
      expect(build.unknown?.attrs?.viewMode).toBe('TREE');

      // Active 0-based indices converted from 1-based XML attributes
      expect(build.activeSpec).toBe(1); // activeSpec="2" -> index 1
      expect(build.activeSkillSet).toBe(0); // activeSkillSet="1" -> index 0
      expect(build.activeItemSet).toBe(0); // activeItemSet="1" -> index 0

      // Tree specs
      expect(build.specs).toHaveLength(2);
      const spec0 = build.specs[0]!;
      expect(spec0.title).toBe('Leveling Spec');
      expect(spec0.treeVersion).toBe('0_5');
      expect(spec0.classId).toBe(4);
      expect(spec0.ascendancyId).toBe('');
      expect(spec0.secondaryAscendancyId).toBe(0);
      expect(spec0.nodes).toEqual([100, 205, 310]);
      expect(spec0.weaponSet1).toEqual([100, 205]);
      expect(spec0.weaponSet2).toEqual([310]);
      expect(spec0.attributeOverrides).toEqual({
        str: [100],
        dex: [205],
        int: [],
      });
      expect(spec0.masteryEffects).toEqual({
        '100': 200,
        '300': 400,
      });
      expect(spec0.sockets).toEqual({
        '26725': 1,
      });
      expect(spec0.nodeNotes).toEqual({
        '205': 'Take before act 3 boss',
      });

      const spec1 = build.specs[1]!;
      expect(spec1.title).toBe('Endgame Invoker & Crit');
      expect(spec1.ascendancyId).toBe('Invoker');
      expect(spec1.secondaryAscendancyId).toBe(2);
      expect(spec1.nodes).toEqual([100, 205, 310, 412, 518]);
      expect(spec1.weaponSet1).toEqual([412]);
      expect(spec1.weaponSet2).toEqual([518]);
      expect(spec1.attributeOverrides).toEqual({
        str: [100, 412],
        dex: [205],
        int: [310, 518],
      });
      expect(spec1.sockets).toEqual({ '26725': 2 });

      // Notes with XML entities unescaped
      expect(build.notes).toContain('Prioritize Spirit & Cold Resist');
      expect(build.notes).toContain('Check <boss> swaps');

      // Items dictionary
      expect(Object.keys(build.items)).toEqual(['1', '2']);
      expect(build.items['1']?.id).toBe(1);
      expect(build.items['1']?.raw).toContain('Rarity: RARE');
      expect(build.items['1']?.raw).toContain('Sorrow Roar');
      expect(build.items['1']?.raw).toContain('Gothic Quarterstaff');

      // ItemSets
      expect(build.itemSets).toHaveLength(1);
      expect(build.itemSets[0]?.id).toBe('1');
      expect(build.itemSets[0]?.title).toBe('Default Gear');
      expect(build.itemSets[0]?.useSecondWeaponSet).toBe(false);
      expect(build.itemSets[0]?.slots).toEqual({
        'Weapon 1': 1,
      });

      // SkillSets
      expect(build.skillSets).toHaveLength(2);
      const skillSet0 = build.skillSets[0]!;
      expect(skillSet0.id).toBe(1);
      expect(skillSet0.title).toBe('Main Mapping & Bossing');
      expect(skillSet0.groups).toHaveLength(1);
      const group0 = skillSet0.groups[0]!;
      expect(group0.label).toBe('Single Target');
      expect(group0.slot).toBe('Body Armour');
      expect(group0.enabled).toBe(true);
      expect(group0.mainActiveSkill).toBe(1);
      expect(group0.gems).toHaveLength(2);
      expect(group0.gems[0]).toMatchObject({
        nameSpec: 'Ice Strike',
        gemId: 'Metadata/Items/Gems/SkillGemIceStrike',
        skillId: 'IceStrikePlayer',
        level: 20,
        quality: 20,
        enabled: true,
      });

      // Config
      expect(build.config).toEqual({
        enemyIsBoss: true,
        enemyLevel: 82,
        customConfigString: 'Pinnacle',
      });
    });

    it('losslessly round-trips unmapped sections, attributes, and child elements across parse -> serialize -> parse', () => {
      const parsed1 = parsePob2Xml(FULL_POB2_SAMPLE_XML);
      const serializedXml = serializePob2Xml(parsed1);
      const parsed2 = parsePob2Xml(serializedXml);

      // The second parse must deeply equal the first parse (including all `unknown` bags)
      expect(parsed2).toEqual(parsed1);

      // Verify specific unmapped elements and attributes survived in the serialized XML
      expect(serializedXml).toContain('customBuildAttr="customVal"');
      expect(serializedXml).toContain('<PlayerStat stat="Life" value="2450"/>');
      expect(serializedXml).toContain('<Import lastAccountHash="abc123def" exportParty="false"/>');
      expect(serializedXml).toContain('<Party destination="All" append="false"/>');
      expect(serializedXml).toContain('<Calcs>');
      expect(serializedXml).toContain('customTreeAttr="preserved"');
      expect(serializedXml).toContain('secondaryAscendClassId="2"');
      expect(serializedXml).toContain('<Override nodeId="100" icon="custom.png">+10 to Strength</Override>');
      expect(serializedXml).toContain('<CustomSpecChild foo="bar"/>');
      expect(serializedXml).toContain('extraSkillSetAttr="s1"');
      expect(serializedXml).toContain('customGroupAttr="g1"');
      expect(serializedXml).toContain('skillMinion="SummonedPhantasm"');
      expect(serializedXml).toContain('extraGemAttr="gemVal"');
      expect(serializedXml).toContain('<GemSubNode test="123"/>');
      expect(serializedXml).toContain('<SkillSubNode note="keep-me"/>');
      expect(serializedXml).toContain('<SkillSetExtra flag="true"/>');
      expect(serializedXml).toContain('extraItemAttr="rareQuarterstaff"');
      expect(serializedXml).toContain('<ModRange range="0.75" id="1"/>');
      expect(serializedXml).toContain('<SocketIdURL nodeId="26725" name="Jewel 26725" itemPbURL=""/>');
      expect(serializedXml).toContain('active="true"');
      expect(serializedXml).toContain('<Placeholder name="enemySpeed" number="700"/>');

      // Re-serializing the second parse should be deterministic
      expect(serializePob2Xml(parsed2)).toBe(serializedXml);
    });

    it('round-trips a freshly created empty build (createEmptyBuild) without any unknown bags', () => {
      const empty = createEmptyBuild({
        name: 'Sorceress Starter',
        classId: 5,
        ascendancyId: 'Stormweaver',
      });
      const xml = serializePob2Xml(empty);
      expect(xml).toContain('<PathOfBuilding2>');
      expect(xml).toContain('name="Sorceress Starter"');
      expect(xml).toContain('ascendancyInternalId="Stormweaver"');

      const parsed = parsePob2Xml(xml);
      expect(parsed.name).toBe('Sorceress Starter');
      expect(parsed.level).toBe(1);
      expect(parsed.specs).toHaveLength(1);
      expect(parsed.specs[0]?.classId).toBe(5);
      expect(parsed.specs[0]?.ascendancyId).toBe('Stormweaver');
      expect(parsed.specs[0]?.nodes).toEqual([]);
      expect(parsed.itemSets).toHaveLength(1);
      expect(parsed.skillSets).toHaveLength(1);
      expect(parsed).toEqual(empty);
    });

    it('supports legacy <PathOfBuilding> root tag and direct <Config><Input/></Config> layout', () => {
      const legacyXml = `<PathOfBuilding>
        <Build level="50" targetVersion="0_4" className="Warrior" ascendClassName="Titan"/>
        <Tree activeSpec="1">
          <Spec classId="1" ascendancyId="Titan" nodes="10,20"/>
        </Tree>
        <Config>
          <Input name="conditionLowLife" boolean="true"/>
          <Placeholder name="enemyArmour" number="500"/>
        </Config>
      </PathOfBuilding>`;

      const build = parsePob2Xml(legacyXml);
      expect(build.unknown?.attrs?.className).toBe('Warrior');
      expect(build.unknown?.attrs?.ascendClassName).toBe('Titan');
      expect(build.level).toBe(50);
      expect(build.specs[0]?.classId).toBe(1);
      expect(build.specs[0]?.ascendancyId).toBe('Titan');
      expect(build.specs[0]?.nodes).toEqual([10, 20]);
      expect(build.config).toEqual({ conditionLowLife: true });

      const reserialized = serializePob2Xml(build);
      expect(reserialized).toContain('<PathOfBuilding>');
      const reparsed = parsePob2Xml(reserialized);
      expect(reparsed).toEqual(build);
    });

    it('preserves edits made to Build IR fields when serializing back to XML', () => {
      const build = parsePob2Xml(FULL_POB2_SAMPLE_XML);

      // Mutate structured fields on the IR
      build.level = 98;
      build.name = 'Deadeye Endgame';
      build.activeSpec = 0;
      build.activeWeaponSet = 2;
      build.specs[0]!.ascendancyId = 'Deadeye';
      build.specs[0]!.nodes.push(999);
      build.specs[0]!.weaponSet1.push(999);
      build.specs[0]!.attributeOverrides.dex.push(999);
      build.specs[0]!.nodeNotes['999'] = 'Key cluster notable';
      build.notes = 'Updated notes with "quotes" & <brackets>';
      build.config['frenzyCharges'] = 5;

      const updatedXml = serializePob2Xml(build);
      const reparsed = parsePob2Xml(updatedXml);

      expect(reparsed.level).toBe(98);
      expect(reparsed.name).toBe('Deadeye Endgame');
      expect(reparsed.activeSpec).toBe(0);
      expect(reparsed.activeWeaponSet).toBe(2);
      expect(reparsed.specs[0]!.ascendancyId).toBe('Deadeye');
      expect(reparsed.specs[0]!.nodes).toContain(999);
      expect(reparsed.specs[0]!.weaponSet1).toContain(999);
      expect(reparsed.specs[0]!.attributeOverrides.dex).toContain(999);
      expect(reparsed.specs[0]!.nodeNotes['999']).toBe('Key cluster notable');
      expect(reparsed.notes).toBe('Updated notes with "quotes" & <brackets>');
      expect(reparsed.config['frenzyCharges']).toBe(5);
    });

    it('round-trips per-skill weaponSet bindings via set1/set2 attributes', () => {
      const xml = `<PathOfBuilding2>
  <Build level="50" className="Witch"/>
  <Tree activeSpec="1"><Spec treeVersion="0_5" classId="1" nodes="1"/></Tree>
  <Items activeItemSet="1"><ItemSet id="1"/></Items>
  <Skills activeSkillSet="1">
    <SkillSet id="1">
      <Skill enabled="true" label="Set 1 Group" set1="true" set2="false"><Gem gemId="Arc" level="10" quality="0" enabled="true"/></Skill>
      <Skill enabled="true" label="Set 2 Group" set1="false" set2="true"><Gem gemId="Spark" level="10" quality="0" enabled="true"/></Skill>
      <Skill enabled="true" label="Auto Group" set1="true" set2="true"><Gem gemId="Orb of Storms" level="10" quality="0" enabled="true"/></Skill>
      <Skill enabled="true" label="Legacy Group"><Gem gemId="Ball Lightning" level="10" quality="0" enabled="true"/></Skill>
    </SkillSet>
  </Skills>
  <Config/>
</PathOfBuilding2>`;

      const parsed = parsePob2Xml(xml);
      const groups = parsed.skillSets[0]!.groups;
      expect(groups[0]!.weaponSet).toBe(1);
      expect(groups[1]!.weaponSet).toBe(2);
      expect(groups[2]!.weaponSet).toBe('auto');
      expect(groups[3]!.weaponSet).toBeUndefined();

      const outXml = serializePob2Xml(parsed);
      expect(outXml).toContain('set1="true" set2="false"');
      expect(outXml).toContain('set1="false" set2="true"');
      expect(outXml).toContain('set1="true" set2="true"');
      const reparsed = parsePob2Xml(outXml);
      expect(reparsed.skillSets[0]!.groups.map((g) => g.weaponSet)).toEqual([
        1,
        2,
        'auto',
        undefined,
      ]);
    });

    it('rejects XML with DOCTYPE or ENTITY declarations to prevent XXE attacks', () => {
      const xxeXml = `<?xml version="1.0"?>
<!DOCTYPE lolz [
  <!ENTITY lol "lol">
]>
<PathOfBuilding2><Build level="1" className="Witch"/></PathOfBuilding2>`;

      expect(() => parsePob2Xml(xxeXml)).toThrowError(Pob2CodecError);
      try {
        parsePob2Xml(xxeXml);
      } catch (err) {
        expect((err as Pob2CodecError).code).toBe('INVALID_XML');
      }
    });

    it('rejects malformed XML or wrong root element', () => {
      expect(() => parsePob2Xml('<PathOfBuilding2><Build></PathOfBuilding2>')).toThrowError(
        Pob2CodecError,
      );
      try {
        parsePob2Xml('<PathOfBuilding2><Build></PathOfBuilding2>');
      } catch (err) {
        expect((err as Pob2CodecError).code).toBe('INVALID_XML');
      }

      expect(() => parsePob2Xml('<WrongRoot><Build level="1"/></WrongRoot>')).toThrowError(
        Pob2CodecError,
      );
      try {
        parsePob2Xml('<WrongRoot><Build level="1"/></WrongRoot>');
      } catch (err) {
        expect((err as Pob2CodecError).code).toBe('MISSING_ROOT');
      }
    });
  });

  describe('High-Level Share-Code API (encodePob2Build / decodePob2Build)', () => {
    it('round-trips a full Build through share-code encoding and decoding', () => {
      const original = parsePob2Xml(FULL_POB2_SAMPLE_XML);
      const shareCode = encodePob2Build(original);
      const decoded = decodePob2Build(shareCode);

      expect(decoded).toEqual(original);
    });

    it('round-trips <Items> with Runes, Weapon Set 2 swap slots, and <ConfigSet>', () => {
      const xml = `<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding2>
	<Build level="75" mainSocketGroup="1" activeWeaponSet="2">
		<PlayerStat stat="Life" value="1200"/>
	</Build>
	<Tree activeSpec="1">
		<Spec title="SetSwap" treeVersion="0_5" classId="3" ascendClassId="1" secondaryAscendClassId="0" nodes="54447,123,456" masteryEffects="">
			<WeaponSet1 nodes="123"/>
			<WeaponSet2 nodes="456"/>
			<Sockets/>
			<Overrides>
				<AttributeOverride strNodes="" dexNodes="" intNodes=""/>
			</Overrides>
		</Spec>
	</Tree>
	<Items activeItemSet="1" useSecondWeaponSet="true">
		<Item id="1">Rarity: RARE
Tempest Wand
Attuned Wand
Implicits: 0
+3 to Level of all Lightning Spell Skills</Item>
		<Item id="2">Rarity: RARE
Soul Beacon
Crystal Focus
Quality: 20
Sockets: S
Rune: Atmohua's Soul Core of Retreat
Implicits: 0
+40 to maximum Energy Shield</Item>
		<ItemSet id="1" title="Main" useSecondWeaponSet="true">
			<Slot name="Weapon 1" itemId="1"/>
			<Slot name="Weapon 2 Swap" itemId="2"/>
		</ItemSet>
	</Items>
	<Skills activeSkillSet="1">
		<SkillSet id="1" title="Default">
			<Skill enabled="true" mainActiveSkill="1" label="Arc">
				<Gem gemId="Arc" skillId="ArcPlayer" level="20" quality="20" enabled="true"/>
			</Skill>
		</SkillSet>
	</Skills>
	<Config activeConfigSet="1">
		<ConfigSet id="1" title="Mapping">
			<Input name="enemyIsShocked" boolean="true"/>
			<Input name="ArcLightningInfused" boolean="true"/>
			<Input name="enemyLightningResist" number="30"/>
		</ConfigSet>
	</Config>
</PathOfBuilding2>`;

      const parsed = parsePob2Xml(xml);
      expect(parsed.activeWeaponSet).toBe(2);
      expect(parsed.items['2']?.raw).toContain("Rune: Atmohua's Soul Core of Retreat");
      expect(parsed.itemSets[0]?.slots['Weapon 1']).toBe(1);
      expect(parsed.itemSets[0]?.slots['Weapon 2 Swap']).toBe(2);
      expect(parsed.config['enemyIsShocked']).toBe(true);
      expect(parsed.config['ArcLightningInfused']).toBe(true);
      expect(parsed.config['enemyLightningResist']).toBe(30);

      const exported = serializePob2Xml(parsed);
      const reparsed = parsePob2Xml(exported);
      expect(reparsed).toEqual(parsed);
    });

    it('preserves full round-trip equality across a corpus of multi-spec, jewel, mastery, and multi-set PoB 2 builds', () => {
      const corpusXmls = [
        // Corpus 1: Multi-spec with WeaponSet1/2, Str/Dex/Int overrides, sockets, masteryEffects, nodeNotes, secondary ascendancy & unknown bags
        `<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding2 customRootAttr="preserved">
	<Build level="92" className="Sorceress" ascendClassName="Stormweaver" mainSocketGroup="2" activeWeaponSet="1">
		<PlayerStat stat="Life" value="1850"/>
	</Build>
	<Tree activeSpec="2">
		<Spec title="Leveling" treeVersion="0_5" classId="3" ascendClassId="1" secondaryAscendClassId="0" nodes="54447,1001" masteryEffects="">
			<WeaponSet1 nodes=""/>
			<WeaponSet2 nodes=""/>
			<Sockets/>
			<Overrides><AttributeOverride strNodes="" dexNodes="" intNodes=""/></Overrides>
		</Spec>
		<Spec title="Endgame Swap" treeVersion="0_5" classId="3" ascendClassId="1" secondaryAscendClassId="2" nodes="54447,2001,2002,2003,2004" masteryEffects="{12345,67890}">
			<WeaponSet1 nodes="2001"/>
			<WeaponSet2 nodes="2002"/>
			<Sockets>
				<Socket nodeId="2003" itemId="3"/>
			</Sockets>
			<Overrides>
				<AttributeOverride strNodes="2004" dexNodes="2001" intNodes="2002"/>
			</Overrides>
			<Notes>
				<Note nodeId="2003">Diamond / Time-Lost Jewel slot</Note>
			</Notes>
		</Spec>
	</Tree>
	<Items activeItemSet="2" useSecondWeaponSet="true">
		<Item id="1">Rarity: RARE
Storm Wand
Attuned Wand
Implicits: 0
60% increased Spell Damage</Item>
		<Item id="2">Rarity: RARE
Aegis Focus
Crystal Focus
Sockets: S
Rune: Soul Core of Azcapa
Implicits: 0
+50 to maximum Energy Shield</Item>
		<Item id="3">Rarity: RARE
Time-Lost Emerald
Emerald
Implicits: 0
15% increased Spell Damage</Item>
		<ItemSet id="1" title="Early Map" useSecondWeaponSet="false">
			<Slot name="Weapon 1" itemId="1"/>
		</ItemSet>
		<ItemSet id="2" title="Boss Setup" useSecondWeaponSet="true">
			<Slot name="Weapon 1" itemId="1"/>
			<Slot name="Weapon 2 Swap" itemId="2"/>
		</ItemSet>
	</Items>
	<Skills activeSkillSet="1">
		<SkillSet id="1" title="Clear">
			<Skill enabled="true" mainActiveSkill="1" label="Spark Setup">
				<Gem gemId="Spark" skillId="SparkPlayer" level="20" quality="20" enabled="true"/>
			</Skill>
			<Skill enabled="true" mainActiveSkill="1" label="Arc Setup">
				<Gem gemId="Arc" skillId="ArcPlayer" level="21" quality="20" enabled="true"/>
				<Gem gemId="Controlled Destruction" skillId="SupportControlledDestructionPlayer" level="20" quality="0" enabled="true"/>
			</Skill>
		</SkillSet>
	</Skills>
	<Config activeConfigSet="1">
		<ConfigSet id="1" title="Uber Pinnacle">
			<Input name="enemyLevel" number="85"/>
			<Input name="enemyLightningResist" number="75"/>
			<Input name="resistancePenalty" number="-60"/>
			<Input name="enemyIsShocked" boolean="true"/>
			<Input name="arcaneSurge" boolean="true"/>
			<Input name="customNote" string="boss preset"/>
		</ConfigSet>
	</Config>
	<Notes>Corpus build 1 notes</Notes>
</PathOfBuilding2>`,
        // Corpus 2: Minimal fresh Ranger build round-trip
        `<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding2>
	<Build level="1" className="Ranger" ascendClassName="None" mainSocketGroup="1"/>
	<Tree activeSpec="1">
		<Spec title="Default" treeVersion="0_5" classId="2" ascendClassId="0" secondaryAscendClassId="0" nodes="50459" masteryEffects="">
			<WeaponSet1 nodes=""/>
			<WeaponSet2 nodes=""/>
			<Sockets/>
			<Overrides><AttributeOverride strNodes="" dexNodes="" intNodes=""/></Overrides>
		</Spec>
	</Tree>
	<Items activeItemSet="1"><ItemSet id="1" title="Default"/></Items>
	<Skills activeSkillSet="1"><SkillSet id="1" title="Default"/></Skills>
	<Config activeConfigSet="1"><ConfigSet id="1" title="Default"/></Config>
</PathOfBuilding2>`,
      ];

      for (const rawXml of corpusXmls) {
        const firstDecode = parsePob2Xml(rawXml);
        const encoded = encodePob2Build(firstDecode);
        const reDecoded = decodePob2Build(encoded);
        expect(reDecoded).toEqual(firstDecode);
      }
    });

    it('preserves includeInFullDPS and groupCount attributes on SkillGroup round-trip', () => {
      const xmlWithFullDps = `<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding2>
	<Build level="80" className="Witch" ascendClassName="None" mainSocketGroup="1"/>
	<Tree activeSpec="1">
		<Spec title="Default" treeVersion="0_5" classId="5" ascendClassId="0" secondaryAscendClassId="0" nodes="54447" masteryEffects="">
			<WeaponSet1 nodes=""/>
			<WeaponSet2 nodes=""/>
			<Sockets/>
			<Overrides><AttributeOverride strNodes="" dexNodes="" intNodes=""/></Overrides>
		</Spec>
	</Tree>
	<Items activeItemSet="1"><ItemSet id="1" title="Default"/></Items>
	<Skills activeSkillSet="1">
		<SkillSet id="1" title="Default">
			<Skill label="Arsonists" enabled="true" includeInFullDPS="true" groupCount="4">
				<Gem gemId="SummonSkeletalArsonists" skillId="SummonSkeletalArsonistsPlayer" level="20" quality="0" enabled="true"/>
			</Skill>
		</SkillSet>
	</Skills>
	<Config activeConfigSet="1"><ConfigSet id="1" title="Default"/></Config>
</PathOfBuilding2>`;
      const decoded = parsePob2Xml(xmlWithFullDps);
      expect(decoded.skillSets[0]!.groups[0]!.includeInFullDPS).toBe(true);
      expect(decoded.skillSets[0]!.groups[0]!.groupCount).toBe(4);
      const reDecoded = decodePob2Build(encodePob2Build(decoded));
      expect(reDecoded.skillSets[0]!.groups[0]!.includeInFullDPS).toBe(true);
      expect(reDecoded.skillSets[0]!.groups[0]!.groupCount).toBe(4);
    });

    it('parses and round-trips PoB 2 native <StatSetIndex> child elements and attributes on <Gem>', () => {
      const xmlWithStatSets = `<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding2>
	<Build level="85" className="Warrior" ascendClassName="Warbringer" mainSocketGroup="1"/>
	<Tree activeSpec="1">
		<Spec title="Default" treeVersion="0_5" classId="0" ascendClassId="2" secondaryAscendClassId="0" nodes="47175" masteryEffects="">
			<WeaponSet1 nodes=""/>
			<WeaponSet2 nodes=""/>
			<Sockets/>
			<Overrides><AttributeOverride strNodes="" dexNodes="" intNodes=""/></Overrides>
		</Spec>
	</Tree>
	<Items activeItemSet="1"><ItemSet id="1" title="Default"/></Items>
	<Skills activeSkillSet="1">
		<SkillSet id="1" title="Default">
			<Skill label="Rolling Slam" enabled="true" mainActiveSkill="1">
				<Gem gemId="Metadata/Items/Gems/SkillGemRollingSlam" skillId="RollingSlamPlayer" nameSpec="Rolling Slam" level="20" quality="20" enabled="true" statSetIndex="1" statSetIndexCalcs="1">
					<StatSetIndex grantedEffect="RollingSlamPlayer" index="2"/>
					<StatSetCalcsIndex grantedEffect="RollingSlamPlayer" index="2"/>
					<MinionSkillIndexLookup grantedEffect="Extra" />
				</Gem>
				<Gem gemId="Metadata/Items/Gems/SkillGemComet" skillId="CometPlayer" nameSpec="Comet" level="20" quality="0" enabled="true" statSetIndex="2"/>
			</Skill>
		</SkillSet>
	</Skills>
	<Config activeConfigSet="1"><ConfigSet id="1" title="Default"/></Config>
</PathOfBuilding2>`;

      const decoded = parsePob2Xml(xmlWithStatSets);
      const gems = decoded.skillSets[0]!.groups[0]!.gems;
      expect(gems[0]!.statSetIndex).toBe(2);
      expect(gems[1]!.statSetIndex).toBe(2);

      const reSerialized = serializePob2Xml(decoded);
      expect(reSerialized).toContain('statSetIndex="2"');
      expect(reSerialized).toContain('statSetIndexCalcs="2"');
      expect(reSerialized).toContain('<StatSetIndex grantedEffect="RollingSlamPlayer" index="2"/>');
      expect(reSerialized).toContain('<StatSetCalcsIndex grantedEffect="RollingSlamPlayer" index="2"/>');
      expect(reSerialized).toContain('<StatSetIndex grantedEffect="CometPlayer" index="2"/>');
      expect(reSerialized).toContain('<MinionSkillIndexLookup grantedEffect="Extra"/>');

      const reDecoded = decodePob2Build(encodePob2Build(decoded));
      expect(reDecoded).toEqual(decoded);
    });
  });
});
