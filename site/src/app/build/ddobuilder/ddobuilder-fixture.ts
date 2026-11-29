/**
 * A small .DDOBuild for specs, in the shape DDOBuilder V2 saves: one life with
 * two level plans, the second (active) one carrying the same "Standard" gear as
 * the first plus a "Tank" set. Items are trimmed to what the import reads, with
 * one effect left in to show nested <Name>s are skipped.
 */
export const DDOBUILDER_FIXTURE = `<DDOBuilderCharacterData>
  <Character version="1">
    <StrTome>8</StrTome>
    <Life version="1">
      <Name>Tester Monk</Name>
      <Build version="1">
        <Level>20</Level>
        <ActiveGear>Standard</ActiveGear>
        <EquippedGear>
          <Name>Standard</Name>
          <Cloak>
            <Name>Sailcloth Cloak</Name>
            <EquipmentSlot><Cloak/></EquipmentSlot>
            <ItemAugment>
              <Type>Blue</Type>
              <SelectedAugment>Diamond of Constitution</SelectedAugment>
              <SelectedLevelIndex>8</SelectedLevelIndex>
            </ItemAugment>
          </Cloak>
        </EquippedGear>
      </Build>
      <Build version="1">
        <Level>32</Level>
        <ActiveGear>Tank</ActiveGear>
        <EquippedGear>
          <Name>Standard</Name>
          <Cloak>
            <Name>Sailcloth Cloak</Name>
            <EquipmentSlot><Cloak/></EquipmentSlot>
            <ItemAugment>
              <Type>Blue</Type>
              <SelectedAugment>Diamond of Constitution</SelectedAugment>
              <SelectedLevelIndex>8</SelectedLevelIndex>
            </ItemAugment>
          </Cloak>
        </EquippedGear>
        <EquippedGear>
          <Name>Tank</Name>
          <Helmet>
            <Name>Helm of the Final Watcher</Name>
            <ItemAugment>
              <Type>Reaper Helmet</Type>
              <SelectedAugment>+2 Reaper Ability Scores</SelectedAugment>
              <SelectedLevelIndex>0</SelectedLevelIndex>
            </ItemAugment>
          </Helmet>
          <Necklace>
            <Name>Key of Rhukaan Draal</Name>
            <Effect>
              <Name>Not the item's name</Name>
            </Effect>
            <ItemAugment>
              <Type>Green</Type>
              <SelectedAugment>Sapphire of Negative Healing Amplification</SelectedAugment>
              <SelectedLevelIndex>8</SelectedLevelIndex>
            </ItemAugment>
            <ItemAugment>
              <Type>Yellow</Type>
              <SelectedAugment>+2 Festive Dexterity</SelectedAugment>
            </ItemAugment>
            <ItemAugment>
              <Type>Blue</Type>
            </ItemAugment>
            <ItemAugment>
              <Type>Mythic</Type>
              <SelectedAugment>Mythic Shield Boost</SelectedAugment>
              <Value>1</Value>
            </ItemAugment>
            <ItemAugment>
              <Type>Deck Curse</Type>
              <SelectedAugment>Curse of Major Strength</SelectedAugment>
            </ItemAugment>
          </Necklace>
          <Goggles>
            <Name>Cannith Crafted Goggles</Name>
            <ItemAugment>
              <Type>Cannith Goggles Prefix</Type>
              <SelectedAugment>True Sight</SelectedAugment>
              <SelectedLevelIndex>-1</SelectedLevelIndex>
            </ItemAugment>
          </Goggles>
          <CosmeticHelm>
            <Name>Mabarian Head-Spider</Name>
          </CosmeticHelm>
          <NumFiligrees>2</NumFiligrees>
          <Filigree>
            <Name/>
          </Filigree>
          <ArtifactFiligree>
            <Name>Snake Bite/Grandfather's Shield +2 Constitution</Name>
            <Rare/>
          </ArtifactFiligree>
          <ArtifactFiligree>
            <Name>Shattered Device: +3 PRR</Name>
          </ArtifactFiligree>
          <ArtifactFiligree>
            <Name>Not A Real Filigree: +9 Nonsense</Name>
          </ArtifactFiligree>
        </EquippedGear>
      </Build>
    </Life>
    <ActiveLifeIndex>0</ActiveLifeIndex>
    <ActiveBuildIndex>1</ActiveBuildIndex>
  </Character>
</DDOBuilderCharacterData>
`;
