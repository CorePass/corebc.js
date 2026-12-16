// Reference vectors from the Go implementation used by go-core:
// tyler-smith/go-bip39 (pinned by go-core) + core-coin/ed448 v1.0.2 (CIP-99).
package main

import (
	"encoding/hex"
	"encoding/json"
	"os"

	"github.com/core-coin/ed448"
	bip39 "github.com/tyler-smith/go-bip39"
)

type Case struct {
	Phrase   string   `json:"phrase"`
	Password string   `json:"password"`
	Indices  []uint32 `json:"indices"`
}
type Key struct {
	Index      uint32 `json:"index"`
	PrivateKey string `json:"privateKey"`
	PublicKey  string `json:"publicKey"`
}
type Out struct {
	Phrase   string `json:"phrase"`
	Password string `json:"password"`
	Seed     string `json:"seed"`
	Keys     []Key  `json:"keys"`
}

func derive(seed []byte, index uint32) ed448.PrivateKey {
	m := ed448.SeedToExtendedPrivate(seed)
	for _, i := range []uint32{0x80000000 + 44, 0x80000000 + 654, 0x80000000, 0x80000000, index} {
		m = ed448.ChildPrivateToPrivate(m, i)
	}
	var k ed448.PrivateKey
	copy(k[:], m[57:])
	return k
}

func main() {
	var cases []Case
	data, _ := os.ReadFile(os.Args[1])
	if err := json.Unmarshal(data, &cases); err != nil {
		panic(err)
	}
	var out []Out
	for _, c := range cases {
		seed := bip39.NewSeed(c.Phrase, c.Password)
		o := Out{Phrase: c.Phrase, Password: c.Password, Seed: hex.EncodeToString(seed)}
		for _, i := range c.Indices {
			k := derive(seed, i)
			p := ed448.Ed448DerivePublicKey(k)
			o.Keys = append(o.Keys, Key{i, hex.EncodeToString(k[:]), hex.EncodeToString(p[:])})
		}
		out = append(out, o)
	}
	enc := json.NewEncoder(os.Stdout)
	enc.SetIndent("", " ")
	enc.Encode(out)
}
