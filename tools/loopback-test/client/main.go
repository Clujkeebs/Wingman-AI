// A real WireGuard client (wireguard-go, all in userspace) using the tunnel the app hands out. It dials
// 10.7.0.1 and must reach its own listener: exactly what the developer-image mount needs on the iPad.
package main

import (
	"bufio"
	"bytes"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"io"
	"net/netip"
	"os"
	"strings"
	"time"

	"golang.zx2c4.com/wireguard/conn"
	"golang.zx2c4.com/wireguard/device"
	"golang.zx2c4.com/wireguard/tun/netstack"
)

func must(err error) {
	if err != nil {
		fmt.Println("FAIL", err)
		os.Exit(1)
	}
}

func main() {
	conf := map[string]string{}
	for s := bufio.NewScanner(os.Stdin); s.Scan(); {
		if k, v, ok := strings.Cut(s.Text(), " = "); ok {
			conf[strings.TrimSpace(k)] = strings.TrimSpace(v)
		}
	}
	key := func(name string) string { b, err := base64.StdEncoding.DecodeString(conf[name]); must(err); return hex.EncodeToString(b) }
	me := netip.MustParsePrefix(conf["Address"]).Addr()
	tun, tnet, err := netstack.CreateNetTUN([]netip.Addr{me}, nil, 1280)
	must(err)
	dev := device.NewDevice(tun, conn.NewDefaultBind(), device.NewLogger(device.LogLevelError, ""))
	must(dev.IpcSet(fmt.Sprintf("private_key=%s\npublic_key=%s\nallowed_ip=%s\nendpoint=%s\n", key("PrivateKey"), key("PublicKey"), conf["AllowedIPs"], conf["Endpoint"])))
	must(dev.Up())
	ln, err := tnet.ListenTCPAddrPort(netip.AddrPortFrom(me, 49152))
	must(err)
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			go func() { io.Copy(c, c); c.Close() }()
		}
	}()
	start := time.Now()
	c, err := tnet.DialTCPAddrPort(netip.MustParseAddrPort("10.7.0.1:49152"))
	must(err)
	fmt.Printf("connected to itself through 10.7.0.1 in %dms, peer seen as %s\n", time.Since(start).Milliseconds(), c.RemoteAddr())
	want := make([]byte, 20<<20)
	rand.Read(want)
	start = time.Now()
	go c.Write(want)
	got := make([]byte, len(want))
	c.SetDeadline(time.Now().Add(50 * time.Second))
	_, err = io.ReadFull(c, got)
	must(err)
	if !bytes.Equal(got, want) {
		must(fmt.Errorf("the bytes came back changed"))
	}
	fmt.Printf("OK 20 MB there and back unchanged in %.1fs\n", time.Since(start).Seconds())
}
