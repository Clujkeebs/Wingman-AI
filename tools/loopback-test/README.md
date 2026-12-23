# Loopback test

Checks `ios/Wingman/App/Loopback.swift` with a real WireGuard client (wireguard-go in userspace). The client
connects to 10.7.0.1 and must reach itself, then send 20 MB there and back unchanged.

    swift build -c release
    .build/release/loopback --config > /tmp/loopback.conf
    .build/release/loopback &
    (cd client && go run . < /tmp/loopback.conf)
