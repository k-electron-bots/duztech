"""Install opt-in hooks into a disposable ReGameDLL 1f16a7f2 source tree."""
from pathlib import Path
import subprocess
import sys

root = Path(sys.argv[1]).resolve()
if subprocess.check_output(['git', '-C', root, 'rev-parse', 'HEAD'], text=True).strip() != '1f16a7f25c14225931f8df1abc51f68d18ded839':
    raise SystemExit('Unexpected ReGameDLL pin')

def replace(file, pairs):
    p = root / 'regamedll' / file
    raw = p.read_bytes()
    crlf = b'\r\n' in raw
    text = raw.decode().replace('\r\n', '\n')
    for anchor, value in pairs:
        if text.count(anchor) != 1:
            raise ValueError(f'Not exactly one anchor: {file}: {anchor!r}')
        text = text.replace(anchor, value)
    p.write_bytes(text.replace('\n', '\r\n' if crlf else '\n').encode())

replace('game_shared/bot/bot_manager.cpp', [
    ('#include "precompiled.h"', '#include "precompiled.h"\n\n#ifdef DUZ_EVAL_BRIDGE\n#include "duz_eval_bridge.inc"\n#endif'),
    ('void CBotManager::StartFrame()\n{', 'void CBotManager::StartFrame()\n{\n#ifdef DUZ_EVAL_BRIDGE\n\tif (DuzEval::Enabled()) { DuzEval::Frame(); return; }\n#endif'),
    ('OnEvent)(GameEventType event, CBaseEntity* pEntity, CBaseEntity* pOther)\n{', 'OnEvent)(GameEventType event, CBaseEntity* pEntity, CBaseEntity* pOther)\n{\n#ifdef DUZ_EVAL_BRIDGE\n\tif (DuzEval::Enabled()) { DuzEval::EventSource(event,pEntity); return; }\n#endif'),
])
replace('dlls/util.cpp', [
    ('bool UTIL_AreBotsAllowed()\n{', 'bool UTIL_AreBotsAllowed()\n{\n#ifdef DUZ_EVAL_BRIDGE\n\tif (getenv("DUZ_EVAL_SOCKET")) return true;\n#endif'),
])
replace('dlls/bot/cs_bot_manager.cpp', [
    ('void CCSBotManager::MaintainBotQuota()\n{', 'void CCSBotManager::MaintainBotQuota()\n{\n#ifdef DUZ_EVAL_BRIDGE\n\tif (getenv("DUZ_EVAL_SOCKET")) return;\n#endif'),
])
player_text = (root / 'regamedll/dlls/player.cpp').read_text()
# Two applied-health sites exist (blast and ordinary damage), with the same anchor.
health_anchor = '\tbTookDamage = CBaseMonster::TakeDamage(pevInflictor, pevAttacker, int(flDamage), bitsDamageType);'
if player_text.count(health_anchor) != 2:
    raise ValueError('Expected ordinary and blast applied-health sites')
pre = '#ifdef DUZ_EVAL_BRIDGE\n\tconst float evalHpBefore = pev->health;\n#endif\n'
post = '\n#ifdef DUZ_EVAL_BRIDGE\n\tif (bTookDamage || pev->health != evalHpBefore) DuzEval::Damage(this,pAttack,m_LastHitGroup,bitsDamageType,int(flDamage));\n#endif'
player_text = player_text.replace(health_anchor, pre + health_anchor + post)
(root / 'regamedll/dlls/player.cpp').write_text(player_text)
replace('dlls/player.cpp', [
    ('m_LastHitGroup = ptr->iHitgroup;', 'm_LastHitGroup = ptr->iHitgroup;\n#ifdef DUZ_EVAL_BRIDGE\n\tDuzEval::Hit(this,pAttacker,ptr->iHitgroup,bitsDamageType,flDamage);\n#endif'),
    ('#include "precompiled.h"', '#include "precompiled.h"\n\n#ifdef DUZ_EVAL_BRIDGE\nnamespace DuzEval { void Radar(int from, int to); void Hit(CBasePlayer *, CBasePlayer *, int, int, float); void Damage(CBasePlayer *, CBasePlayer *, int, int, int); }\n#endif'),
    ('MESSAGE_BEGIN(MSG_ONE, gmsgRadar, nullptr, pPlayer->pev);', '#ifdef DUZ_EVAL_BRIDGE\n\t\t\t\t\tDuzEval::Radar(entindex(),i);\n#endif\n\t\t\t\t\tMESSAGE_BEGIN(MSG_ONE, gmsgRadar, nullptr, pPlayer->pev);'),
])
replace('dlls/multiplay_gamerules.cpp', [
    ('#include "precompiled.h"', '#include "precompiled.h"\n\n#ifdef DUZ_EVAL_BRIDGE\nnamespace DuzEval { void Death(CBasePlayer *victim, CBaseEntity *killer); }\n#endif'),
    ('iDeathMessageFlags, int iRarityOfKill)\n{\n', 'iDeathMessageFlags, int iRarityOfKill)\n{\n#ifdef DUZ_EVAL_BRIDGE\n\tDuzEval::Death(pVictim,pKiller);\n#endif\n'),
])
(root / 'regamedll/game_shared/bot/duz_eval_bridge.inc').write_bytes(Path(__file__).with_name('bridge.inc').read_bytes())
