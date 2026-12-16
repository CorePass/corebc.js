// Mirrors CorePass AuthWeb3.generatePrivateKeysFromMneomonic + generateAddress.
import 'dart:convert';
import 'dart:io';
import 'package:core_web3dart/crypto.dart';
import 'package:flutter_bip39/bip39.dart';

void main(List<String> args) {
  final cases = jsonDecode(File(args[0]).readAsStringSync()) as List;
  final out = [];
  for (final c in cases) {
    final seed = mnemonicToSeed(c['phrase'], passphrase: c['password']);
    final seedHex = bytesToHex(seed.goldilockKeySeed);
    final keys = [];
    for (final i in c['indices']) {
      final priv = generateNewPrivateKey(seedHex, i);
      final pub = privateKeyBytesToPublic(priv);
      keys.add({
        'index': i,
        'privateKey': bytesToHex(priv),
        'publicKey': bytesToHex(pub),
        'address1': bytesToHex(publicKeyToAddress(pub, 1)),
        'address3': bytesToHex(publicKeyToAddress(pub, 3)),
      });
    }
    out.add({'phrase': c['phrase'], 'password': c['password'], 'seed': seedHex, 'keys': keys});
  }
  stdout.write(const JsonEncoder.withIndent(' ').convert(out));
}
