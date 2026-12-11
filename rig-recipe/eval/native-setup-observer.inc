// Source-only candidate. Separate artifact; the policy socket and gameplay are unchanged.
#include <fcntl.h>
#include <unistd.h>

namespace DuzSetup {
static FILE *sink;
static unsigned long ordinal;
static unsigned roundId;
static bool attempted;
static const CBasePlayer *equipping;

static FILE *Output() {
    if (attempted) return sink;
    attempted = true;
    const char *path = getenv("DUZ_SETUP_OBSERVER_FILE");
    const char *attempt = getenv("DUZ_SETUP_OBSERVER_ATTEMPT");
    if (!getenv("DUZ_EVAL_SOCKET") || getenv("DUZ_EVAL_SMOKE") || !path || path[0] != '/' || !attempt || !*attempt ||
        strspn(attempt, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-") != strlen(attempt)) return nullptr;
    const int fd = open(path, O_WRONLY | O_CREAT | O_EXCL | O_CLOEXEC | O_NOFOLLOW, 0600);
    if (fd < 0) return nullptr;
    sink = fdopen(fd, "w");
    if (!sink) { close(fd); return nullptr; }
    setvbuf(sink, nullptr, _IOLBF, 0);
    fprintf(sink, "D 1 %s\n", attempt);
    return sink;
}

static FILE *Row(const char *kind) {
    FILE *f = Output();
    if (f) fprintf(f, "%lu %u %.9g %.9g %s", ordinal++, roundId, gpGlobals->time, gpGlobals->frametime, kind);
    return f;
}

void Initial(bool frozen) {
    static bool seen;
    if (!Output() || seen) return;
    seen = true;
    if (auto *f = Row("initial-state")) fprintf(f, " %d\n", int(frozen));
}

void Round(bool frozen) {
    if (!Output()) return;
    Initial(frozen);
    ++roundId;
    if (auto *f = Row("round")) fprintf(f, " %d\n", int(frozen));
}

void Freeze(bool before, bool after) {
    if (!Output()) return;
    Initial(before);
    if (before == after) return;
    if (auto *f = Row("freeze-edge")) fprintf(f, " %d %d\n", int(before), int(after));
}

void EquipBegin(CBasePlayer *p, bool frozen) {
    if (!Output() || !p->IsBot()) return;
    Initial(frozen);
    equipping = p;
}

void Equip(CBasePlayer *p) {
    if (p != equipping) return;
    equipping = nullptr;
    auto *f = Row("equip-complete");
    if (!f) return;
    fprintf(f," %d %d %.9g %.9g %d %d %.9g %.9g %.9g %.9g %.9g %.9g",
        p->entindex(), int(p->m_iTeam), p->pev->health, p->pev->armorvalue, int(p->m_iKevlar),
        p->m_pActiveItem ? p->m_pActiveItem->m_iId : 0,
        p->pev->origin.x, p->pev->origin.y, p->pev->origin.z, p->pev->v_angle.x, p->pev->v_angle.y, p->pev->v_angle.z);
    for (int slot=0; slot<MAX_ITEM_TYPES; ++slot) {
        for (auto *item = p->m_rgpPlayerItems[slot]; item; item = item->m_pNext) {
            auto *w = static_cast<CBasePlayerWeapon *>(item->GetWeaponPtr());
            fprintf(f, " i:%d:%d:%d:%d:%d:%s", slot, item->m_iId, w ? w->m_iClip : -1,
                w ? w->m_iPrimaryAmmoType : -1, w ? w->m_iSecondaryAmmoType : -1, STRING(item->pev->classname));
        }
    }
    for (int j=0; j<MAX_AMMO_SLOTS; ++j) fprintf(f, " a:%d:%d", j, p->m_rgAmmo[j]);
    fputc('\n',f);
}

void Notice(CBasePlayer *p, const char *kind, int value) {
    if (p != equipping) return;
    if (auto *f = Row(kind)) fprintf(f, " %d %d\n", p->entindex(), value);
}

void Neutral(int seat) {
    if (auto *f = Row("pre-header-neutral")) fprintf(f, " %d\n", seat);
}

void First(unsigned tick, int seats, bool frozen) {
    if (auto *f = Row("first-command")) fprintf(f, " %u %d %d\n", tick, seats, int(frozen));
}
}
