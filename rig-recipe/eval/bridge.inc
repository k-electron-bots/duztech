// Test-only local match bridge for ReGameDLL on retail HLDS. Include from bot_manager.cpp.
// This file and its call sites are absent from normal builds unless DUZ_EVAL_BRIDGE is defined.
#include <cerrno>
#include <poll.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <unistd.h>
#include <time.h>

namespace DuzEval {
constexpr int kSeats = 12;
constexpr int kBatch = 5;
constexpr int kWaitMs = 1000;
constexpr int kProtocol = 2;
constexpr int kObs = 4;
struct Cmd { float forward, side, pitch, yaw; int buttons, slot, walk; };
static Cmd batch[kBatch][kSeats];
static unsigned tick = 0, liveSince = 0;
static bool wasFrozen = true, running = false, stopped = false;
static int sock = -1;
static FILE *out;
static unsigned events = 0;
static bool traceTicks = false;
static int radar[kSeats+1][kSeats+1];
struct Event { unsigned tick; int kind, id, weapon, arg, group, type; float amount, health, armor; };
static Event queue[2048];

bool Enabled() {
    static const bool enabled = getenv("DUZ_EVAL_SOCKET") != nullptr;
    return enabled;
}

static void Stop(const char *reason) {
    if (stopped) return;
    stopped = true;
    fprintf(stderr, "DUZEVAL_STOP tick=%u reason=%s\n", tick, reason);
    if (out) { fprintf(out, "Q %u %s\n", tick, reason); fclose(out); out=nullptr; }
    if (sock >= 0) close(sock);
    sock = -1;
    SERVER_COMMAND("quit\n");
}

static CBasePlayerWeapon *Weapon(CBasePlayer *p) {
    return p->m_pActiveItem ? static_cast<CBasePlayerWeapon *>(p->m_pActiveItem) : nullptr;
}

void Radar(int from, int to) {
    if (running && !stopped && from >= 1 && from <= kSeats && to >= 1 && to <= kSeats)
        radar[from][to] = 1;
}

static void Queue(int kind, int id, int weapon, int arg = 0, int group = 0, int type = 0, float amount = 0, float health = 0, float armor = 0) {
    if (!running || stopped || id < 1 || id > kSeats) return;
    if (events == sizeof(queue)/sizeof(queue[0])) { Stop("event-overflow"); return; }
    queue[events++] = {tick, kind, id, weapon, arg, group, type, amount, health, armor};
}

void Death(CBasePlayer *victim, CBaseEntity *killer) {
    if (!running || stopped) return;
    auto *shooter = killer && killer->IsPlayer() ? static_cast<CBasePlayer *>(killer) : nullptr;
    auto *w = shooter ? Weapon(shooter) : nullptr;
    Queue(7, victim->entindex(), w ? w->m_iId : 0, shooter ? shooter->entindex() : 0);
}

void Hit(CBasePlayer *victim, CBasePlayer *shooter, int group, int type, float amount) {
    if (!running || stopped) return;
    const auto *w = shooter ? Weapon(shooter) : nullptr;
    Queue(8,victim->entindex(),w ? w->m_iId : 0,shooter ? shooter->entindex() : 0,group,type,amount);
}

void Damage(CBasePlayer *victim, CBasePlayer *shooter, int group, int type, int amount) {
    if (!running || stopped) return;
    const auto *w = shooter ? Weapon(shooter) : nullptr;
    Queue(9,victim->entindex(),w ? w->m_iId : 0,shooter ? shooter->entindex() : 0,group,type,amount,victim->pev->health,victim->pev->armorvalue);
}

static void EventSource(GameEventType event, CBaseEntity *entity) {
    if (!running || stopped || !entity || !entity->IsPlayer()) return;
    auto *p = static_cast<CBasePlayer *>(entity);
    auto *w = Weapon(p);
    const int id = w ? w->m_iId : 0;
    switch (event) {
        case EVENT_WEAPON_FIRED: Queue(1, p->entindex(), id, w && ((id == WEAPON_USP && (w->m_iWeaponState & WPNSTATE_USP_SILENCED)) || (id == WEAPON_M4A1 && (w->m_iWeaponState & WPNSTATE_M4A1_SILENCED)))); break;
        case EVENT_PLAYER_FOOTSTEP: Queue(2, p->entindex(), id); break;
        case EVENT_WEAPON_FIRED_ON_EMPTY: Queue(3, p->entindex(), id); break;
        case EVENT_WEAPON_RELOADED: Queue(4, p->entindex(), id); break;
        case EVENT_WEAPON_ZOOMED: Queue(5, p->entindex(), id); break;
        case EVENT_PLAYER_LANDED_FROM_HEIGHT: Queue(6, p->entindex(), id); break;
        default: break;
    }
}

static float Height(bool duck) { return duck ? 18.f : 36.f; }
static Vector Feet(CBasePlayer *p) {
    Vector v = p->pev->origin;
    v.z -= Height((p->pev->flags & FL_DUCKING) != 0);
    return v;
}

static bool Wet(float x, float y, float z) {
    const float point[3]={x,y,z};
    const int c = POINT_CONTENTS(point);
    return c <= CONTENTS_WATER && c > CONTENTS_TRANSLUCENT;
}

static int Water(float x, float y, float z, bool duck) {
    if (!Wet(x,y,z+1.f)) return 0;
    const float h = Height(duck);
    if (!Wet(x,y,z+h)) return 1;
    return Wet(x,y,z+h+(duck ? 12.f : 17.f)) ? 3 : 2;
}

static void Terrain(const Vector &feet, float yaw, bool duck) {
    const double angle = double(yaw) * M_PI / 180.0;
    const float x=feet.x, y=feet.y, z=feet.z;
    const int self=Water(x,y,z,duck);
    const int ahead=Water(x+40*cos(angle),y+40*sin(angle),z,duck);
    fprintf(out, " %d %d", self, ahead);
    for (int i=0;i<5;++i) {
        const double a=angle-(i-1)*M_PI/2;
        const double d=i ? 40.0 : 0.0;
        const float px=x+d*cos(a), py=y+d*sin(a), from=z+18.f;
        const float start[3]={px,py,from}, end[3]={px,py,from-1000.f};
        TraceResult tr{};
        TRACE_LINE(start,end,ignore_monsters,nullptr,&tr);
        if (tr.fStartSolid) fprintf(out," %.9g",from);
        else if (tr.flFraction<1.f) fprintf(out," %.9g",tr.vecEndPos.z);
        else fputs(" -",out);
    }
}

static int See(CBasePlayer *a, CBasePlayer *b) {
    if (!a->IsAlive() || !b->IsAlive() || a==b) return 0;
    const bool duckA = (a->pev->flags & FL_DUCKING) != 0;
    const bool duckB = (b->pev->flags & FL_DUCKING) != 0;
    const Vector eye = Feet(a) + Vector(0,0,duckA ? 30.f : 53.f);
    const Vector feet = Feet(b);
    const float h[3] = {Height(duckB)+25, Height(duckB), duckB ? 4.f : 2.f};
    int mask=0;
    for (int i=0;i<3;++i) {
        TraceResult tr{};
        TRACE_LINE(eye, feet+Vector(0,0,h[i]), ignore_monsters, a->edict(), &tr);
        if (!tr.fStartSolid && (tr.flFraction >= 1.f || tr.pHit==b->edict())) mask |= 1<<i;
    }
    return mask;
}

static bool Connect() {
    const char *path = getenv("DUZ_EVAL_SOCKET");
    sockaddr_un addr{};
    if (!path || path[0] != '/' || strlen(path) >= sizeof(addr.sun_path)) return false;
    addr.sun_family=AF_UNIX;
    strcpy(addr.sun_path,path);
    sock = socket(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0);
    if (sock < 0 || connect(sock, reinterpret_cast<sockaddr *>(&addr), sizeof(addr)) < 0) return false;
    timeval deadline{1, 0};
    if (setsockopt(sock, SOL_SOCKET, SO_SNDTIMEO, &deadline, sizeof(deadline)) != 0) return false;
    out=fdopen(dup(sock), "w");
    return out != nullptr;
}

static long long NowMs() {
    timespec t{};
    clock_gettime(CLOCK_MONOTONIC, &t);
    return 1000LL*t.tv_sec + t.tv_nsec/1000000;
}

// Exact lines from the private peer. One deadline for the entire command batch.
static bool Line(char *dst, size_t capacity, long long deadline) {
    static char buf[4096];
    static size_t pos=0, len=0;
    size_t n=0;
    while (n + 1 < capacity) {
        if (pos==len) {
            const long long remain=deadline-NowMs();
            if (remain<=0) return false;
            pollfd fd{sock,POLLIN,0};
            if (poll(&fd,1,remain)<=0 || !(fd.revents&POLLIN)) return false;
            const auto r=recv(sock,buf,sizeof(buf),MSG_DONTWAIT);
            if (r<=0) return false;
            len=r; pos=0;
        }
        const char c=buf[pos++];
        if (c=='\n') { dst[n]='\0'; return true; }
        if (c<32 || c>126) return false;
        dst[n++]=c;
    }
    return false;
}

// Probe a caller-supplied copy of the shared fixture without moving anyone.
static void TerrainFixture(const char *path) {
    FILE *fixture=fopen(path,"r");
    if (!fixture) { Stop("terrain-fixture-open"); return; }
    char line[256], tail;
    int n=0;
    while (fgets(line,sizeof(line),fixture)) {
        float x,y,z,yaw; int duck;
        if (++n>1000 || sscanf(line,"%f %f %f %f %d %c",&x,&y,&z,&yaw,&duck,&tail)!=5 ||
            !std::isfinite(x) || !std::isfinite(y) || !std::isfinite(z) || !std::isfinite(yaw) ||
            (duck != 0 && duck != 1)) { fclose(fixture); Stop("terrain-fixture-invalid"); return; }
        fprintf(out,"P 1 1 1 %.9g %.9g %.9g 0 0 0 %.9g 0 %d 100 0 17 20 40 0 1",x,y,z,yaw,duck);
        Terrain(Vector(x,y,z),yaw,duck);
        fputc('\n',out);
    }
    fclose(fixture);
    Stop(n ? "terrain-complete" : "terrain-fixture-empty");
}

static bool ReadBatch(int seats) {
    char line[256], tail;
    unsigned id; int n;
    const auto deadline = NowMs()+kWaitMs;
    if (!Line(line,sizeof(line),deadline)) return false;
    if (!strcmp(line,"STOP")) { Stop("peer-stop"); return false; }
    if (sscanf(line,"A %u %d %c", &id,&n,&tail)!=2 || id!=tick || n!=seats) return false;
    for (int step=0;step<kBatch;++step) for (int seat=0;seat<seats;++seat) {
        auto &c=batch[step][seat];
        int s, p;
        if (!Line(line,sizeof(line),deadline) || sscanf(line,"C %d %d %f %f %f %f %d %d %d %c", &s,&p,&c.forward,&c.side,&c.pitch,&c.yaw,&c.buttons,&c.slot,&c.walk,&tail)!=9) return false;
        constexpr int allowed = IN_ATTACK | IN_ATTACK2 | IN_JUMP | IN_DUCK | IN_RELOAD;
        if (s!=step || p!=seat+1 || !std::isfinite(c.forward) || fabs(c.forward)>1 || !std::isfinite(c.side) || fabs(c.side)>1 || !std::isfinite(c.pitch) || fabs(c.pitch)>89 || !std::isfinite(c.yaw) || fabs(c.yaw)>360 || (c.buttons & ~allowed) || c.slot<0 || c.slot>3 || c.walk<0 || c.walk>1) return false;
    }
    return true;
}

static void Move(CBasePlayer *p, const Cmd &c) {
    if (p->IsAlive() && c.slot && p->m_rgpPlayerItems[c.slot])
        p->SelectItem(STRING(p->m_rgpPlayerItems[c.slot]->pev->classname));
    const Vector view(c.pitch,c.yaw,0);
    p->pev->v_angle=view;
    p->pev->angles=view;
    p->pev->angles.x /= -3.f;
    float f = c.forward*400.f, s = c.side*400.f;
    if (c.walk) {
        const float len=hypotf(f,s), max=p->pev->maxspeed;
        const float scale=0.52f*(len>max && len>0 && max>0 ? max/len : 1.f);
        f*=scale; s*=scale;
    }
    const bool alive=p->IsAlive();
    PLAYER_RUN_MOVE(p->edict(),view,alive?f:0.f,alive?s:0.f,0,alive?c.buttons:0,0,10);
}

static void State(char tag, int i, CBasePlayer *p) {
    const auto v = Feet(p);
    const auto *w = Weapon(p);
    const int ammo = w ? w->m_iPrimaryAmmoType : -1;
    fprintf(out, "%c %d %d %d %.9g %.9g %.9g %.9g %.9g %.9g %.9g %.9g %d %.9g %.9g %d %d %d %d %d",
        tag,i,p->m_iTeam,(int)p->IsAlive(),v.x,v.y,v.z,p->pev->velocity.x,p->pev->velocity.y,p->pev->velocity.z,
        p->pev->v_angle.y,-p->pev->v_angle.x,!!(p->pev->flags & FL_DUCKING),p->pev->health,p->pev->armorvalue,
        w ? w->m_iId : 0,w && w->m_iClip >= 0 ? w->m_iClip : 0,ammo>=0 && ammo<MAX_AMMO_SLOTS ? p->m_rgAmmo[ammo] : 0,w ? (int)!!w->m_fInReload : 0,!!(p->pev->flags & FL_ONGROUND));
    if (tag=='P') Terrain(v,p->pev->v_angle.y,(p->pev->flags & FL_DUCKING)!=0);
    fputc('\n',out);
}

static void Frame() {
    if (stopped || !CSGameRules()) return;
    static const int n = getenv("DUZ_EVAL_SEATS") ? atoi(getenv("DUZ_EVAL_SEATS")) : 0;
    if ((n!=2 && n!=12) || !CVAR_GET_FLOAT("sv_lan") || Q_strcmp(STRING(gpGlobals->mapname),"aim_duztec") || getenv("DUZ_DUEL") || getenv("DUZ_IN")) { Stop("bad-config"); return; }
    auto *rules=CSGameRules();
    CBasePlayer *p[kSeats];
    for (int i=0;i<n;++i) {
        p[i]=UTIL_PlayerByIndex(i+1);
        if (!UTIL_IsValidPlayer(p[i]) || !p[i]->IsBot() || p[i]->m_iTeam!=(i%2 ? CT : TERRORIST)) {
            if (running) Stop("roster-changed");
            else for (int j=1;j<=n;++j) {
                auto *joining=UTIL_PlayerByIndex(j);
                if (UTIL_IsValidPlayer(joining) && joining->IsBot())
                    PLAYER_RUN_MOVE(joining->edict(),joining->pev->v_angle,0,0,0,0,0,10);
            }
            return;
        }
    }
    for (int i=n+1;i<=gpGlobals->maxClients;++i) {
        if (UTIL_IsValidPlayer(UTIL_PlayerByIndex(i))) { Stop("unexpected-client"); return; }
    }
    if (!running) {
        bool ready=rules->IsGameStarted() && !rules->m_bCompleteReset && rules->m_iRoundWinStatus == WINSTATUS_NONE;
        for (int i=0;i<n;++i) ready=ready && p[i]->IsAlive();
        if (!ready) {
            static unsigned waiting=0;
            if (++waiting%100==1) fprintf(stderr,"DUZEVAL_WAIT game=%d reset=%d win=%d hp=%.9g/%.9g join=%d/%d\n",(int)rules->IsGameStarted(),(int)rules->m_bCompleteReset,rules->m_iRoundWinStatus,p[0]->pev->health,p[1]->pev->health,p[0]->m_iJoiningState,p[1]->m_iJoiningState);
            for (int i=0;i<n;++i) PLAYER_RUN_MOVE(p[i]->edict(),p[i]->pev->v_angle,0,0,0,0,0,10);
            return;
        }
        if (!Connect()) { Stop("connect-failed"); return; }
        if (getenv("DUZ_EVAL_SMOKE")) {
            if (n != 2) { Stop("bad-smoke-roster"); return; }
            // Same clear calm lane as the duel fixtures, but leave HP, timers and ammo native.
            for (int i=0;i<2;++i) {
                UTIL_SetOrigin(p[i]->pev,Vector(i==0 ? -2499.99f : -2350.f, -987.99f, -27.96875f));
                p[i]->pev->velocity = g_vecZero;
                p[i]->pev->v_angle = Vector(0,i==0 ? 0 : 180,0);
                p[i]->pev->angles = p[i]->pev->v_angle;
            }
        }
        running=true;
        traceTicks=getenv("DUZ_EVAL_TRACE") != nullptr;
        fprintf(out,"H %d %d %d\n",kProtocol,kObs,n);
        if (const char *fixture=getenv("DUZ_EVAL_TERRAIN")) { TerrainFixture(fixture); return; }
    }
    const bool frozen=rules->IsFreezePeriod();
    if (!frozen && wasFrozen) liveSince=tick;
    wasFrozen=frozen;
    if (rules->m_iRoundWinStatus != WINSTATUS_NONE || tick%kBatch==0) {
        fprintf(out,"S %u %d %u %d %u\n",tick,(int)frozen,frozen ? 0 : tick-liveSince,rules->m_iRoundWinStatus,events);
        for(int i=0;i<n;++i) State('P',i+1,p[i]);
        for(int i=0;i<n;++i) {
            fprintf(out,"V %d",i+1);
            for(int j=0;j<n;++j) fprintf(out," %d",See(p[i],p[j]) | (radar[j+1][i+1] << 3));
            fputc('\n',out);
        }
        memset(radar,0,sizeof(radar));
        for(unsigned i=0;i<events;++i) {
            const auto &e=queue[i];
            fprintf(out,"E %d %d %d %d %u %d %d %.9g %.9g %.9g\n",e.kind,e.id,e.weapon,e.arg,e.tick,e.group,e.type,e.amount,e.health,e.armor);
        }
        events=0;
        if (fflush(out)!=0) { Stop("write-failed"); return; }
        if (rules->m_iRoundWinStatus != WINSTATUS_NONE) { Stop("round-complete"); return; }
        if (!ReadBatch(n)) { Stop("batch-rejected"); return; }
    }
    for(int i=0;i<n;++i) Move(p[i],batch[tick%kBatch][i]);
    if(traceTicks) {
        fprintf(out,"T %u\n",tick);
        for(int i=0;i<n;++i) State('F',i+1,p[i]);
        if(fflush(out)!=0) { Stop("write-failed"); return; }
    }
    ++tick;
}
} // namespace DuzEval
