import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {
  decryptTotpSecret,
  encryptTotpSecret,
  generateBackupCodes,
  generateTotpSecret,
  hashBackupCodes,
  hashPassword,
  signAuthToken,
  signLoginChallengeToken,
  signReauthToken,
  validatePasswordStrength,
  verifyAndConsumeBackupCode,
  verifyAuthToken,
  verifyConstantTimePasscode,
  verifyLoginChallengeToken,
  verifyPassword,
  verifyReauthToken,
} from '../server/auth.ts';
import {excelSerialToDateParts, parseDelimitedText} from '../src/utils/spreadsheet.ts';

describe('server/auth cryptographic & token safeguards', () => {
  it('hashes and verifies passwords with random salt and enforces strength policy', () => {
    const h1 = hashPassword('Payroll@2026');
    const h2 = hashPassword('Payroll@2026');
    assert.notEqual(h1, h2);
    assert.equal(verifyPassword('Payroll@2026', h1), true);
    assert.equal(verifyPassword('WrongPass1', h1), false);
    assert.equal(verifyPassword('Payroll@2026', 'malformed'), false);

    assert.equal(validatePasswordStrength('short1').ok, false);
    assert.equal(validatePasswordStrength('123456789').ok, false);
    assert.equal(validatePasswordStrength('abcdefgh').ok, false);
    assert.equal(validatePasswordStrength('StrongPass1').ok, true);
  });

  it('compares passcodes in constant time', () => {
    assert.equal(verifyConstantTimePasscode('secret123', 'secret123'), true);
    assert.equal(verifyConstantTimePasscode('secret124', 'secret123'), false);
    assert.equal(verifyConstantTimePasscode('', 'secret123'), false);
  });

  it('encrypts/decrypts TOTP secrets and rejects tampered payloads', () => {
    const secret = generateTotpSecret();
    assert.ok(secret.length >= 16);
    const enc = encryptTotpSecret(secret);
    assert.notEqual(enc, secret);
    assert.equal(decryptTotpSecret(enc), secret);
    assert.equal(decryptTotpSecret(`${enc}tamper`), null);
  });

  it('consumes backup recovery codes only once', () => {
    const codes = generateBackupCodes(4);
    assert.equal(codes.length, 4);
    const hashes = hashBackupCodes(codes);

    const first = verifyAndConsumeBackupCode(codes[1], hashes);
    assert.equal(first.matched, true);
    assert.equal(first.remainingHashes.length, 3);

    const reuse = verifyAndConsumeBackupCode(codes[1], first.remainingHashes);
    assert.equal(reuse.matched, false);
    assert.equal(reuse.remainingHashes.length, 3);
  });

  it('signs, verifies, and rejects tampered auth, challenge, and reauth tokens', () => {
    const token = signAuthToken({
      jti: 'jti-123',
      userId: 7,
      username: 'admin',
      role: 'admin',
      tokenVersion: 3,
    });
    const payload = verifyAuthToken(token);
    assert.ok(payload);
    assert.equal(payload.jti, 'jti-123');
    assert.equal(payload.sub, 7);
    assert.equal(verifyAuthToken(`${token}x`), null);

    const challenge = signLoginChallengeToken('cid-1', 7);
    assert.equal(verifyLoginChallengeToken(challenge)?.cid, 'cid-1');
    assert.equal(verifyLoginChallengeToken(`${challenge}x`), null);

    const {reauthToken} = signReauthToken({
      userId: 7,
      sessionJti: 'jti-123',
    });
    const verified = verifyReauthToken(reauthToken, 'jti-123', 7);
    assert.ok(verified);
    assert.equal(verified.sub, 7);
    assert.equal(verified.jti, 'jti-123');
    assert.equal(verifyReauthToken(reauthToken, 'jti-123', 8), null);
    assert.equal(verifyReauthToken(reauthToken, 'other-jti', 7), null);
  });
});

describe('spreadsheet parsing utilities', () => {
  it('parses RFC-4180 CSV with BOM, quoted commas, and escaped quotes', () => {
    const csv = '\uFEFFID,Name,Department\r\n"E01","Rahim, ""Sr.""","Sewing"\nE02,Karim,Cutting';
    const rows = parseDelimitedText(csv);
    assert.deepEqual(rows, [
      ['ID', 'Name', 'Department'],
      ['E01', 'Rahim, "Sr."', 'Sewing'],
      ['E02', 'Karim', 'Cutting'],
    ]);
  });

  it('parses TSV punch exports cleanly', () => {
    const tsv = '101\t2025-04-01 08:00:00\t1\n101\t2025-04-01 17:30:00\t1';
    const rows = parseDelimitedText(tsv);
    assert.equal(rows.length, 2);
    assert.equal(rows[0][0], '101');
    assert.equal(rows[1][1], '2025-04-01 17:30:00');
  });

  it('converts Excel 1900 serial dates including historical leap-year offset', () => {
    assert.deepEqual(excelSerialToDateParts(60), {y: 1900, m: 2, d: 29, H: 0, M: 0, S: 0});
    assert.deepEqual(excelSerialToDateParts(45748.5), {y: 2025, m: 4, d: 1, H: 12, M: 0, S: 0});
    assert.equal(excelSerialToDateParts(-1), null);
  });
});
