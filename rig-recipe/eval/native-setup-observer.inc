// Source-only candidate. Separate artifact; the policy socket and gameplay are unchanged.
#include <fcntl.h>
#include <string>
#include <unistd.h>

namespace DuzSetup { // Cross-object hooks are hidden; bridge-only functions are file-local.
static FILE *sink;
static unsigned long ordinal;
static unsigned roundId;
static bool attempted;
static const CBasePlayer *equipping;
static const char *outputPath;
static const char *attemptToken;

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
    outputPath = path;
    attemptToken = attempt;
    setvbuf(sink, nullptr, _IOLBF, 0);
    fprintf(sink, "D 2 %s\n", attempt);
    return sink;
}

static FILE *Row(const char *kind) {
    FILE *f = Output();
    if (f) fprintf(f, "%lu %u %.9g %.9g %s", ordinal++, roundId, gpGlobals->time, gpGlobals->frametime, kind);
    return f;
}

static void Initial(bool frozen) {
    static bool seen;
    if (!Output() || seen) return;
    seen = true;
    if (auto *f = Row("initial-state")) fprintf(f, " %d\n", int(frozen));
}

__attribute__((visibility("hidden"))) void Round(bool frozen, bool reset) {
    if (!Output()) return;
    Initial(frozen);
    ++roundId;
    if (auto *f = Row("round")) fprintf(f, " %d %d\n", int(frozen), int(reset));
}

__attribute__((visibility("hidden"))) void Freeze(bool before, bool after, const char *reason) {
    if (!Output()) return;
    Initial(before);
    if (before == after) {
        if (!strcmp(reason, "commence") || !strcmp(reason, "career"))
            if (auto *f = Row("nonordinary-phase")) fprintf(f, " %d %s\n", int(before), reason);
        return;
    }
    if (auto *f = Row("freeze-edge")) fprintf(f, " %d %d %s\n", int(before), int(after), reason);
}

__attribute__((visibility("hidden"))) void EquipBegin(CBasePlayer *p, bool frozen) {
    if (!Output() || !p->IsBot()) return;
    Initial(frozen);
    equipping = p;
}

__attribute__((visibility("hidden"))) void Equip(CBasePlayer *p) {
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

__attribute__((visibility("hidden"))) void Notice(CBasePlayer *p, const char *kind, int value) {
    if (p != equipping) return;
    if (auto *f = Row(kind)) fprintf(f, " %d %d\n", p->entindex(), value);
}

static void Neutral(int seat) {
    if (auto *f = Row("pre-header-neutral")) fprintf(f, " %d\n", seat);
}

static void First(unsigned tick, int seats, bool frozen) {
    if (auto *f = Row("first-command")) fprintf(f, " %u %d %d\n", tick, seats, int(frozen));
}

// Only the existing bridge stop can seal evidence. Never quit or alter the stop.
// A separate receipt is written only after a successful durable data close.
static void Seal(const char *reason) {
    if (!sink) return;
    FILE *f = sink;
    sink = nullptr;
    const bool accepted = !strcmp(reason, "peer-stop") || !strcmp(reason, "round-complete");
    const bool wrote = accepted && !ferror(f) && fprintf(f, "Z %s %lu %s\n", attemptToken, ordinal, reason) >= 0;
    const bool synced = wrote && fflush(f) == 0 && !ferror(f) && fsync(fileno(f)) == 0;
    const bool closed = fclose(f) == 0;
    if (!synced || !closed) return;
    const auto sealPath = std::string(outputPath) + ".ok";
    const int fd = open(sealPath.c_str(), O_WRONLY | O_CREAT | O_EXCL | O_CLOEXEC | O_NOFOLLOW, 0600);
    if (fd < 0) return;
    FILE *receipt = fdopen(fd, "w");
    if (!receipt) { close(fd); unlink(sealPath.c_str()); return; }
    const bool ok = fprintf(receipt, "OK 2 %s %lu %s\n", attemptToken, ordinal, reason) >= 0 &&
        fflush(receipt) == 0 && !ferror(receipt) && fsync(fd) == 0;
    const bool receiptClosed = fclose(receipt) == 0;
    if (!ok || !receiptClosed) unlink(sealPath.c_str());
}

}
