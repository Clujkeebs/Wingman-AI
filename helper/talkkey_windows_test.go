package main

func holdKey(other, down bool) {
	vk, flags := uint16(0xA3), uint32(1) // the right one is an "extended" key
	if other {
		vk, flags = 0x87, 0 // F24, which does nothing anywhere
	}
	if !down {
		flags |= 2
	}
	_ = press2([]keyInput{{kind: 1, vk: vk, flags: flags}})
}

func keysNow() string { return "" }
