"""Apply only setup observation hooks after the pinned ordinary bridge installer."""
from hashlib import sha256
from pathlib import Path
import subprocess
import sys

root = Path(sys.argv[1]).resolve()
if subprocess.check_output(['git', '-C', root, 'rev-parse', 'HEAD'], text=True).strip() != '1f16a7f25c14225931f8df1abc51f68d18ded839':
    raise SystemExit('Unexpected upstream pin')
source = root / 'regamedll'
base = Path(__file__).resolve().parent

def edit(path, pairs):
    raw = path.read_bytes()
    sep = b'\r\n' if b'\r\n' in raw else b'\n'
    text = raw.decode().replace('\r\n', '\n')
    for a, b in pairs:
        if text.count(a) != 1:
            raise SystemExit(f'{path.name}: unexpected source anchor {a!r}')
        text = text.replace(a, b)
    return text.replace('\n', sep.decode()).encode()

bridge = source / 'game_shared/bot/duz_eval_bridge.inc'
if bridge.read_bytes() != (base / 'bridge.inc').read_bytes():
    raise SystemExit('Expected exact v4 bridge already installed')
guard = 'defined(DUZ_EVAL_BRIDGE) && defined(DUZ_EVAL_SETUP_OBSERVER)'

def wrapped(s):
    return f'\n#if {guard}\n{s}\n#endif\n'

rules = source / 'dlls/multiplay_gamerules.cpp'
items = source / 'dlls/items.cpp'
# Hashes are the exact post-ordinary-bridge bytes at pinned upstream; no fuzzy patching.
for path, digest in {
    rules: 'ddd3bb94e9f69c64548c7dc779d221e73e48cb7fe562cbe3c4c7a84be67f908c',
    items: 'f6f172c6657e1511f30082741611f29581e89cabfd508fbc1ff003f178183e23',
    bridge: '5f346319a92d638bee9ca94aeb77a7408b8dc46e5db1f919c354bad562f6f127',
}.items():
    if sha256(path.read_bytes()).hexdigest() != digest:
        raise SystemExit(f'{path.name}: exact overlay preimage does not match')
updates = {
    bridge: edit(bridge, [
        ('    stopped = true;', '    stopped = true;' + wrapped('    DuzSetup::Seal(reason);')),
        ('namespace DuzEval {', wrapped('#include "duz_native_setup_observer.inc"') + 'namespace DuzEval {'),
        ('    auto *rules=CSGameRules();\n    CBasePlayer *p[kSeats];', '    auto *rules=CSGameRules();' + wrapped('    DuzSetup::Initial(rules->IsFreezePeriod());') + '    CBasePlayer *p[kSeats];'),
        ('                if (UTIL_IsValidPlayer(joining) && joining->IsBot())\n                    PLAYER_RUN_MOVE(joining->edict(),joining->pev->v_angle,0,0,0,0,0,10);', '                if (UTIL_IsValidPlayer(joining) && joining->IsBot()) {' + wrapped('                    DuzSetup::Neutral(j);') + '                    PLAYER_RUN_MOVE(joining->edict(),joining->pev->v_angle,0,0,0,0,0,10);\n                }'),
        ('            for (int i=0;i<n;++i) PLAYER_RUN_MOVE(p[i]->edict(),p[i]->pev->v_angle,0,0,0,0,0,10);', '            for (int i=0;i<n;++i) {' + wrapped('                DuzSetup::Neutral(i+1);') + '                PLAYER_RUN_MOVE(p[i]->edict(),p[i]->pev->v_angle,0,0,0,0,0,10);\n            }'),
        ('    for(int i=0;i<n;++i) Move(p[i],batch[tick%kBatch][i]);', wrapped('    if (tick == 0) DuzSetup::First(tick, n, frozen);') + '    for(int i=0;i<n;++i) Move(p[i],batch[tick%kBatch][i]);'),
    ]),
    rules: edit(rules, [
        ('#include "precompiled.h"', '#include "precompiled.h"' + wrapped('namespace DuzSetup { __attribute__((visibility("hidden"))) void Round(bool, bool); __attribute__((visibility("hidden"))) void Freeze(bool, bool, const char *); __attribute__((visibility("hidden"))) void EquipBegin(CBasePlayer *, bool); __attribute__((visibility("hidden"))) void Equip(CBasePlayer *); }')),
        ('void EXT_FUNC CHalfLifeMultiplay::__API_HOOK(RestartRound)()\n{', 'void EXT_FUNC CHalfLifeMultiplay::__API_HOOK(RestartRound)()\n{' + wrapped('\tDuzSetup::Round(IsFreezePeriod(), m_bCompleteReset);')),
        ('\tm_bFreezePeriod = TRUE;\n\tm_bRoundTerminating = false;', wrapped('\tconst bool setupWasFrozen = IsFreezePeriod();') + '\tm_bFreezePeriod = TRUE;' + wrapped('\tDuzSetup::Freeze(setupWasFrozen, IsFreezePeriod(), \"restart\");') + '\tm_bRoundTerminating = false;'),
        ('\t// Freeze period expired: kill the flag\n\tm_bFreezePeriod = FALSE;', '\t// Freeze period expired: kill the flag' + wrapped('\tconst bool setupWasFrozen = IsFreezePeriod();') + '\tm_bFreezePeriod = FALSE;' + wrapped('\tDuzSetup::Freeze(setupWasFrozen, IsFreezePeriod(), \"freeze-end\");')),
        ('\tm_bFreezePeriod = FALSE;\n\tm_bCompleteReset = true;', wrapped('\tconst bool setupWasFrozen = IsFreezePeriod();') + '\tm_bFreezePeriod = FALSE;' + wrapped('\tDuzSetup::Freeze(setupWasFrozen, IsFreezePeriod(), \"commence\");') + '\tm_bCompleteReset = true;'),
        ('\t\t\t\t\tm_bFreezePeriod = TRUE;', wrapped('\t\t\t\t\tconst bool setupWasFrozen = IsFreezePeriod();') + '\t\t\t\t\tm_bFreezePeriod = TRUE;' + wrapped('\t\t\t\t\tDuzSetup::Freeze(setupWasFrozen, IsFreezePeriod(), \"career\");')),
        # Restore the unchanged suffix at the last observer block. The numeric
        # form leaves the compiler's original __FILE__ unchanged.
        ('\tpPlayer->OnSpawnEquip();\n\tpPlayer->SetPlayerModel(false);', wrapped('\tDuzSetup::EquipBegin(pPlayer, IsFreezePeriod());') + '\tpPlayer->OnSpawnEquip();' + wrapped('\tDuzSetup::Equip(pPlayer);') + '#line 3848\n\tpPlayer->SetPlayerModel(false);'),
    ]),
}
# Scope to the two setup notices actually emitted by CItemKevlar::MyTouch.
raw = items.read_bytes()
sep = b'\r\n' if b'\r\n' in raw else b'\n'
text = raw.decode().replace('\r\n', '\n')
a = text.index('BOOL CItemKevlar::MyTouch(')
b = text.index('LINK_ENTITY_TO_CLASS(item_kevlar', a)
section = text[a:b]
pickup = ('\tMESSAGE_BEGIN(MSG_ONE, gmsgItemPickup, nullptr, pPlayer->pev);\n'
          '\t\tWRITE_STRING(STRING(pev->classname));\n\tMESSAGE_END();')
armor = ('\tMESSAGE_BEGIN(MSG_ONE, gmsgArmorType, nullptr, pPlayer->pev);\n'
         '#ifdef REGAMEDLL_FIXES\n'
         '\t\tWRITE_BYTE(pPlayer->m_iKevlar == ARMOR_KEVLAR ? 0 : 1); // 0 = ARMOR_KEVLAR, 1 = ARMOR_VESTHELM\n'
         '#else\n\t\tWRITE_BYTE(0);\n#endif\n\tMESSAGE_END();')
for anchor, insert in [
    (pickup, '\tDuzSetup::Notice(pPlayer, "kevlar-pickup", 1);'),
    (armor, '#ifdef REGAMEDLL_FIXES\n\tDuzSetup::Notice(pPlayer, "armor-type", pPlayer->m_iKevlar == ARMOR_KEVLAR ? 0 : 1);\n#else\n\tDuzSetup::Notice(pPlayer, "armor-type", 0);\n#endif'),
]:
    if section.count(anchor) != 1:
        raise SystemExit('Unexpected Kevlar notice anchor')
    section = section.replace(anchor, anchor + wrapped(insert))
text = text[:a] + section + text[b:]
anchor = '#include "precompiled.h"'
if text.count(anchor) != 1:
    raise SystemExit('Unexpected include anchor')
updates[items] = text.replace(anchor, anchor + wrapped('namespace DuzSetup { __attribute__((visibility("hidden"))) void Notice(CBasePlayer *, const char *, int); }')).replace('\n', sep.decode()).encode()
for f, data in updates.items():
    f.write_bytes(data)
(source / 'game_shared/bot/duz_native_setup_observer.inc').write_bytes((base / 'native-setup-observer.inc').read_bytes())
