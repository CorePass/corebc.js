// Creates wallets the way the CorePass app does (AuthWeb3):
//   phrase  = generateMnemonic(strength: 256)            (24 English words)
//   seed    = mnemonicToSeed(phrase, passphrase: pin)    (6-digit PIN)
//   key[i]  = generateNewPrivateKey(seedHex, profileIndex)
//   address = publicKeyToAddress(privateKeyBytesToPublic(key), networkId)
import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'package:core_web3dart/crypto.dart';
import 'package:flutter_bip39/bip39.dart';

void main(List<String> args) {
  final count = int.parse(args[0]);
  final random = Random.secure();
  final pins = ['000000', '012345', '111111', '123456', '999999'];
  final out = [];
  for (var w = 0; w < count; w++) {
    final phrase = generateMnemonic(strength: 256);
    final pin = w < pins.length
        ? pins[w]
        : List.generate(6, (_) => random.nextInt(10)).join();
    final seed = mnemonicToSeed(phrase, passphrase: pin);
    final seedHex = bytesToHex(seed.goldilockKeySeed);
    final profiles = [];
    for (final index in [0, 1, 2, 3, 10]) {
      final priv = generateNewPrivateKey(seedHex, index);
      final pub = privateKeyBytesToPublic(priv);
      profiles.add({
        'profileIndex': index,
        'privateKey': bytesToHex(priv),
        'publicKey': bytesToHex(pub),
        'addressMainnet': bytesToHex(publicKeyToAddress(pub, 1)),
        'addressDevin': bytesToHex(publicKeyToAddress(pub, 3)),
      });
    }
    out.add({'phrase': phrase, 'pin': pin, 'seed': seedHex, 'profiles': profiles});
  }
  stdout.write(const JsonEncoder.withIndent(' ').convert(out));
}
