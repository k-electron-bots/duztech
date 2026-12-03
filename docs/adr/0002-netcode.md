# ADR 0002: Netcode
Authoritative Node `ws` server, one process serves static client and WebSocket.
Rooms keyed by 5-letter code (no vowels/confusables). Server sim 100 Hz, snapshots
20 Hz JSON first (binary later if CPU demands). Client predicts own movement with
the shared sim and reconciles on ack; remote players interpolated 100 ms behind.
Hitscan resolved on the server with lag compensation (rewind to shooter's view
time, cap 200 ms). Render free tier: ~0.1 CPU [R], cap 3 rooms, auto-reconnect,
cold start ~1 min. WebRTC mesh rejected: no authority, 11 links per peer.
