// Forge 2.0.14 CardRelationMatrixGenerator.updateLegendMatrix (GPL-3.0).
// Read the data-only subset of Java serialization used in Commander.dat.
// No JVM, class loading, object hooks, or application deserialization.
export function commanderWeights(bytes) {
  let pos = 0;
  const handles = [];
  const byte = () => bytes.readUInt8(pos++);
  const short = () => {
    pos += 2;
    return bytes.readUInt16BE(pos - 2);
  };
  const int = () => {
    pos += 4;
    return bytes.readInt32BE(pos - 4);
  };
  const string = () => {
    const length = short();
    pos += length;
    return bytes.toString("utf8", pos - length, pos);
  };
  const check = (ok) => {
    if (!ok) throw Error("Unexpected Commander.dat format at " + pos);
  };
  function read(depth = 0) {
    check(depth < 24);
    const next = () => read(depth + 1);
    const tag = byte();
    if (tag === 0x70) return null;
    if (tag === 0x71) {
      const i = int() - 0x7e0000;
      check(i >= 0 && i < handles.length);
      return handles[i];
    }
    if (tag === 0x74) {
      const s = string();
      handles.push(s);
      return s;
    }
    if (tag === 0x72) {
      const name = string();
      pos += 8;
      const desc = { name, flags: byte(), fields: [] };
      handles.push(desc);
      check(desc.flags === 2 || desc.flags === 3);
      for (let i = short(); i; i--) {
        const kind = String.fromCharCode(byte()),
          key = string();
        check("IZFL".includes(kind));
        if (kind === "L") next();
        desc.fields.push({ kind, key });
      }
      check(byte() === 0x78);
      const parent = next();
      if (parent) desc.fields.unshift(...parent.fields);
      return desc;
    }
    check(tag === 0x73);
    const desc = next(),
      obj = Object.create(null);
    handles.push(obj);
    for (const { kind, key } of desc.fields)
      obj[key] = kind === "L" ? next() : kind === "Z" ? byte() : int();
    if (desc.flags === 3) {
      const map = desc.name === "java.util.HashMap";
      check(map || desc.name === "java.util.ArrayList");
      check(byte() === 0x77 && byte() === (map ? 8 : 4));
      if (map) int();
      const size = int();
      check(size >= 0 && size <= bytes.length && (map || size === obj.size));
      obj.entries = [];
      for (let i = 0; i < size; i++) {
        if (map) next(); // Commander name
        obj.entries.push(next());
      }
      check(byte() === 0x78);
    }
    return obj;
  }
  check(short() === 0xaced && short() === 5);
  const matrix = read();
  check(pos === bytes.length);
  const weights = new Map();
  for (const row of matrix.entries)
    for (const entry of row.entries) {
      const name = entry.key.name.split(" // ")[0],
        n = entry.value.value;
      check(Number.isInteger(n) && n >= 0);
      if (n) weights.set(name, (weights.get(name) ?? 0) + n);
    }
  return weights;
}
