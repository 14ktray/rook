// node sign.mjs <RookSetup.exe> <version> <out folder> <private key> : writes latest.json and latest.sig
import c from "node:crypto"; import fs from "node:fs"; import path from "node:path";
const [exe, version, out, key] = process.argv.slice(2), data = fs.readFileSync(exe);
const json = JSON.stringify({ version, file: path.basename(exe), size: data.length, sha256: c.createHash("sha256").update(data).digest("hex") });
fs.writeFileSync(path.join(out, "latest.json"), json);
fs.writeFileSync(path.join(out, "latest.sig"), c.sign("sha256", Buffer.from(json), { key: fs.readFileSync(key), dsaEncoding: "ieee-p1363" }).toString("base64"));
console.log(json);
