// Client data at rest: cached pages and the MSP's saved work about clients are AES-256-GCM encrypted, the same way
// Compliance Reports seals its files (reports/secure/crypto.js). The key is random, made once, and kept wrapped by the
// operating system (macOS Keychain or Windows DPAPI) in datakey.bin. Each file is tied to its own name, so one client's
// cache copied over another's doesn't open. Files from older versions are plain JSON: they still read, and are sealed on
// the first start (migrate). With no secure storage the app keeps working and Settings says the files are plain.
const fs = require('node:fs');
const { createCrypto, isSealed } = require('./reports/secure/crypto');

// file(name) → full path; write(name, bytes) → atomic, owner-only write.
// sealedFiles() → names of encrypted files already here (main.js lists the folder), so a missing key is noticed.
function createVault({ safeStorage, file, write, platform = process.platform, sealedFiles = () => [] }) {
  const available = () => {
    try { return !!safeStorage.isEncryptionAvailable() && !(platform === 'linux' && typeof safeStorage.getSelectedStorageBackend === 'function' && safeStorage.getSelectedStorageBackend() === 'basic_text'); } catch { return false; }
  };
  const crypto = createCrypto({ safeStorage, available, store: { file, writeFileSafe: write, remove: n => { try { fs.unlinkSync(file(n)); return true; } catch { return false; } } } });
  const rel = name => `clients/ops/0/${name.replace(/\.(bak|tmp)$/, '')}`;   // the path crypto.js ties a file to; a .bak is a copy of its file

  // Can new files be sealed? The key existing but not opening (another user's, or a restored disk) is "no", not a crash.
  // A missing key while encrypted files are here is "lost": a new key would orphan them for good, so none is made, nothing is
  // called damaged, and nothing encrypted is written until the key is back.
  let keyOk = null, lost = false;
  const hasKey = () => { try { fs.accessSync(file(crypto.FILE)); return true; } catch { return false; } };
  const on = () => {
    if (!available()) return false;
    if (lost && hasKey()) { lost = false; keyOk = null; }   // put back while the app is open
    if (keyOk === null) { if (!hasKey() && sealedFiles().length) { lost = true; keyOk = false; } else { try { crypto.dataKey({ create: true }); keyOk = true; } catch { keyOk = false; } } }
    return keyOk;
  };
  // Files here are encrypted and can't be opened now: writing over them, or beside them in plain text, would lose or expose work.
  const blocked = () => available() && !on();
  const problem = () => on() ? '' : lost ? 'The encryption key for your saved work (datakey.bin) is missing. Nothing was deleted, but notes, statuses and downloaded client data can’t be opened or saved until it’s back. Restore datakey.bin from a backup of this computer, then restart the app.'
    : available() ? 'This computer’s secure storage won’t unlock the encryption key, so notes, statuses and downloaded client data can’t be opened or saved. Nothing was deleted. Sign in as the person who set the app up, or restart the computer.'
      : 'This computer’s secure storage (Keychain or Windows data protection) isn’t available, so client data is saved without encryption.';
  const encode = (name, text) => {
    if (on()) return crypto.seal(Buffer.from(text, 'utf8'), rel(name));
    if (blocked()) { const e = new Error(problem()); e.code = 'LGCR_NOKEY'; throw e; }
    return text;
  };
  const decode = (name, buf) => (isSealed(buf) ? crypto.open(buf, rel(name)) : buf).toString('utf8');

  // Seal one plain file where it lies: written beside it, checked, then renamed over it, so a crash leaves either the
  // plain file or the sealed one, never neither. Its date is kept (retention goes by it). → true if it was sealed now.
  function sealFile(name) {
    if (!on()) return false;
    const buf = fs.readFileSync(file(name));
    if (isSealed(buf)) return false;
    const st = fs.statSync(file(name)), sealed = crypto.seal(buf, rel(name)), tmp = file(`${name}.seal`);
    if (!crypto.open(sealed, rel(name)).equals(buf)) return false;
    fs.writeFileSync(tmp, sealed, { mode: 0o600 });
    // Saved again while this was being made (a refresh finished): the newer file is already sealed, so leave it.
    if (fs.statSync(file(name)).mtimeMs !== st.mtimeMs) { fs.unlinkSync(tmp); return false; }
    fs.utimesSync(tmp, st.atime, st.mtime);
    fs.renameSync(tmp, file(name));
    return true;
  }
  const plain = name => { let fd; try { fd = fs.openSync(file(name), 'r'); const b = Buffer.alloc(4); fs.readSync(fd, b, 0, 4, 0); return b.toString('latin1') !== 'LGCR'; } catch { return false; } finally { if (fd !== undefined) fs.closeSync(fd); } };
  return { on, blocked, problem, encode, decode, sealFile, plain, KEY_FILE: crypto.FILE };
}
module.exports = { createVault };
